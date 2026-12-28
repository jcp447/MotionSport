import { requestCamera } from './cameraSupport'

type Purpose = 'body' | 'qr'
type Retry = (profile: number, error: unknown) => void
type Capture = {
  purpose: Purpose
  owners: Map<AbortSignal, Retry>
  opening: Promise<MediaStream>
  stream?: MediaStream
}

const cancelled = () => new DOMException('Camera session closed', 'SessionClosedError')

// One hardware request at a time, including permission prompts. getUserMedia
// itself cannot be aborted, so a late stream must be adopted or stopped.
export class CameraManager {
  private slot?: Capture

  constructor(private open: (settings: MediaStreamConstraints) => Promise<MediaStream>) {}

  private release(slot: Capture) {
    if (slot.owners.size || !slot.stream) return
    if (this.slot === slot) this.slot = undefined
    slot.stream.getTracks().forEach((track) => track.stop())
    slot.stream = undefined
  }

  private create(purpose: Purpose): Capture {
    const owners = new Map<AbortSignal, Retry>()
    const slot: Capture = {
      purpose,
      owners,
      opening: Promise.resolve().then(async () => {
        let lastError: unknown
        const acquire = async (profile: MediaStreamConstraints) => {
          if (!owners.size) throw cancelled()
          try {
            return await this.open(profile)
          } catch (error) {
            lastError = error
            throw error
          }
        }
        try {
          const stream = await requestCamera(
            acquire,
            (index) => {
              owners.forEach((report) => report(index + 1, lastError))
            },
            purpose,
          )
          slot.stream = stream
          this.release(slot)
          return stream
        } catch (error) {
          if (this.slot === slot) this.slot = undefined
          throw error
        }
      }),
    }
    return slot
  }

  async acquire(purpose: Purpose, signal: AbortSignal, retry: Retry = () => {}): Promise<MediaStream> {
    if (signal.aborted) throw cancelled()
    const prior = this.slot
    if (prior && prior.purpose !== purpose) {
      // A QR reader must not steal an active front camera, or vice versa.
      if (prior.owners.size) throw new DOMException('Camera already used by MotionSport', 'NotReadableError')
      await prior.opening.catch(() => {})
      this.release(prior)
      return this.acquire(purpose, signal, retry)
    }
    if (prior?.stream && !prior.stream.getVideoTracks().some((track) => track.readyState === 'live')) {
      this.slot = undefined
    }
    const slot = (this.slot ??= this.create(purpose))
    slot.owners.set(signal, retry)
    const close = () => {
      slot.owners.delete(signal)
      // Let a synchronous React remount reattach before closing the driver.
      queueMicrotask(() => this.release(slot))
    }
    signal.addEventListener('abort', close, { once: true })
    try {
      const stream = await slot.opening
      if (signal.aborted) throw cancelled()
      return stream
    } catch (error) {
      signal.removeEventListener('abort', close)
      close()
      throw error
    }
  }
}

export const cameras = new CameraManager((settings) => navigator.mediaDevices.getUserMedia(settings))
