import type { Appearance } from '../characters/profile'
import type { TennisNetRipple } from '../core/tennisEvents'

/** Metres, seconds and radians. In athlete space +Y is up and +Z faces the net. */
export interface Vec3 { x: number; y: number; z: number }
export interface Quat extends Vec3 { w: number }
export interface MotionPose {
  /** Rotation of the grip relative to its calibrated neutral orientation. */
  q: Quat
  /** Body angular velocity (rad/s), in grip axes. */
  omega: Vec3
  /** Linear acceleration (m/s²), in athlete axes. */
  acceleration: Vec3
  /** Sender's monotonic clock, milliseconds. */
  time: number
  /** Calibration generation. Motion across generations is discontinuous. */
  epoch: number
  hand: 'left' | 'right'
}

/** One actor-local solution used for both contact and drawing the strings. */
export interface ArmPose {
  shoulder: Vec3
  elbow: Vec3
  wrist: Vec3
  center: Vec3
  rotation: Quat
  hand: MotionPose['hand']
}

export interface TennisCollision {
  ballRadius: number
  /** Measured string beds in world coordinates, with the additional permitted clearance in metres. */
  rackets: { player: number; center: Vec3; rotation: Quat; radiusX: number; radiusY: number; margin: number }[]
  miss?: { player: number; ball: Vec3; strings: Vec3; gap: number; reason: 'reach' | 'motion' | 'late' }
}

export interface TennisPresentation {
  inPlay: boolean
  targetGames?: number
  winner?: 0 | 1
  resetFade?: number
  sides: { players: { name: string; color: string; character?: Appearance }[]; points: string; games: number }[]
  bounceCall?: { kind: 'out' | 'doubleBounce'; at: Vec3 }
}

export interface TennisTelemetry {
  presentation?: TennisPresentation
  ballVelocity: Vec3
  ballSpin: Vec3
  netRipple?: TennisNetRipple
  trail: Vec3[]
  collision?: TennisCollision
  impact?: {
    position: Vec3; player: number; kind: string; assisted?: boolean
    incoming?: Vec3; outgoing?: Vec3; racketVelocity?: Vec3; normal?: Vec3
    backhand?: boolean; lobStyle?: 'attacking' | 'defensive' | null
  }
  controllers: { player: number; pose: MotionPose; racket: Quat }[]
}
