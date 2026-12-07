import { Vector3 } from 'three'
import type { MotionPose, Quat } from '../motion/types'
import { ballRadius, sweepStrings, type RacketFrame } from './tennisPhysics'

export const rallyMargin = .21
const timingWindow = .045
const longitudinalLimit = .24

/**
 * Only the path of the approaching ball is time-shifted. The strings always come
 * from measured samples. Cap the distance as well as time so a fast ball cannot
 * be returned from across the court; never extend through a bounce or the net.
 */
export function assistedSweep(from: Vector3, to: Vector3, a: RacketFrame, b: RacketFrame,
  dt: number, before: number, side: number, ageSinceBounce: number) {
  const shift = new Vector3().subVectors(to, from)
  const speed = shift.length() / dt
  if (speed < .01) return null
  shift.normalize()
  const limit = Math.min(timingWindow, longitudinalLimit / speed)
  for (const seconds of [0, -limit / 2, limit / 2, -limit, limit]) {
    if (seconds < -ageSinceBounce) continue
    const f = from.clone().addScaledVector(shift, seconds * speed)
    const t = to.clone().addScaledVector(shift, seconds * speed)
    if (Math.min(f.y, t.y) < ballRadius || Math.min(side*f.z, side*t.z) <= 0) continue
    const contact = sweepStrings(f, t, a, b, dt, rallyMargin)
    if (contact && contact.fraction <= before) return contact
  }
  return null
}

/** Footwork cannot manufacture a swing. Check the motion of the contacted
 * string in the player's frame, over an interval of actual sender samples. */
export function playingStroke(v: Vector3, seconds: number, normal: Vector3, forward: number, assisted: boolean) {
  const speed = v.length()
  if (seconds < .004 || seconds > .09 || speed * seconds < (assisted ? .022 : .006)) return false
  if (speed < (assisted ? .66 : .21)) return false
  if (!assisted) return true
  const through = v.z * forward
  // Brushing across the ball needs a developed stroke. A softer forward
  // movement still supports a controlled volley or drop near the strings.
  return Math.abs(normal.z) >= .20 && through >= -.40 * speed && (through >= .20 * speed || speed >= 1.65)
}

function angularDistance(a: Quat, b: Quat) {
  return 2 * Math.acos(Math.min(1, Math.abs(a.x*b.x + a.y*b.y + a.z*b.z + a.w*b.w)))
}

/** Keep a short record in sender time. A backswing followed by a drive spans
 * a large fraction of its path. Repeated shaking travels far in aggregate
 * while remaining inside a small angular envelope. */
export class StrokeHistory {
  private samples: { time: number; q: Quat; arc: number }[] = []

  clear() { this.samples.length = 0 }

  push(pose: MotionPose) {
    const last = this.samples.at(-1)
    this.samples.push({ time: pose.time, q: pose.q, arc: last ? angularDistance(last.q, pose.q) : 0 })
    while (this.samples.length > 46 || pose.time - this.samples[0].time > 330) this.samples.shift()
  }

  oscillating(sampleTime: number) {
    // At low display rates the receiver may already have the next sample.
    // Only inspect rotations actually used by this physics tick.
    const samples = this.samples
    let end = samples.length - 1
    while (end >= 0 && samples[end].time > sampleTime) end--
    if (end < 4 || samples[end].time - samples[0].time < 180) return false
    const here = samples[end].q
    let path = 0, farthest = 0, radius = 0
    for (let i = 0; i <= end; i++) {
      if (i) path += samples[i].arc
      const d = angularDistance(here, samples[i].q)
      if (d > radius) { radius = d; farthest = i }
    }
    if (radius > .48 || path < .025) return false
    let span = radius
    for (let i = 0; i <= end; i++) span = Math.max(span, angularDistance(samples[farthest].q, samples[i].q))
    return (span < .025 || path >= .32) && span < .48 && span < path * .395
  }
}
