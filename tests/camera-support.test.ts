import { describe, expect, it, vi } from 'vitest'
import {
  CAMERA_CONSTRAINTS,
  browserEnvironment,
  classifyCameraError,
  requestCamera,
  waitForVideo,
} from '../src/motion/cameraSupport'

describe('camera support', () => {
  it.each([
    ['InsecureContextError', 'insecure-context'],
    ['NotAllowedError', 'permission-denied'],
    ['NotFoundError', 'no-camera'],
    ['NotReadableError', 'camera-busy'],
    ['OverconstrainedError', 'constraints'],
    ['VideoPlaybackError', 'playback'],
    ['VideoFrameTimeoutError', 'frozen'],
    ['ModelInitError', 'model'],
  ] as const)('classifies %s without masking the cause', (name, failure) => {
    expect(classifyCameraError(Object.assign(new Error(name), { name }))).toBe(failure)
  })

  it('uses capability-based browser details for diagnostics, including iPadOS desktop mode', () => {
    expect(
      browserEnvironment({
        userAgent:
          'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15) AppleWebKit/605.1.15 Version/17 Safari/605.1.15',
        platform: 'MacIntel',
        maxTouchPoints: 5,
      } as Navigator),
    ).toEqual({ os: 'iPadOS', browser: 'Safari' })
  })

  it('retries progressively weaker capture constraints before reporting configuration failure', async () => {
    const stream = {} as MediaStream
    const calls: MediaStreamConstraints[] = []
    const fallback = vi.fn()
    const getUserMedia = vi.fn(async (constraints: MediaStreamConstraints) => {
      calls.push(constraints)
      if (calls.length < 3)
        throw Object.assign(new Error('unsupported capture mode'), { name: 'OverconstrainedError' })
      return stream
    })

    await expect(requestCamera(getUserMedia, fallback)).resolves.toBe(stream)
    expect(calls).toHaveLength(3)
    expect(calls[0]).toEqual(CAMERA_CONSTRAINTS[0])
    expect(calls[2]).toEqual(CAMERA_CONSTRAINTS[2])
    expect(fallback).toHaveBeenNthCalledWith(1, 1)
    expect(fallback).toHaveBeenNthCalledWith(2, 2)
  })

  it('does not retry permission denials as if they were incompatible resolutions', async () => {
    const denied = Object.assign(new Error('permission denied'), { name: 'NotAllowedError' })
    const getUserMedia = vi.fn().mockRejectedValue(denied)

    await expect(requestCamera(getUserMedia)).rejects.toBe(denied)
    expect(getUserMedia).toHaveBeenCalledTimes(1)
  })

  it('falls back to unconstrained video when every preferred profile is rejected', async () => {
    const unavailable = Object.assign(new Error('unsupported'), { name: 'OverconstrainedError' })
    const getUserMedia = vi.fn().mockRejectedValue(unavailable)

    await expect(requestCamera(getUserMedia)).rejects.toBe(unavailable)
    expect(getUserMedia).toHaveBeenCalledTimes(CAMERA_CONSTRAINTS.length)
    expect(CAMERA_CONSTRAINTS.at(-1)).toEqual({ audio: false, video: true })
  })
})

it('separates camera access errors from playback and model errors', () => {
  expect(classifyCameraError({ name: 'NotAllowedError' }, 'playback')).toBe('playback')
  expect(classifyCameraError({ name: 'NotFoundError' }, 'model')).toBe('model')
  expect(classifyCameraError({ name: 'NotAllowedError' })).toBe('permission-denied')
})

it('plays before waiting for decoded data and cancels pending startup', async () => {
  const video = Object.assign(new EventTarget(), {
    readyState: 0,
    videoWidth: 0,
    videoHeight: 0,
    play: vi.fn(async () => {}),
  })
  const controller = new AbortController()
  const pending = waitForVideo(video as unknown as HTMLVideoElement, controller.signal)
  expect(video.play).toHaveBeenCalledOnce()
  Object.assign(video, { readyState: 2, videoWidth: 640, videoHeight: 480 })
  video.dispatchEvent(new Event('loadeddata'))
  await pending
  video.play.mockImplementation(() => new Promise<void>(() => {}))
  const cancelled = waitForVideo(video as unknown as HTMLVideoElement, controller.signal)
  controller.abort()
  await expect(cancelled).rejects.toMatchObject({ name: 'AbortError' })
})
