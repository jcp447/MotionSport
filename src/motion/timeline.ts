import { Quaternion } from 'three/src/math/Quaternion.js'
import { Vector3 } from 'three/src/math/Vector3.js'
import type { ArmInput } from './arm'
import type { MotionPose, Quat, Vec3 } from './types'

const interpolationDelay = 12  // ms, less than one frame at 60 Hz
const maxPrediction = 12       // ms
const contactTimeout = 90      // ms
const displayTimeout = 150     // ms
const copyQ = ({ x, y, z, w }: Quat): Quat => ({ x, y, z, w })
const mix = (a: Vec3, b: Vec3, k: number): Vec3 => ({
  x: a.x + (b.x - a.x) * k, y: a.y + (b.y - a.y) * k, z: a.z + (b.z - a.z) * k,
})
interface TimedPose extends ArmInput { displacement: Vec3 }

/** One small jitter buffer per controller. Sender and receiver clocks have unrelated origins. */
export class PoseTimeline {
  private frames: TimedPose[] = []
  private offset = 0
  private received = -Infinity
  private velocity = new Vector3()
  private displacement = new Vector3()

  clear() {
    this.frames.length = 0
    this.received = -Infinity
    this.velocity.setScalar(0)
    this.displacement.setScalar(0)
  }

  push(pose: MotionPose, receivedMs: number): 'reset' | 'accepted' | 'ignored' {
    const previous = this.frames.at(-1)
    if (!Number.isFinite(receivedMs) || !Number.isFinite(pose.time) || receivedMs < this.received) return 'ignored'
    if (previous && (pose.epoch < previous.epoch || (pose.epoch === previous.epoch && pose.time <= previous.time))) return 'ignored'
    const sinceSender = previous ? pose.time - previous.time : 0
    const reset = !previous || previous.epoch !== pose.epoch || previous.hand !== pose.hand
      || receivedMs - this.received > contactTimeout || sinceSender > contactTimeout
    const transit = receivedMs - pose.time
    if (reset) {
      this.clear()
      this.offset = transit
    } else {
      // The shortest observed transit estimates the relative clock origin.
      // Let it rise slowly to accommodate clocks that run at different rates.
      this.offset = Math.min(transit, this.offset + sinceSender * .002)
      this.integrateReach(mix(previous.acceleration, pose.acceleration, .5), sinceSender / 1000)
    }
    const { x, y, z } = this.displacement
    this.frames.push({ ...pose, displacement: { x, y, z } })
    if (this.frames.length > 12) this.frames.shift()
    this.received = receivedMs
    return reset ? 'reset' : 'accepted'
  }

  /** Critically damped inertial reach. Persistent sensor offsets cannot cause a growing translation. */
  private integrateReach(acceleration: Vec3, dt: number) {
    const lambda = 8
    const decay = Math.exp(-lambda * dt)
    const equilibrium = new Vector3().copy(acceleration).clampLength(0, 35).multiplyScalar(1 / lambda ** 2)
    const error = this.displacement.clone().sub(equilibrium)
    const slope = this.velocity.clone().addScaledVector(error, lambda)
    this.displacement.copy(error).addScaledVector(slope, dt).multiplyScalar(decay).add(equilibrium).clampLength(0, .18)
    this.velocity.addScaledVector(slope, -lambda * dt).multiplyScalar(decay).clampLength(0, 2.5)
  }

  /** Pass false for collision detection: a predicted wrist never awards a point. */
  sample(nowMs: number, predict = true): TimedPose | null {
    const latest = this.frames.at(-1)
    if (!latest || !Number.isFinite(nowMs) || nowMs - this.received > (predict ? displayTimeout : contactTimeout)) return null
    const time = nowMs - this.offset - interpolationDelay
    if (time <= this.frames[0].time) return this.frames[0]
    for (let i = this.frames.length - 1; i > 0; i--) {
      const a = this.frames[i - 1], b = this.frames[i]
      if (time < a.time || time >= b.time) continue
      const k = (time - a.time) / (b.time - a.time)
      const q = new Quaternion().copy(a.q).slerp(new Quaternion().copy(b.q), k)
      return { ...a, time, q: copyQ(q), omega: mix(a.omega, b.omega, k),
        acceleration: mix(a.acceleration, b.acceleration, k), displacement: mix(a.displacement, b.displacement, k) }
    }
    const ahead = time - latest.time
    if (!predict || ahead <= 0) return latest
    const axis = new Vector3().copy(latest.omega)
    const speed = axis.length()
    if (speed < 1e-5) return latest
    const horizon = Math.min(ahead, maxPrediction)
    const angle = Math.min(speed * horizon / 1000, Math.PI * 8 / 180)
    const step = new Quaternion().setFromAxisAngle(axis.divideScalar(speed), angle)
    const q = new Quaternion().copy(latest.q).multiply(step).normalize()
    return { ...latest, time: latest.time + horizon, q: copyQ(q) }
  }
}
