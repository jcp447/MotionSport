import { Quaternion } from 'three/src/math/Quaternion.js'
import { Vector3 } from 'three/src/math/Vector3.js'
import { clamp } from 'three/src/math/MathUtils.js'
import type { Action } from '../core/types'
import type { MotionPose } from './types'
import { flatPhone, stringsToPhone } from './grip'

/** Athlete-relative forward/up and wrist rotation. Local phone roll and UI
 * rotation never choose an axis for the stroke. */
export function bowlingReading(pose: MotionPose) {
  const relative = new Quaternion().copy(pose.q).multiply(stringsToPhone(pose.hand).invert())
  const omega = new Vector3().copy(pose.omega).applyQuaternion(new Quaternion().copy(pose.q))
  const top = new Vector3(0, 0, 1).applyQuaternion(relative.clone().multiply(flatPhone.clone().invert()))
  return { forward: pose.acceleration.z, lift: pose.acceleration.y, lateral: -pose.acceleration.x,
    swing: -omega.x, twist: -omega.y * .72 - omega.z * .28,
    bank: -top.x, pitch: top.y, angle: Math.atan2(top.y,top.z) }
}

export type BowlingReading = ReturnType<typeof bowlingReading>
export function bowlingStrokeDirection(r: BowlingReading): -1 | 0 | 1 {
  if (r.forward < -2.35 || r.swing < -1.05 && r.forward < 1.6) return -1
  if (r.forward > 2.4 || r.swing > 1.65 && r.forward > -.6) return 1
  return 0
}

type Stage = 'approach' | 'backswing' | 'forward'
export class BowlingSwing {
  stage: Stage = 'approach'
  private time = -Infinity
  private peakAt = -Infinity
  private strength = 0
  private velocity = 0
  private count = 0
  private stroke?: BowlingReading

  reset() {
    this.stage = 'approach'
    this.time = this.peakAt = -Infinity
    this.strength = this.velocity = this.count = 0
    this.stroke = undefined
  }

  update(pose: MotionPose) {
    const dt = clamp((pose.time - this.time) / 1000, .008, .035)
    if (pose.time <= this.time) return
    if (this.time > 0 && pose.time - this.time > 210) this.reset()
    this.time = pose.time
    const r = bowlingReading(pose)
    // Signed impulse and pitch rate reject an intentional backswing even at
    // high acceleration. Forward-only strokes still work from a ready hand.
    const direction = bowlingStrokeDirection(r)
    // Braking before pointerup is not a second backswing.
    if (direction === -1 && this.stage==='forward' && this.count>=2 && pose.time-this.peakAt<125) return
    if (direction === -1) {
      this.stage = 'backswing'
      this.velocity = 0
      this.count = 0
      this.strength = 0
      this.stroke = undefined
      return
    }
    if (direction !== 1) return
    this.stage = 'forward'
    this.count++
    this.velocity = this.velocity * Math.exp(-dt * 3.6) + Math.max(0, r.forward) * dt
    const strength = Math.max(r.forward, r.swing * 2.65, this.velocity * 7.3)
    if (strength >= this.strength * .87) {
      this.strength = Math.max(this.strength, strength)
      this.peakAt = pose.time
      this.stroke = r
    }
  }

  release(now: number, sensitivity: number): Action | null {
    const delay = now - this.peakAt
    const r = this.stroke
    const action = r && this.stage === 'forward' && this.count >= 2 && this.strength >= 3.2 && delay >= -5 && now-this.time<=230
      ? {
          kind: 'roll',
          power: clamp((1 - Math.exp(-this.strength * sensitivity / 16)) * (1 - .63 * (1 - Math.exp(-Math.max(0,delay-58)/620))), .09, 1),
          aim: clamp(r.lateral / Math.max(7, this.strength) * .75 + r.bank * .22, -1, 1),
          spin: clamp(r.twist * .24 + r.bank * .24, -1, 1),
          loft: clamp(.38 * r.pitch + .045 * r.lift + clamp((delay-65)*.002,-.13,.13), -1, 1),
        }
      : null
    this.reset()
    return action
  }
}
