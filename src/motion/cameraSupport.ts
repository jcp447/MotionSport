export type CameraFailure =
  | 'insecure-context'
  | 'unsupported'
  | 'no-camera'
  | 'permission-denied'
  | 'camera-busy'
  | 'constraints'
  | 'playback'
  | 'model'
  | 'recognition'
  | 'frozen'
  | 'unknown'

export type CameraStage = 'camera' | 'playback' | 'model' | 'recognition'

export function classifyCameraError(error: unknown, stage: CameraStage = 'camera'): CameraFailure {
  const name = error && typeof error === 'object' && 'name' in error ? error.name : ''
  if (name === 'InsecureContextError') return 'insecure-context'
  if (name === 'VideoPlaybackError') return 'playback'
  if (name === 'VideoFrameTimeoutError') return 'frozen'
  if (name === 'ModelInitError') return 'model'
  // A denied play() or an unavailable model file is not a camera permission failure.
  if (stage === 'playback') return 'playback'
  if (stage === 'model') return 'model'
  if (stage === 'recognition') return 'recognition'
  if (name === 'NotAllowedError' || name === 'PermissionDeniedError' || name === 'SecurityError')
    return 'permission-denied'
  if (name === 'NotFoundError' || name === 'DevicesNotFoundError') return 'no-camera'
  if (name === 'NotReadableError' || name === 'TrackStartError' || name === 'AbortError') return 'camera-busy'
  if (name === 'OverconstrainedError' || name === 'ConstraintNotSatisfiedError') return 'constraints'
  if (name === 'TypeError' || name === 'NotSupportedError') return 'unsupported'
  return 'unknown'
}

export function cameraErrorText(error: unknown): string {
  if (error instanceof Error && error.message) return `${error.name}: ${error.message}`
  return String(error)
}

export function browserEnvironment(navigator: Navigator) {
  const ua = navigator.userAgent
  const nav = navigator as Navigator & {
    userAgentData?: { platform?: string; brands?: Array<{ brand: string }> }
  }
  const brands = nav.userAgentData?.brands?.map(({ brand }) => brand).join(' ')
  const browser = /SamsungBrowser/i.test(ua)
    ? 'Samsung Internet'
    : /Edg\//i.test(ua)
      ? 'Microsoft Edge'
      : /Firefox|FxiOS/i.test(ua)
        ? 'Firefox'
        : /CriOS|Chrome/i.test(ua)
          ? 'Chrome'
          : /Safari/i.test(ua)
            ? 'Safari'
            : brands || 'Unknown'
  const platform = nav.userAgentData?.platform || navigator.platform || ua
  const os = /Android/i.test(ua)
    ? 'Android'
    : /iPhone|iPod/i.test(ua)
      ? 'iOS'
      : /iPad/i.test(ua) || (/Mac/i.test(platform) && navigator.maxTouchPoints > 1)
        ? 'iPadOS'
        : /Mac/i.test(platform)
          ? 'macOS'
          : /Win/i.test(platform)
            ? 'Windows'
            : /Linux/i.test(platform)
              ? 'Linux'
              : 'Unknown'
  return { os, browser }
}

export const CAMERA_CONSTRAINTS: MediaStreamConstraints[] = [
  {
    audio: false,
    video: {
      facingMode: { ideal: 'user' },
      width: { ideal: 640 },
      height: { ideal: 480 },
      frameRate: { ideal: 30 },
    },
  },
  {
    audio: false,
    video: {
      facingMode: { ideal: 'user' },
      width: { ideal: 480 },
      height: { ideal: 360 },
      frameRate: { ideal: 24 },
    },
  },
  { audio: false, video: { facingMode: { ideal: 'user' } } },
  { audio: false, video: true },
]

export async function requestCamera(
  getUserMedia: (constraints: MediaStreamConstraints) => Promise<MediaStream>,
  onFallback: (attempt: number) => void = () => {},
  purpose: 'body' | 'qr' = 'body',
): Promise<MediaStream> {
  const profiles: MediaStreamConstraints[] =
    purpose === 'body'
      ? CAMERA_CONSTRAINTS
      : [
          {
            audio: false,
            video: { facingMode: { ideal: 'environment' }, width: { ideal: 1280 }, height: { ideal: 960 } },
          },
          { audio: false, video: { facingMode: { ideal: 'environment' } } },
          { audio: false, video: true },
        ]
  let lastError: unknown
  for (let i = 0; i < profiles.length; i++) {
    if (i) onFallback(i)
    try {
      return await getUserMedia(profiles[i])
    } catch (error) {
      lastError = error
      const failure = classifyCameraError(error)
      // Drivers can remain busy briefly after track.stop(). Permission
      // denials must never result in another prompt.
      if (failure === 'camera-busy' && i + 1 < profiles.length) {
        await new Promise((resolve) => setTimeout(resolve, [160, 420, 900][i]))
        continue
      }
      if (failure !== 'constraints' && !(error instanceof TypeError)) throw error
    }
  }
  throw lastError
}

export async function cameraPermission(): Promise<PermissionState | 'unknown'> {
  if (!navigator.permissions?.query) return 'unknown'
  try {
    const result = await navigator.permissions.query({ name: 'camera' as PermissionName })
    return result.state
  } catch {
    return 'unknown'
  }
}

// Some engines won't decode the first frame until play() has been called.
// Bound the playback promise as well as the media events, and cancel both on teardown.
export function waitForVideo(video: HTMLVideoElement, signal: AbortSignal, timeout = 10000) {
  return new Promise<void>((resolve, reject) => {
    let playing = false
    const events = ['loadedmetadata', 'loadeddata', 'canplay', 'playing', 'resize']
    const check = () => {
      if (playing && video.readyState >= 2 && video.videoWidth && video.videoHeight) finish()
    }
    const failed = () => finish(video.error ?? new Error('Video decoding failed'))
    const cancel = () => finish(new DOMException('Camera stopped', 'AbortError'))
    const timer = setTimeout(
      () =>
        finish(
          Object.assign(new Error('Timed out waiting for camera playback'), {
            name: 'VideoFrameTimeoutError',
          }),
        ),
      timeout,
    )
    function finish(error?: unknown) {
      clearTimeout(timer)
      for (const event of events) video.removeEventListener(event, check)
      video.removeEventListener('error', failed)
      signal.removeEventListener('abort', cancel)
      if (error) reject(error)
      else resolve()
    }
    if (signal.aborted) return cancel()
    signal.addEventListener('abort', cancel)
    for (const event of events) video.addEventListener(event, check)
    video.addEventListener('error', failed)
    try {
      Promise.resolve(video.play()).then(() => {
        playing = true
        check()
      }, finish)
    } catch (error) {
      finish(error)
    }
  })
}
