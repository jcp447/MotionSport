import { describe, expect, it } from 'vitest'
import { Quaternion } from 'three/src/math/Quaternion.js'
import { Vector3 } from 'three/src/math/Vector3.js'
import { GripFusion, type ImuReading } from '../src/motion/fusion'
import { readMotion } from '../src/controller/sensors'
import type { MotionPose } from '../src/motion/types'

const zero = { x: 0, y: 0, z: 0 }
// Gravity projected into the neutral right-handed grip's device axes.
const up = { x: -Math.sqrt(3) / 2, y: .5, z: 0 }
const rest: Omit<ImuReading, 't'> = { rotation: zero, gravity: { x: up.x * 9.81, y: up.y * 9.81, z: 0 }, linear: zero, orientation: null }
const yaw = (speed: number) => ({ x: up.x * speed, y: up.y * speed, z: 0 })

class Trace {
  filter = new GripFusion()
  t = 0
  constructor(readonly hz = 60) {}
  run(n: number, inputs: Partial<ImuReading> = {}, hand: MotionPose['hand'] = 'right') {
    let pose: MotionPose | null = null
    for (let i = 0; i < n; i++) {
      this.t += 1000 / this.hz
      pose = this.filter.update({ ...rest, ...inputs, t: this.t }, hand)
    }
    return pose
  }
  center(inputs: Partial<ImuReading> = {}) {
    const pose = this.run(this.hz, inputs)
    expect(pose?.q.w).toBeCloseTo(1)
    return pose!
  }
}
const quaternion = (p: MotionPose) => new Quaternion(p.q.x, p.q.y, p.q.z, p.q.w)

describe('calibrated phone pose with synthetic IMU traces', () => {
  it('adapts the physical DeviceMotion axes separately from DeviceOrientation angles', () => {
    const ev = { rotationRate: { alpha: 30, beta: -45, gamma: 180 } } as DeviceMotionEvent
    expect(readMotion(ev, null, 90, 0, true).rotation).toEqual({ x: 30, y: -45, z: 180 })
  })
  it.each([30, 60, 120])('integrates 90° yaw across %i Hz samples including sub-threshold motion', hz => {
    const t = new Trace(hz)
    t.center()
    const pose = t.run(hz * 2, { rotation: yaw(45) })!
    expect(pose.q.y).toBeCloseTo(Math.SQRT1_2, 5)
    expect(pose.q.w).toBeCloseTo(Math.SQRT1_2, 5)
    expect(pose.omega.y).toBeCloseTo(Math.PI / 4, 5)
    expect(t.filter.hz).toBeCloseTo(hz)
    const hold = t.run(hz * 3)!
    expect(hold.q.y).toBeCloseTo(pose.q.y, 6)
    expect(Math.abs(hold.omega.y)).toBeLessThan(.0001)
  })
  it('follows consecutive rotations in device, rather than global, axes', () => {
    const t = new Trace()
    t.center({ gravity: null })
    t.run(60, { gravity: null, rotation: yaw(90) })
    const p = t.run(60, { gravity: null, rotation: { x: 45, y: 90 * Math.sqrt(3) / 2, z: 0 } })!
    const aim = new Vector3(0, 0, 1).applyQuaternion(quaternion(p))
    expect(aim.y).toBeCloseTo(1, 4)
    expect(aim.z).toBeCloseTo(0, 4)
    expect(p.omega.x).toBeCloseTo(-Math.PI / 2)
  })
  it('measures movement in calibrated court axes even when the phone has turned', () => {
    const t = new Trace()
    t.center()
    t.run(60, { rotation: yaw(90) })
    const p = t.run(30, { linear: { ...zero, z: -4 }, gravity: { ...rest.gravity!, z: -4 } })!
    expect(p.acceleration.x).toBeCloseTo(4)
    expect(p.acceleration.z).toBeCloseTo(0)
  })
  it('removes stationary sensor bias and rejects movement while centering', () => {
    const t = new Trace()
    expect(t.run(65, { rotation: yaw(45) })).toBe(null)
    const biased = { rotation: { x: .6, y: -.4, z: 1.2 } }
    t.center(biased)
    expect(t.run(1200, biased)?.q.w).toBeCloseTo(1, 6)
  })
  it.each([-1, 1])('uses gravity for tilt drift with sensor gravity sign %i', sign => {
    const t = new Trace()
    const neutral = { gravity: { ...zero, z: sign * 9.81 }, linear: null }
    t.center(neutral)
    const biased = t.run(60, { ...neutral, rotation: { ...zero, x: 30 } })!
    const corrected = t.run(360, neutral)!
    expect(quaternion(biased).angleTo(new Quaternion())).toBeGreaterThan(.1)
    expect(quaternion(corrected).angleTo(new Quaternion())).toBeLessThan(.001)
    expect(Math.abs(corrected.acceleration.z)).toBeLessThan(.01)
  })
  it('uses a fresh OS yaw reference without an Euler discontinuity at north', () => {
    const t = new Trace()
    const neutral = { rotation: null, gravity: null, orientation: { alpha: 350, beta: 0, gamma: 0 } }
    t.center(neutral)
    const p = t.run(1, { ...neutral, orientation: { alpha: 5, beta: 0, gamma: 0 } })!
    expect(p.q.z * Math.sign(p.q.w)).toBeCloseTo(-Math.sin(Math.PI * 15 / 360))
    expect(p.omega.z).toBeCloseTo(-Math.PI * 5)
  })
  it('binds a delayed OS heading to the current gyro pose before correcting drift', () => {
    const t = new Trace()
    t.center()
    const p = t.run(30, { rotation: yaw(90), gravity: null })!
    const anchored = t.run(1, { gravity: null, orientation: { alpha: 230, beta: 0, gamma: 0 } })!
    expect(quaternion(p).angleTo(quaternion(anchored))).toBeLessThan(.0001)
    const correction = t.run(600, { gravity: null, orientation: { alpha: 220, beta: 0, gamma: 0 } })!
    expect(quaternion(correction).angleTo(quaternion(p))).toBeCloseTo(Math.PI / 18, 3)
  })
  it('rejects invalid time and acceleration-only samples, and resets on interruptions', () => {
    const t = new Trace()
    expect(t.run(90, { rotation: null })).toBe(null)
    const before = t.center()
    expect(t.filter.update({ ...rest, t: t.t - 1 }, 'right')).toBe(null)
    expect(t.filter.update({ ...rest, t: NaN }, 'right')).toBe(null)
    expect(t.filter.update({ ...rest, t: t.t + 1, rotation: { ...zero, z: Infinity } }, 'right')).toBe(null)
    t.t += 2000
    expect(t.run(1)).toBe(null)
    expect(t.filter.ready).toBe(false)
    expect(t.center().epoch).toBeGreaterThan(before.epoch)
  })
  it('recenters both handednesses to a neutral grip and starts a distinct generation', () => {
    const t = new Trace()
    t.center()
    const right = t.run(30, { rotation: yaw(90) })!
    t.filter.recenter()
    const leftRest = { gravity: { ...rest.gravity!, x: -rest.gravity!.x } }
    const left = t.run(60, leftRest, 'left')!
    expect(left.hand).toBe('left')
    expect(left.q.w).toBeCloseTo(1, 5)
    expect(left.epoch).toBeGreaterThan(right.epoch)
    expect(t.run(30, { ...leftRest, rotation: { ...yaw(90), x: -yaw(90).x } }, 'left')?.q.y).toBeCloseTo(right.q.y, 5)
  })
})
