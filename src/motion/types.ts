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

export interface TennisTelemetry {
  ballVelocity: Vec3
  ballSpin: Vec3
  trail: Vec3[]
  impact?: { position: Vec3; player: number; kind: string }
  controllers: { player: number; pose: MotionPose; racket: Quat }[]
}
