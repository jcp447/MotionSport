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
  const name = error instanceof Error ? error.name : ''
  if (name === 'InsecureContextError') return 'insecure-context'
  if (name === 'VideoPlaybackError') return 'playback'
  if (name === 'VideoFrameTimeoutError') return 'frozen'
  if (name === 'ModelInitError') return 'model'
  if (name === 'NotAllowedError' || name === 'PermissionDeniedError' || name === 'SecurityError')
    return 'permission-denied'
  if (name === 'NotFoundError' || name === 'DevicesNotFoundError') return 'no-camera'
  if (name === 'NotReadableError' || name === 'TrackStartError') return 'camera-busy'
  if (name === 'OverconstrainedError' || name === 'ConstraintNotSatisfiedError') return 'constraints'
  if (stage === 'playback') return 'playback'
  if (stage === 'model') return 'model'
  if (stage === 'recognition') return 'recognition'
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
  const browser = /SamsungBrowser/i.test(ua) ? 'Samsung Internet'
    : /Edg\//i.test(ua) ? 'Microsoft Edge'
    : /Firefox|FxiOS/i.test(ua) ? 'Firefox'
    : /CriOS|Chrome/i.test(ua) ? 'Chrome'
    : /Safari/i.test(ua) ? 'Safari'
    : brands || 'Unknown'
  const platform = nav.userAgentData?.platform || navigator.platform || ua
  const os = /Android/i.test(ua) ? 'Android'
    : /iPhone|iPod/i.test(ua) ? 'iOS'
    : /iPad/i.test(ua) || (/Mac/i.test(platform) && navigator.maxTouchPoints > 1) ? 'iPadOS'
    : /Mac/i.test(platform) ? 'macOS'
    : /Win/i.test(platform) ? 'Windows'
    : /Linux/i.test(platform) ? 'Linux'
    : 'Unknown'
  return { os, browser }
}

export const CAMERA_CONSTRAINTS: MediaStreamConstraints[] = [
  { audio: false, video: { facingMode: { ideal: 'user' }, width: { ideal: 640 }, height: { ideal: 480 }, frameRate: { ideal: 30 } } },
  { audio: false, video: { facingMode: { ideal: 'user' }, width: { ideal: 480 }, height: { ideal: 360 }, frameRate: { ideal: 24 } } },
  { audio: false, video: { facingMode: { ideal: 'user' } } },
  { audio: false, video: true },
]

export async function requestCamera(
  getUserMedia: (constraints: MediaStreamConstraints) => Promise<MediaStream>,
  onFallback: (attempt: number) => void = () => {},
): Promise<MediaStream> {
  let lastError: unknown
  for (let i = 0; i < CAMERA_CONSTRAINTS.length; i++) {
    if (i) onFallback(i)
    try {
      return await getUserMedia(CAMERA_CONSTRAINTS[i])
    } catch (error) {
      lastError = error
      const failure = classifyCameraError(error)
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

export type VideoReady = HTMLVideoElement

export async function waitForVideo(video: VideoReady, timeout = 10000): Promise<void> {
  const ready = () => video.readyState >= HTMLMediaElement.HAVE_CURRENT_DATA && video.videoWidth > 0
  if (ready()) return
  await new Promise<void>((resolve, reject) => {
    let timer = 0
    const cleanup = () => {
      clearTimeout(timer)
      video.removeEventListener('loadedmetadata', check)
      video.removeEventListener('loadeddata', check)
      video.removeEventListener('canplay', check)
      video.removeEventListener('error', failed)
    }
    const check = () => {
      if (!ready()) return
      cleanup()
      resolve()
    }
    const failed = () => {
      cleanup()
      reject(video.error ?? new Error('Video stream could not be decoded'))
    }
    video.addEventListener('loadedmetadata', check)
    video.addEventListener('loadeddata', check)
    video.addEventListener('canplay', check)
    video.addEventListener('error', failed)
    timer = window.setTimeout(() => {
      cleanup()
      reject(Object.assign(new Error('Timed out waiting for camera video frames'), { name: 'VideoFrameTimeoutError' }))
    }, timeout)
    check()
  })
}
