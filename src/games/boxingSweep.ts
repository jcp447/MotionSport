import type { BodyFusion } from '../motion/body'
import type { PunchIntent } from './boxingIntent'
import { clamp } from './sportTools'

type Track = NonNullable<ReturnType<BodyFusion['tracks']['get']>>
type Projection = {
  at: number
  x: number
  y: number
  ex: number
  ey: number
  angle: number
  opposite?: number
  confidence: number
}

// An independent view of the same glove, before depth reconstruction. Positive
// X always means inward. Shoulder width cancels aspect ratio and scale; avoid
// side views where foreshortening makes that reference ill-conditioned.
function project(t: Track, right: boolean): Projection | undefined {
  const p = t.points,
    i = right ? 12 : 11
  const shoulder = p[i],
    elbow = p[i + 2],
    fist = p[i + 4]
  const confidence = Math.min(p[11].visibility, p[12].visibility, elbow.visibility, fist.visibility)
  const span = p[11].x - p[12].x
  const height = Math.hypot(p[11].x + p[12].x - p[23].x - p[24].x, p[11].y + p[12].y - p[23].y - p[24].y) / 2
  if (
    confidence < 0.56 ||
    span < 0.055 ||
    height < 0.06 ||
    Math.min(p[23].visibility, p[24].visibility) < 0.43
  )
    return
  const dx = ((right ? 1 : -1) * 0.36) / span
  const dy = -0.52 / height
  const other = right ? 11 : 12
  const angle = Math.atan2(t.world[11].z - t.world[12].z, t.world[11].x - t.world[12].x)
  if (Math.cos(angle) < 0.6) return
  return {
    at: t.at,
    x: (fist.x - shoulder.x) * dx,
    y: (fist.y - shoulder.y) * dy,
    ex: (elbow.x - shoulder.x) * dx,
    ey: (elbow.y - shoulder.y) * dy,
    angle,
    opposite: p[other + 4].visibility >= 0.56 ? (p[other + 4].y - p[other].y) * dy : undefined,
    confidence,
  }
}

// Arms moving across the face or outside the frame can lose their depth
// briefly. Keep the reliable image trajectory through that gap, never create
// a missing joint or count render ticks as new observations.
export class ProjectedSweep {
  private path: Projection[] = []
  private last = -Infinity
  private armed = false
  reset() {
    this.path.length = 0
    this.last = -Infinity
    this.armed = false
  }
  observe(t: Track, right: boolean, busy: boolean) {
    if (t.at <= this.last) return
    if (busy || t.at - this.last > 210) this.reset()
    this.last = t.at
    if (busy) return
    const s = project(t, right)
    if (!s) return
    const path = this.path
    while (path.length && (s.at - path[0].at > 450 || path.length >= 30)) path.shift()
    const prev = path.at(-1)
    if (!prev || s.at - prev.at > 190) {
      this.armed = false
      path.length = 0
      path.push(s)
      return
    }
    path.push(s)
    // A retracted or lowered fist arms this hand. Returning from a punch
    // must not itself count as the start of the next strike.
    if (s.ey < -0.115 && s.y < 0.2 && prev.ey < -0.1 && prev.y < 0.22) this.armed = true
    if (!this.armed || path.length < 3) return
    let low = 0,
      wide = 0
    for (let i = 1; i < path.length; i++) {
      if (path[i].x < path[wide].x) wide = i
      if (path[i].y < path[low].y) low = i
    }
    // A held wind-up is not travel. Start the speed estimate at the
    // last sample on the plateau instead of the oldest minimum.
    const bottom = path[low].y,
      outside = path[wide].x
    for (let i = 1; i < path.length; i++) {
      if (path[i].x <= outside + 0.018) wide = i
      if (path[i].y <= bottom + 0.046) low = i
    }
    const a = path[wide],
      b = path[low]
    const inward = s.x - a.x,
      lift = s.y - b.y
    const wideArm = a.x < -0.36 && a.ex < -0.105
    const lifting = lift > 0.115 && s.ey - b.ey > 0.05 && s.y > prev.y + 0.008
    const outward = wideArm && s.at - a.at <= 340
    // Ignore bilateral guard raises. A torso turn alone changes the global
    // positions but won't lift the elbow with respect to the same shoulder.
    if (
      lift > 0.1 &&
      s.opposite !== undefined &&
      b.opposite !== undefined &&
      s.opposite - b.opposite > 0.12 &&
      s.opposite > -0.025 &&
      !wideArm
    )
      return { pending: true }
    const sweep =
      outward &&
      inward > 0.245 &&
      s.x > -0.17 &&
      (s.ex < 0.12 || (s.ex < 0.21 && a.ex < -0.22 && inward > 0.52)) &&
      s.ey > -0.125 &&
      s.y > -0.14 &&
      s.x > prev.x + 0.015
    const rising =
      !outward &&
      lifting &&
      lift > 0.225 &&
      s.y > 0.115 &&
      s.ey - b.ey > 0.115 &&
      s.ey > -0.145 &&
      s.y - s.ey > 0.12 &&
      Math.abs(s.x - b.x) < lift * 0.79 &&
      Math.abs(s.x) < 0.245
    if (!sweep && !rising) return { pending: outward, lifting }
    const start = sweep ? wide : low
    const origin = path[start],
      ms = s.at - origin.at
    const distance = sweep ? inward : lift
    if (ms < 35 || ms > 420 || (distance * 1000) / ms < 0.77 || Math.abs(s.angle - origin.angle) > 0.91)
      return
    // Require corroboration beyond a single jump. A sparse capture may
    // show just one inward step after a clearly visible outward wind-up.
    let travel = 0,
      largest = 0,
      elbowTravel = 0
    for (let i = start + 1; i < path.length; i++) {
      const v = path[i],
        u = path[i - 1]
      const step = Math.abs(sweep ? v.x - u.x : v.y - u.y)
      largest = Math.max(largest, step)
      travel += step
      elbowTravel += Math.hypot(v.ex - u.ex, v.ey - u.ey)
    }
    const load =
      sweep &&
      start >= 2 &&
      a.x < path[0].x - 0.13 &&
      a.ey > path[0].ey + 0.055 &&
      (s.ey > a.ey + 0.025 || s.ex - a.ex > 0.12)
    if ((travel - largest < 0.031 && !load) || travel > distance * 1.48 || (elbowTravel < 0.052 && !load))
      return
    const speed = (distance * 1000) / ms
    const intent: PunchIntent = {
      kind: sweep ? 'hook' : 'uppercut',
      reason: sweep ? 'wideArc' : 'lift',
      low: sweep && s.y < -0.105,
      aim: (right ? 1 : -1) * s.x * 2,
      power: clamp(0.12 + 0.19 * Math.min(3.9, speed)),
      confidence: Math.min(s.confidence, origin.confidence) * (0.7 + 0.19 * clamp(distance / 0.46)),
      ms: Math.round(ms),
    }
    return { intent, samples: path.length, inward: s.x - origin.x, rise: s.y - origin.y }
  }
}
