import { expect, it, vi } from 'vitest'
import { CameraManager } from '../src/motion/cameraManager'
import { CAMERA_CONSTRAINTS } from '../src/motion/cameraSupport'

function webcam() {
  const track = {
    readyState: 'live',
    stop: vi.fn(() => {
      track.readyState = 'ended'
    }),
  }
  const stream = { getTracks: () => [track], getVideoTracks: () => [track] } as unknown as MediaStream
  return { stream, track }
}

it('shares an outstanding driver request across sport switches and stops on last release', async () => {
  const { stream, track } = webcam()
  let resolve!: (s: MediaStream) => void
  const get = vi.fn(
    () =>
      new Promise<MediaStream>((r) => {
        resolve = r
      }),
  )
  const manager = new CameraManager(get)
  const a = new AbortController(),
    b = new AbortController(),
    c = new AbortController()
  const pending = manager.acquire('body', a.signal)
  await Promise.resolve()
  a.abort()
  const next = manager.acquire('body', b.signal)
  resolve(stream)
  await expect(pending).rejects.toThrow('closed')
  expect(await next).toBe(stream)
  expect(await manager.acquire('body', c.signal)).toBe(stream)
  expect(get).toHaveBeenCalledTimes(1)
  b.abort()
  await Promise.resolve()
  expect(track.stop).not.toHaveBeenCalled()
  c.abort()
  await Promise.resolve()
  expect(track.stop).toHaveBeenCalledTimes(1)
})

it('closes late QR streams before opening the front camera', async () => {
  const qr = webcam(),
    body = webcam()
  const a = new AbortController(),
    b = new AbortController()
  const manager = new CameraManager(async (profile) => {
    if (profile !== CAMERA_CONSTRAINTS[0]) return qr.stream
    expect(qr.track.readyState).toBe('ended')
    return body.stream
  })
  const pending = manager.acquire('qr', a.signal)
  await Promise.resolve()
  a.abort()
  const next = manager.acquire('body', b.signal)
  await expect(pending).rejects.toThrow('closed')
  expect(await next).toBe(body.stream)
  b.abort()
})

it('backs off after Windows driver errors and reopens after release', async () => {
  const busy = new DOMException('Could not start video source', 'NotReadableError')
  const first = webcam(),
    second = webcam()
  const get = vi
    .fn()
    .mockRejectedValueOnce(busy)
    .mockRejectedValueOnce(busy)
    .mockResolvedValueOnce(first.stream)
    .mockResolvedValueOnce(second.stream)
  const manager = new CameraManager(get)
  const report = vi.fn(),
    a = new AbortController(),
    b = new AbortController()
  expect(await manager.acquire('body', a.signal, report)).toBe(first.stream)
  expect(report).toHaveBeenLastCalledWith(3, busy)
  expect(get.mock.calls.map((c) => c[0])).toEqual(CAMERA_CONSTRAINTS.slice(0, 3))
  a.abort()
  await Promise.resolve()
  expect(await manager.acquire('body', b.signal)).toBe(second.stream)
  b.abort()
})

it('bounds retries and cancels during backoff', async () => {
  vi.useFakeTimers()
  try {
    const busy = new DOMException('busy', 'NotReadableError')
    const get = vi.fn().mockRejectedValue(busy)
    const manager = new CameraManager(get)
    const a = new AbortController()
    const pending = expect(manager.acquire('body', a.signal)).rejects.toThrow('closed')
    await vi.advanceTimersByTimeAsync(50)
    a.abort()
    await vi.runAllTimersAsync()
    await pending
    expect(get).toHaveBeenCalledTimes(1)
    get.mockClear()
    const failed = expect(manager.acquire('body', new AbortController().signal)).rejects.toBe(busy)
    await vi.runAllTimersAsync()
    await failed
    expect(get).toHaveBeenCalledTimes(4)
  } finally {
    vi.useRealTimers()
  }
})
