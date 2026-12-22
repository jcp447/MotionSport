import { Vector3, Quaternion } from 'three'
import { stringsToPhone } from '../motion/grip'
import type { BodyFusion } from '../motion/body'
import type { Mode, Move } from './chart'

const unit = (x: number) => Math.min(1, Math.max(0, x))
const wrap = (x: number) => Math.atan2(Math.sin(x), Math.cos(x))
export type Sample = { t: number; v: number[]; confidence: number[]; energy?: number }
type Sensor = 'camera' | 'phone'
export function readBody(body: BodyFusion, i: number, now: number, seconds: number) {
  const sources: Partial<Record<Sensor, Sample>> = {}
  const tr = body.tracks.get(i),
    mobile = body.phones.get(i)
  if (tr && !tr.lost && !tr.locked && now - tr.at < 450) {
    const p = tr.value,
      w = tr.world,
      c = tr.calibration.origin
    const conf = (...ids: number[]) =>
      Math.min(
        ...ids.map((j) => {
          const a = tr.points[j]
          return a.y < 0 || a.y > 1 || a.x < 0 || a.x > 1
            ? 0
            : unit((Math.min(a.visibility, w[j].visibility) - 0.42) / 0.42)
        }),
      )
    const trunk = conf(11, 12, 23, 24)
    const right = conf(12, 16),
      left = conf(11, 15)
    const lift = w[27].y - w[28].y
    const feet = conf(27, 28),
      knees = Math.max(conf(25), conf(26))
    const elbow = (j: number) => Math.atan2(w[j].y - w[j + 2].y, Math.abs(w[j + 2].x - w[j].x) + 0.06)
    const point = (j: number) => new Vector3().copy(w[j])
    const bend = (j: number) =>
      Math.min(
        0.29,
        (Math.max(
          0,
          point(j + 2)
            .sub(point(j))
            .angleTo(point(j + 4).sub(point(j + 2))) - 0.16,
        ) *
          0.29) /
          1.35,
      )
    const legScale = 0.87 / Math.max(0.5, tr.calibration.height - 0.5 * 1.45)
    sources.camera = {
      t: seconds - (now - tr.at) / 1000,
      v: [
        -p.right.x,
        p.right.y,
        p.left.x,
        p.left.y,
        ((c.x - tr.center.x) * 0.5) / c.h,
        p.crouch,
        p.turn,
        p.tilt,
        Math.max(0, lift) * legScale,
        Math.max(0, -lift) * legScale,
        p.hipTurn,
        p.head,
        elbow(12),
        elbow(11),
        bend(24),
        bend(23),
      ],
      confidence: [
        right,
        right,
        left,
        left,
        trunk,
        knees,
        trunk,
        trunk,
        feet,
        feet,
        conf(23, 24),
        conf(0, 7, 8),
        conf(12, 14),
        conf(11, 13),
        conf(24, 26, 28),
        conf(23, 25, 27),
      ],
    }
  }
  if (mobile && now - mobile.at < 200) {
    const { q, acceleration, omega, hand } = mobile.pose
    const axis = new Vector3(0, 1, 0).applyQuaternion(
      new Quaternion().copy(q).multiply(stringsToPhone(hand).invert()),
    )
    const j = hand === 'right' ? 0 : 2
    const v = [0, 0, 0, 0],
      confidence = [0, 0, 0, 0]
    v[j] = axis.x * (j ? 1 : -1) * 0.62
    v[j + 1] = axis.y * 0.62
    confidence[j] = confidence[j + 1] = 1
    sources.phone = {
      t: seconds - (now - mobile.at) / 1000,
      v,
      confidence,
      energy:
        Math.hypot(omega.x, omega.y, omega.z) * 0.15 +
        Math.hypot(acceleration.x, acceleration.y, acceleration.z) * 0.045,
    }
  }
  return sources
}
const scale = [0.52, 0.52, 0.52, 0.52, 0.36, 0.25, 1.1, 0.38, 0.32, 0.32, 1, 1, 1.35, 1.35, 0.27, 0.27]
const difference = (a: number, b: number, j: number) => (j === 6 || j >= 10 ? wrap(a - b) : a - b)
function evaluate(stream: Sample[], move: Move, level: number) {
  const start = stream.reduce<Sample | undefined>(
    (best, s) => (!best || Math.abs(s.t - move.start) < Math.abs(best.t - move.start) ? s : best),
    undefined,
  )
  const from = move.from,
    to = move.target
  const phone = stream[0]?.energy !== undefined
  const peak = Math.max(
    0,
    ...stream.filter((s) => s.t >= move.start && s.t <= move.end + move.tolerance).map((s) => s.energy ?? 0),
  )
  const span = move.end - move.start
  let best = -1
  for (const s of stream) {
    const delay = Math.abs(s.t - move.end)
    if (delay > move.tolerance) continue
    let weight = 0,
      accuracy = 0,
      motion = 0,
      activity = 0,
      expected = 0
    const paired = start && Math.abs(start.t - move.start) < Math.min(0.24, span * 0.48) && s.t > start.t
    const middle = stream.reduce(
      (best, p) =>
        Math.abs(p.t - (s.t + move.start) / 2) < Math.abs(best.t - (s.t + move.start) / 2) ? p : best,
      s,
    )
    let path = 0,
      pathWeight = 0
    s.v.forEach((value, j) => {
      const w = s.confidence[j] * (move.weights[j] ?? 0.36)
      if (!w) return
      weight += w
      const delta = difference(to[j], from[j], j) / scale[j]
      const change = paired ? difference(value, start!.v[j], j) / scale[j] : 0
      const precision = 1 + level * 0.12
      accuracy += w * unit(1.13 - (precision * Math.abs(difference(value, to[j], j))) / scale[j])
      if (paired && start!.confidence[j] > 0.3) {
        const relevance = w * Math.abs(delta)
        if (middle.t > start!.t && middle.t < s.t && middle.confidence[j] > 0.3) {
          const partial = difference(middle.v[j], start!.v[j], j) / scale[j]
          path +=
            relevance * unit(1.2 - Math.abs(partial - difference(move.middle[j], from[j], j) / scale[j]))
          pathWeight += relevance
        }
        expected += relevance
        activity += w * Math.abs(change)
        motion += relevance * unit(1.12 - (precision * Math.abs(change - delta)) / (0.7 + Math.abs(delta)))
      }
    })
    if (!weight) continue
    const travel = expected > 0.04 ? motion / expected : unit(1 - activity / weight)
    const timing = 1 - delay / move.tolerance
    const exertion = phone ? unit(1.18 - Math.abs(peak - ((expected / weight) * 0.45) / span) / 2.8) : travel
    const rhythm = pathWeight ? path / pathWeight : travel
    let score =
      ((0.44 * accuracy) / weight + 0.27 * travel + 0.1 * timing + 0.09 * exertion + 0.1 * rhythm) *
      (0.8 + 0.2 * timing)
    if (!paired || (!phone && weight < 3)) score = Math.min(score, 0.64)
    if (!paired || activity < Math.max(0.05, expected * 0.19) || (phone && peak < 0.075)) score = 0
    best = Math.max(best, score)
  }
  return best
}
export class Judge {
  streams: { camera: Sample[]; phone: Sample[] } = { phone: [], camera: [] }
  index = 0
  points = 0
  combo = 0
  sum = 0
  perfect = 0
  rating = ''
  constructor(
    public moves: Move[],
    public mode: Mode,
    public level: number,
  ) {}
  get accuracy() {
    return Math.round((100 * this.sum) / Math.max(1, this.index))
  }
  get stars() {
    return [20, 40, 60, 78, 92].filter((t) => this.accuracy >= t).length
  }
  add(source: Sensor, s: Sample) {
    const list = this.streams[source]
    if (!list.length || s.t > list[list.length - 1].t + 0.005) list.push(s)
    if (list.length > 320) list.shift()
  }
  advance(t: number) {
    while (this.index < this.moves.length) {
      const m = this.moves[this.index]
      if (t < m.end + m.tolerance + 0.16) break

      const cam = evaluate(this.streams.camera, m, this.level)
      const phone = evaluate(this.streams.phone, m, this.level)
      const value =
        this.mode === 'hybrid'
          ? cam < 0
            ? Math.min(0.68, phone)
            : phone < 0
              ? Math.min(0.81, cam)
              : 0.72 * cam + 0.28 * phone
          : this.mode === 'camera'
            ? cam
            : phone
      const score = Math.max(0, value)
      this.rating =
        score >= 0.92
          ? 'PERFECT'
          : score >= 0.77
            ? 'GREAT'
            : score >= 0.58
              ? 'GOOD'
              : score >= 0.38
                ? 'OK'
                : 'MISS'
      this.perfect += Number(this.rating === 'PERFECT')
      this.combo = score >= 0.58 ? this.combo + 1 : 0
      this.points += score < 0.38 ? 0 : Math.round(100 * score * this.multiplier * (m.special ? 2 : 1))
      this.sum += score
      this.index++
      for (const list of Object.values(this.streams))
        while (list.length && list[0].t < m.end - 0.28) list.shift()
    }
  }
  get multiplier() {
    return 1 + Math.min(3, Math.floor(this.combo / 5)) * 0.25
  }
}
