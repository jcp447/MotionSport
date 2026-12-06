import { describe, expect, it } from 'vitest'
import { Quaternion, Vector3 } from 'three'
import { solveArm, TENNIS_RACKET } from '../src/motion/arm'
import { PoseTimeline } from '../src/motion/timeline'
import type { MotionPose, Quat, Vec3 } from '../src/motion/types'

const zero = { x: 0, y: 0, z: 0 }
const up = new Vector3(0, 1, 0)
const forward = new Vector3(0, 0, 1)
const vector = (v: Vec3) => new Vector3().copy(v)
const quat = (q: Quat) => new Quaternion().copy(q)
const pose = (time = 0, q = new Quaternion(), extra: Partial<MotionPose> = {}): MotionPose => ({
  time, q: { x: q.x, y: q.y, z: q.z, w: q.w }, omega: zero, acceleration: zero, epoch: 1, hand: 'right', ...extra,
})

describe('arm solve in player coordinates', () => {
  it('mirrors the neutral shoulder, elbow, hand and racket center for a left hand', () => {
    const right = solveArm(pose())
    const left = solveArm({ ...pose(), hand: 'left' })
    for (const joint of ['shoulder', 'elbow', 'wrist', 'center'] as const) {
      expect(left[joint].x).toBeCloseTo(-right[joint].x)
      expect(left[joint].y).toBeCloseTo(right[joint].y)
      expect(left[joint].z).toBeCloseTo(right[joint].z)
    }
    expect(right.wrist.x).toBeLessThan(right.shoulder.x)
    expect(right.wrist.z).toBeGreaterThan(right.shoulder.z)
  })
  it('keeps bone lengths and mesh-to-collider geometry through an overhead/backhand sweep', () => {
    const tiltedAxis = new Vector3(1, .2, .7).normalize()
    let lastElbow: Vector3 | null = null
    for (let degrees = -180; degrees <= 180; degrees++) {
      const q = new Quaternion().setFromAxisAngle(tiltedAxis, degrees * Math.PI / 180)
      const arm = solveArm(pose(degrees + 180, q))
      const elbow = vector(arm.elbow)
      expect(vector(arm.wrist).distanceTo(elbow)).toBeCloseTo(.306, 6)
      expect(vector(arm.shoulder).distanceTo(elbow)).toBeCloseTo(.338, 6)
      const center = new Vector3(TENNIS_RACKET.gripToCenter, 0, 0).applyQuaternion(arm.rotation).add(arm.wrist)
      expect(center.distanceTo(arm.center)).toBeLessThan(1e-8)
      if (lastElbow) expect(lastElbow.distanceTo(elbow)).toBeLessThan(.02)
      lastElbow = elbow
    }
  })
  it('transfers wrist pronation directly to the string plane without displacing the grip', () => {
    const neutral = solveArm(pose())
    const shaft = vector(neutral.center).sub(neutral.wrist).normalize()
    const twist = new Quaternion().setFromAxisAngle(shaft, Math.PI / 3)
    const turned = solveArm(pose(100, twist))
    expect(vector(turned.center).distanceTo(neutral.center)).toBeLessThan(1e-8)
    expect(vector(turned.wrist).distanceTo(neutral.wrist)).toBeLessThan(1e-8)
    expect(forward.clone().applyQuaternion(turned.rotation).angleTo(forward)).toBeCloseTo(Math.PI / 3, 5)
    expect(turned.rotation).toEqual(structuredClone(turned.rotation))
  })
  it('follows a slow, small rotation with zero acceleration at rest', () => {
    const neutral = solveArm(pose())
    const turned = solveArm(pose(1000, new Quaternion().setFromAxisAngle(up, .04)))
    expect(quat(turned.rotation).angleTo(quat(neutral.rotation))).toBeCloseTo(.04, 5)
    expect(vector(turned.center).distanceTo(neutral.center)).toBeGreaterThan(.025)
  })
})

describe('per-controller motion timeline', () => {
  it('maps independent sender/host clocks and interpolates across opposite quaternion signs', () => {
    const stream = new PoseTimeline()
    const start = 1_000_000, host = 2915
    const end = new Quaternion().setFromAxisAngle(up, .8)
    end.set(-end.x, -end.y, -end.z, -end.w) // same rotation on the other quaternion hemisphere
    stream.push(pose(start), host)
    stream.push(pose(start + 24, end), host + 24)
    expect(quat(stream.sample(host + 24)!.q).angleTo(new Quaternion())).toBeCloseTo(.4, 5)
    expect(stream.sample(host + 24)!.time).toBeCloseTo(start + 12, 4)
  })
  it('ignores reordering and duplicated samples, restarts after packet loss and rejects obsolete calibration', () => {
    const s = new PoseTimeline()
    expect(s.push(pose(10), 80)).toBe('reset')
    expect(s.push(pose(25), 96)).toBe('accepted')
    expect(s.push(pose(25), 97)).toBe('ignored')
    expect(s.push(pose(19), 99)).toBe('ignored')
    expect(s.sample(195, false)).toBeNull()
    expect(s.sample(195)).not.toBeNull()
    expect(s.sample(252)).toBeNull()
    expect(s.push(pose(200), 270)).toBe('reset')
    expect(s.push({ ...pose(216), epoch: 2 }, 286)).toBe('reset')
    expect(s.push(pose(220), 287)).toBe('ignored')
    expect(s.sample(287)!.epoch).toBe(2)
    expect(s.push({ ...pose(232), epoch: 2, hand: 'left' }, 302)).toBe('reset')
    s.clear()
    expect(s.sample(302)).toBeNull()
  })
  it('predicts a bounded visual rotation and never predicts a measured contact', () => {
    const stream = new PoseTimeline()
    const q = new Quaternion().setFromAxisAngle(forward, .7)
    stream.push(pose(0, q, { omega: { x: 100, y: 0, z: 0 } }), 100)
    const expected = q.clone().multiply(new Quaternion().setFromAxisAngle(new Vector3(1, 0, 0), Math.PI * 8 / 180))
    expect(quat(stream.sample(150)!.q).angleTo(expected)).toBeLessThan(1e-6)
    expect(quat(stream.sample(160)!.q).angleTo(expected)).toBeLessThan(1e-6)
    expect(quat(stream.sample(150, false)!.q).angleTo(q)).toBeLessThan(1e-6)
    expect(stream.sample(150, false)!.time).toBe(0)
  })
  it('turns a linear impulse into bounded temporary reach at 30, 60 and 120 Hz', () => {
    const extents: number[] = []
    for (const rate of [30, 60, 120]) {
      const s = new PoseTimeline()
      let maximum = 0
      for (let i = 0; i <= 3 * rate; i++) {
        const t = i / rate, ms = t * 1000
        s.push(pose(ms, new Quaternion(), { acceleration: { x: 0, y: 0, z: t < .3 ? 15 : 0 } }), ms)
        maximum = Math.max(maximum, s.sample(ms)!.displacement.z)
      }
      expect(maximum).toBeGreaterThan(.14)
      expect(maximum).toBeLessThanOrEqual(.181)
      expect(Math.abs(s.sample(3000)!.displacement.z)).toBeLessThan(1e-6)
      extents.push(maximum)
    }
    expect(Math.max(...extents) - Math.min(...extents)).toBeLessThan(.011)
  })
})

describe('jitter buffer latency at common sensor cadences', () => {
  it.each([30, 60, 120])('bounds the ideal local sampling lag at %s Hz with a 1 rad/s sweep', rate => {
    const stream = new PoseTimeline()
    let packet = 0, worstVisual = 0, worstMeasured = 0
    for (let ms = 0; ms <= 1000; ms++) {
      const t = packet * 1000 / rate
      if (ms >= t) {
        const q = new Quaternion().setFromAxisAngle(up, t / 1000)
        stream.push(pose(t, q, { omega: { x: 0, y: 1, z: 0 } }), 8000 + t)
        packet++
      }
      const actual = new Quaternion().setFromAxisAngle(up, ms / 1000)
      const visual = quat(stream.sample(8000 + ms)!.q)
      const measured = quat(stream.sample(8000 + ms, false)!.q)
      worstVisual = Math.max(worstVisual, actual.angleTo(visual) * 1000)
      worstMeasured = Math.max(worstMeasured, actual.angleTo(measured) * 1000)
    }
    // With no network delay, the visual lag is the presentation delay or the
    // unpredicted tail of a sensor interval, whichever is greater.
    expect(worstVisual).toBeLessThanOrEqual(Math.max(12, 1000 / rate - 12) + .01)
    expect(worstMeasured).toBeLessThanOrEqual(Math.max(12, 1000 / rate) + .01)
  })
})
