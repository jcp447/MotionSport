import { DeviceBasis } from './normalize'
import { Euler } from 'three/src/math/Euler.js'
import { Quaternion } from 'three/src/math/Quaternion.js'
import { Vector3 } from 'three/src/math/Vector3.js'
import type { MotionPose, Vec3 } from './types'
import { flatPhone, stringsToPhone, phoneToAthlete } from './grip'

export interface ImuReading {
  t: number
  /** Device axes, degrees per second, as supplied by DeviceMotion. */
  rotation: Vec3 | null
  linear: Vec3 | null
  gravity: Vec3 | null // Acceleration including gravity.
  orientation: { alpha: number | null; beta: number; gamma: number } | null
  orientationTime?: number
}

const deg = Math.PI / 180
const secondsToCalibrate = .7
const mounts = { left: phoneToAthlete('left'), right: phoneToAthlete('right') }
const vec = (v: Vec3) => new Vector3(v.x, v.y, v.z)
const data = (v: Vector3): Vec3 => ({ x: v.x, y: v.y, z: v.z })
const gain = (rate: number, dt: number) => -Math.expm1(-rate * dt)
const size = (v: Vec3 | null) => v ? Math.hypot(v.x, v.y, v.z) : 0
const valid = (v: Vec3 | null) => !v || [v.x, v.y, v.z].every(Number.isFinite)

function attitude(s: ImuReading) {
  const a = s.orientation
  if (!a || a.alpha === null || ![a.alpha, a.beta, a.gamma].every(Number.isFinite) ||
      s.t - (s.orientationTime ?? s.t) > 85) return null
  return new Quaternion().setFromEuler(new Euler(a.beta * deg, a.gamma * deg, a.alpha * deg, 'ZXY'))
}

function rotationVector(q: Quaternion, dt: number) {
  if (q.w < 0) q.set(-q.x, -q.y, -q.z, -q.w)
  const v = new Vector3(q.x, q.y, q.z)
  const length = v.length()
  return length > 1e-8 && dt > 0 ? v.multiplyScalar(2 * Math.atan2(length, q.w) / (dt * length)) : v.set(0, 0, 0)
}

/** Relative strapdown attitude filter. The state lives in the physical neutral
 * phone basis until emission. UI autorotation never changes physical axes. */
export class GripFusion {
  constructor(private readonly flatCalibration = false) {}
  readonly basis=new DeviceBasis()
  private relative = new Quaternion()
  private anchor: Quaternion | null = null
  private lastAttitude: Quaternion | null = null
  private bias = new Vector3()
  private baseGravity = new Vector3()
  private acceleration = new Vector3()
  private spin = new Vector3()
  private previous: number | null = null
  private lastObservation = -Infinity
  private quiet = 0
  private count = 0
  private gravityCount = 0
  private epoch = 0
  ready = false
  hz = 0
  source: 'gyro' | 'orientation' | 'missing' = 'missing'

  get progress() { return this.ready ? 1 : Math.min(1, this.quiet / secondsToCalibrate, this.count / 8) }

  recenter() {
    this.basis.reset()
    this.relative.identity()
    this.anchor = this.lastAttitude = null
    this.bias.set(0, 0, 0)
    this.baseGravity.set(0, 0, 0)
    this.acceleration.set(0, 0, 0)
    this.spin.set(0, 0, 0)
    this.previous = null
    this.lastObservation = -Infinity
    this.quiet = this.count = this.gravityCount = this.hz = 0
    this.ready = false
    this.source = 'missing'
    this.epoch++
  }

  update(s: ImuReading, hand: MotionPose['hand']): MotionPose | null {
    if (!Number.isFinite(s.t) || !valid(s.rotation) || !valid(s.linear) || !valid(s.gravity)) return null
    if (this.previous !== null && s.t <= this.previous) return null
    if (this.previous !== null && s.t - this.previous > 250) this.recenter()
    if(this.flatCalibration) {
      const previousScale=this.basis.scale
      s=this.basis.read(s,this.ready)
      if(previousScale!==this.basis.scale) {
        this.gravityCount=this.count=this.quiet=0
        this.baseGravity.setScalar(0)
        this.bias.setScalar(0)
      }
    }
    const observed = attitude(s)
    this.source = s.rotation ? 'gyro' : observed ? 'orientation' : 'missing'
    if (this.source === 'missing') return null
    const dt = this.previous === null ? 0 : (s.t - this.previous) * .001
    this.previous = s.t
    if (dt > 0) this.hz = this.hz ? this.hz + (1 / dt - this.hz) * gain(3, dt) : 1 / dt

    const observationTime = s.orientationTime ?? s.t
    const fresh = observed && observationTime > this.lastObservation
    let measuredSpin = new Vector3()
    if (fresh) {
      if (this.lastAttitude) measuredSpin = rotationVector(this.lastAttitude.clone().invert().multiply(observed), (observationTime - this.lastObservation) * .001)
      this.lastObservation = observationTime
      this.lastAttitude = observed
    }
    const rate = s.rotation ? vec(s.rotation).multiplyScalar(deg) : measuredSpin
    const gravity = s.gravity ? vec(s.gravity) : null
    if (gravity && s.linear) gravity.sub(s.linear)
    if (!this.ready) {
      // OS attitude supplies the screen-up sign independently of compass yaw.
      // Without absolute attitude, use the gravity plane when available.
      const level = observed ? 1 - 2*(observed.x**2 + observed.y**2)
        : s.orientation ? Math.cos(s.orientation.beta*deg)*Math.cos(s.orientation.gamma*deg)
        : gravity && gravity.lengthSq() > 1 ? gravity.z/gravity.length() : 1
      if ((this.flatCalibration && level < Math.cos(12*deg)) || size(s.linear) > 1.4 || rate.length() > .13 || measuredSpin.length() > .13 || (gravity && Math.abs(gravity.length() - 9.81) > 2)) {
        this.quiet = this.count = this.gravityCount = 0
        this.bias.set(0, 0, 0)
        this.baseGravity.set(0, 0, 0)
        return null
      }
      this.quiet += dt
      this.count++
      if (s.rotation) this.bias.lerp(rate, 1 / this.count)
      if (gravity) this.baseGravity.lerp(gravity, 1 / ++this.gravityCount)
      if (this.progress < 1) return null
      this.ready = true
      if (observed) this.anchor = observed.clone().invert()
    }
    if (s.rotation) {
      const corrected = rate.sub(this.bias)
      // Learn residual zero-rate bias only at very low speed, where both
      // independent attitude and acceleration measurements also indicate rest.
      if (fresh && corrected.length() < .025 && measuredSpin.length() < .008 && size(s.linear) < .35) {
        this.bias.addScaledVector(corrected, gain(.25, dt))
      }
      const speed = corrected.length()
      if (speed > 1e-6) this.relative.multiply(new Quaternion().setFromAxisAngle(corrected.clone().divideScalar(speed), speed * dt))
      this.spin.lerp(corrected, gain(70, dt))
    }
    if (fresh) {
      if (!this.anchor) this.anchor = this.relative.clone().multiply(observed.clone().invert())
      const target = this.anchor.clone().multiply(observed)
      if (s.rotation) {
        // Use the OS attitude as a slow drift reference. Limit corrections if
        // its yaw reference jumps or is late during a rapid wrist rotation.
        const angle = this.relative.angleTo(target)
        const step = Math.min(gain(1.7, dt), .45 * dt / Math.max(1e-6, angle))
        this.relative.slerp(target, step)
      } else {
        this.relative.copy(target)
        this.spin.copy(measuredSpin)
      }
    }
    if (!s.rotation && !fresh) this.spin.multiplyScalar(Math.exp(-30 * dt))
    if (gravity && this.baseGravity.lengthSq() > 1 && Math.abs(gravity.length() - this.baseGravity.length()) < .8 &&
        size(s.linear) < 1.5 && (s.linear || this.spin.length() < 1.5)) {
      // The measured gravity direction in the neutral frame should coincide
      // with calibration. This corrects tilt, including on devices with the
      // opposite gravity sign. Gravity cannot correct heading.
      const current = gravity.clone().normalize().applyQuaternion(this.relative)
      const error = new Quaternion().setFromUnitVectors(current, this.baseGravity.clone().normalize())
      this.relative.premultiply(new Quaternion().slerp(error, gain(1.5, dt)))
    }
    this.relative.normalize()
    let linear = new Vector3()
    if (s.linear) linear = vec(s.linear).applyQuaternion(this.relative)
    else if (s.gravity && this.baseGravity.lengthSq() > 1) linear = vec(s.gravity).applyQuaternion(this.relative).sub(this.baseGravity)
    const mount = this.flatCalibration ? flatPhone : mounts[hand]
    this.acceleration.lerp(linear.applyQuaternion(mount), gain(55, dt))
    // Device X points right, Y toward its top and Z out of the screen.
    // Conjugation expresses that same relative rotation in athlete axes.
    const q = mount.clone().multiply(this.relative).multiply(this.flatCalibration ? stringsToPhone(hand) : mount.clone().invert())
    return {
      q: { x: q.x, y: q.y, z: q.z, w: q.w },
      omega: data(this.spin.clone().applyQuaternion(this.flatCalibration ? stringsToPhone(hand).invert() : mount).clampLength(0, 45)),
      acceleration: data(this.acceleration.clone().clampLength(0, 100)),
      time: s.t, epoch: this.epoch, hand
    }
  }
}
