import { Euler, Vector3 } from 'three'
import type { BodyFusion, BodyPose } from '../motion/body'
import type { Punch } from './boxingRig'
import { ProjectedSweep } from './boxingSweep'
import { clamp } from './sportTools'

type Hand = BodyPose['hand']
type Track = NonNullable<ReturnType<BodyFusion['tracks']['get']>>
type Phase = 'guard' | 'loading' | 'candidate' | 'strike' | 'recovery' | 'lost'
type Reason =
  | 'quiet'
  | 'tracking'
  | 'reset'
  | 'short'
  | 'turn'
  | 'return'
  | 'unclear'
  | 'wideArc'
  | 'lift'
  | 'elbowArc'
  | 'bent'
  | 'depth'
  | 'opening'
  | 'sweep'
  | 'rise'
  | 'phone'
  | 'button'
  | 'busy'
  | 'tired'
  | 'preparing'
export interface PunchReading {
  player: number
  hand: Hand
  phase: Phase
  reason: Reason
  confidence: number
  kind?: Punch
  low?: boolean
  source?: 'camera' | 'phone' | 'button'
  trace?: { samples: number; across: number; rise: number; forward?: number; bend?: number; angle?: number }
  ms: number
  accepted: boolean
}
interface Sample {
  at: number
  wrist: Vector3
  raw: Vector3
  opening?: number
  elbow?: Vector3
  imageSide?: number
  yaw?: number
  confidence: number
  distance: number
}
export interface PunchIntent {
  kind: Punch
  low: boolean
  aim: number
  power: number
  confidence: number
  ms: number
  reason: Reason
}

// BodyFusion already subtracts the matching shoulder and normalises reach
// to 65 cm. Undo the torso frame *at capture*, not the displayed rotation.
function measure(b: BodyPose, hand: Hand, at: number, track?: Track): Sample | undefined {
  const pose = track?.target ?? b
  const raw = pose[hand]
  let confidence = b.weight * pose.confidence[hand]
  if (confidence < 0.52 || track?.locked || track?.lost) return
  if (!track) {
    const inverse = new Euler(pose.lean, pose.turn, pose.tilt, 'YXZ')
    const wrist = raw.clone().applyEuler(new Euler(-inverse.x, -inverse.y, -inverse.z, 'ZXY'))
    return { at, raw: raw.clone(), wrist, confidence, distance: pose.range }
  }
  const k = hand === 'right' ? 12 : 11
  const p = track.world
  const visibility = (n: number) => Math.min(p[n].visibility, track.points[n].visibility)
  // Preview landmarks may be coasting through occlusion. They cannot
  // authorise an attack, even if the filtered avatar hand still looks stable.
  confidence = Math.min(confidence, visibility(k), visibility(k + 4), visibility(11), visibility(12))
  if (confidence < 0.55 || Math.min(visibility(23), visibility(24)) < 0.43) return
  const joint = (n: number) => new Vector3(p[n].x, -p[n].y, -p[n].z)
  const x = joint(11).sub(joint(12))
  const up = joint(11).add(joint(12)).sub(joint(23)).sub(joint(24))
  const z = new Vector3().crossVectors(x, up)
  if (x.length() < 0.1 || z.length() < 0.04) return
  x.normalize()
  z.normalize()
  const y = new Vector3().crossVectors(z, x)
  const project = (v: Vector3) => new Vector3(v.dot(x), v.dot(y), v.dot(z))
  const sample: Sample = { at, wrist: project(raw), raw: raw.clone(), confidence, distance: pose.range }
  // Independent check in the image plane. Compare displacement from the same
  // shoulder, never absolute screen travel (sidesteps and slips).
  const image = track.points
  const shoulderSpan = Math.abs(image[11].x - image[12].x)
  if (shoulderSpan > 0.05) sample.imageSide = ((image[k + 4].x - image[k].x) * 0.36) / shoulderSpan
  sample.yaw = Math.atan2(x.z, x.x)
  if (visibility(k + 2) > 0.55) {
    const upper = joint(k + 2).sub(joint(k))
    const lower = joint(k + 4).sub(joint(k + 2))
    if (Math.min(upper.length(), lower.length()) > 0.065) {
      sample.elbow = project(upper).multiplyScalar(0.65 / track.calibration[hand])
      sample.opening = 1 - upper.angleTo(lower) / Math.PI
    }
  }
  return sample
}

// A detector belongs to one glove. Its clock only advances on NEW captures.
// Render interpolation, animation, stamina and collision run independently.
export class GloveIntent {
  // Keep the outside load even when the short straight-punch candidate resets.
  // Samples are individual captures, not copies of the displayed glove.
  private readonly projected = new ProjectedSweep()
  private guardX?: number
  private path: Sample[] = []
  private trace?: PunchReading['trace']
  private last?: Sample
  private origin?: Sample
  private identity?: Track
  private phase: Phase = 'lost'
  private noise = 0.007
  private cadence = 0
  private quiet = 0
  private distance = 0
  private largestStep = 0
  private peak = 0
  private observations = 0
  private previousSpeed = 0
  private acceleration = 0
  private decision?: PunchReading
  private until = 0
  private time = 0
  private reason: Reason = 'tracking'
  private score = 0
  readonly velocity = new Vector3()

  get recovering() {
    return this.phase === 'recovery'
  }
  get fresh() {
    return !!this.last && this.time - this.last.at < 200
  }
  reset() {
    this.projected.reset()
    this.clearDepth()
  }
  private clearDepth() {
    this.path.length = 0
    this.trace = undefined
    this.guardX = undefined
    this.origin = this.last = undefined
    this.velocity.setScalar(0)
    this.quiet = this.cadence = this.score = 0
    this.phase = 'lost'
    this.reason = 'tracking'
  }
  read(player: number, hand: Hand): PunchReading {
    if (this.decision && this.time < this.until) return { ...this.decision, player, hand, phase: this.phase }
    return {
      player,
      hand,
      phase: this.phase,
      trace: this.trace,
      reason: this.reason,
      confidence: this.score,
      accepted: false,
      ms: this.origin && this.last ? Math.round(this.last.at - this.origin.at) : 0,
    }
  }
  record(
    hand: Hand,
    source: 'camera' | 'phone' | 'button',
    kind: Punch,
    low: boolean,
    reason: Reason,
    confidence: number,
    ms: number,
    accepted: boolean,
  ) {
    this.projected.reset()
    this.until = this.time + 1250
    this.decision = {
      player: 0,
      hand,
      phase: this.phase,
      source,
      trace: source === 'camera' ? this.trace : undefined,
      kind,
      low,
      reason,
      confidence,
      ms,
      accepted,
    }
    this.phase = accepted ? 'strike' : 'recovery'
    this.quiet = 0
  }
  private anchor(s: Sample, phase: Phase, reason: Reason) {
    this.origin = s
    this.phase = phase
    this.reason = reason
    this.distance =
      this.largestStep =
      this.peak =
      this.acceleration =
      this.observations =
      this.previousSpeed =
      this.score =
        0
  }
  private arcEvidence(s: Sample, sign: number, floor: number) {
    const path = this.path
    while (path.length && (s.at - path[0].at > 415 || path.length >= 28)) path.shift()
    path.push(s)
    const base = path[0]
    let apex = 0,
      relaxed = base.elbow,
      lifted = false
    for (let i = 1; i < path.length; i++) {
      const p = path[i]
      if (sign * (p.wrist.x - path[apex].wrist.x) < 0) apex = i
      // The window can start with a raised calibration hand or a missing
      // elbow. Compare against the lowered guard that precedes the swing,
      // and require outward and upward motion in the same observation.
      if (p.elbow) {
        if (!relaxed || p.elbow.y < relaxed.y) relaxed = p.elbow
        if (p.elbow.y - relaxed.y > 0.052 && sign * (relaxed.x - p.elbow.x) > 0.043) lifted = true
      }
    }
    const a = path[apex],
      ms = s.at - a.at
    const dx = sign * (s.wrist.x - a.wrist.x),
      dz = s.wrist.z - a.wrist.z,
      dy = s.wrist.y - a.wrist.y
    let lateral = 0,
      largest = 0,
      bend = 0,
      peak = 0
    for (let i = apex + 1; i < path.length; i++) {
      const p = path[i],
        v = p.wrist,
        prev = path[i - 1]
      const step = sign * (v.x - prev.wrist.x)
      lateral += Math.abs(step)
      largest = Math.max(largest, step)
      peak = Math.max(peak, (step * 1000) / (p.at - prev.at))
      // Signed distance to the horizontal chord, positive for a sweep
      // that initially moves towards the lens and then turns inwards.
      bend = Math.max(
        bend,
        ((v.z - a.wrist.z) * dx - sign * (v.x - a.wrist.x) * dz) / Math.max(0.01, Math.hypot(dx, dz)),
      )
    }
    const bent = s.opening !== undefined && s.opening < 0.69
    const swingPlane = bent && lifted && !!s.elbow && Math.abs(s.elbow.y - s.wrist.y) < 0.36
    const loaded = sign * (base.wrist.x - a.wrist.x) > 0.09
    const twisting = Math.abs(Math.sin((s.yaw ?? 0) - (base.yaw ?? 0))) > 0.09
    const image =
      a.imageSide !== undefined && s.imageSide !== undefined && sign * (s.imageSide - a.imageSide) > 0.075
    // At 13 Hz the inward part may span only one interval. Require the
    // preceding outside load, elbow travel and a follow-through beyond guard.
    const shortSweep =
      loaded &&
      apex >= 2 &&
      ms >= 60 &&
      sign * (s.wrist.x - base.wrist.x) > 0.06 &&
      !!a.elbow &&
      !!s.elbow &&
      sign * (s.elbow.x - a.elbow.x) > 0.04
    const across =
      dx > Math.max(floor * 1.08, Math.abs(dy) * 1.32) &&
      dx > 0.73 * lateral &&
      (dx - largest > 0.014 || shortSweep) &&
      ms >= 38 &&
      (dx * 1000) / ms > 0.43 &&
      peak > 0.57
    const depthPoor = s.wrist.z < 0.145
    // An uncertain Z estimate is not a veto when elbow and image independently
    // confirm a horizontal swing. A return to guard lacks forward commitment.
    const committed = dz > 0.022 || bend > 0.029 || (!depthPoor && twisting && dz > -0.018)
    const evidence = swingPlane && (image || (!depthPoor && bend > 0.035)) && committed
    const guard = this.guardX ?? base.wrist.x
    const backToGuard =
      sign * (guard - a.wrist.x) > 0.075 && sign * (s.wrist.x - guard) < 0.045 && dz < 0.036 && bend < 0.026
    const hook =
      across &&
      evidence &&
      !backToGuard &&
      s.raw.distanceTo(a.raw) > floor * 0.65 &&
      (!loaded || dx > 0.18) &&
      sign * this.velocity.x > 0.15
    this.trace = { samples: path.length, across: dx, forward: dz, rise: dy, bend, angle: s.opening }
    return { hook, ms, peak, dx, dz, swingPlane, depthPoor, backToGuard }
  }
  observe(
    hand: Hand,
    b: BodyPose | undefined,
    track: Track | undefined,
    now: number,
    busy: boolean,
  ): PunchIntent | undefined {
    this.time = now
    const at = track?.at ?? now
    if (track !== this.identity) {
      this.reset()
      this.decision = undefined
      this.noise = 0.007
      this.identity = track
    }
    if (!b || track?.lost || track?.locked) {
      this.reset()
      return
    }
    // Test age on arrival. The render loop can see a valid sample get old
    // while the next inference runs. Only new observations can trigger.
    if (this.last && at <= this.last.at) return
    if (now - at > 320) {
      this.reset()
      return
    }
    // Fuse before committing. A single record() consumes both histories.
    const projected =
      track && b.weight >= 0.6 ? this.projected.observe(track, hand === 'right', busy) : undefined
    const s = measure(b, hand, at, track)
    if (projected?.intent) {
      this.trace = {
        samples: projected.samples,
        across: projected.inward,
        rise: projected.rise,
        angle: s?.opening,
      }
      return projected.intent
    }
    if (!s) {
      this.clearDepth()
      return
    }
    const prev = this.last
    const gap = prev ? at - prev.at : 0
    // The camera deliberately drops work under load. Keep the sequence for
    // one skipped capture plus jitter. No interpolated samples count as motion.
    // A settled guard can survive a slightly longer stall at swing onset.
    // Lost identities, stale poses and isolated jumps still cannot start a punch.
    const fromGuard = this.phase === 'guard' && this.quiet >= 140
    const gapLimit = this.cadence ? clamp(this.cadence * 2.35, fromGuard ? 220 : 100, 285) : 285
    const w = s.wrist
    if (!prev || !this.origin || gap > gapLimit || w.distanceTo(prev.wrist) > 0.52) {
      this.clearDepth()
      this.last = s
      this.anchor(s, 'recovery', 'reset')
      return
    }
    this.last = s
    this.cadence = this.cadence ? 0.85 * this.cadence + 0.15 * gap : gap
    const step = w.clone().sub(prev.wrist)
    const length = step.length()
    const rate = 1000 / gap
    const speed = length * rate
    this.velocity.copy(step).multiplyScalar(rate).clampLength(0, 7)
    const small = length < 0.023 + this.noise || speed < 0.27
    this.quiet = small ? this.quiet + gap : 0
    if (this.quiet >= 140 && w.z < 0.4 && !busy) this.guardX = w.x
    if (busy || this.phase === 'strike' || this.phase === 'recovery') {
      this.path.length = 0
      this.path.push(s)
      // Re-arm only on a settled, retracted guard, never at the apex or
      // from the fast reversal following a punch.
      if (!busy && this.quiet >= Math.max(44, this.cadence * 0.9) && w.z < 0.415) {
        this.anchor(s, 'guard', 'quiet')
      } else this.anchor(s, busy ? 'strike' : 'recovery', 'return')
      return
    }

    // Keep the latest interval when a slow preparation outlives the window.
    // Otherwise an unlucky capture boundary can swallow the start of a hook.
    const windowMs = clamp(this.cadence * 2.3, 340, 480)
    if (at - this.origin.at > windowMs && !small) this.anchor(prev, 'loading', 'preparing')
    const o = this.origin
    const elapsed = at - o.at
    const delta = w.clone().sub(o.wrist)
    const reach = delta.length()
    const inward = (hand === 'right' ? 1 : -1) * delta.x
    const { y: rise, z: forward } = delta
    const opening = s.opening !== undefined && o.opening !== undefined ? s.opening - o.opening : 0
    const elbow = s.elbow && o.elbow ? s.elbow.distanceTo(o.elbow) : 0
    // Floor scales with arm-normalised guard noise, foreshortening and
    // observed cadence. A slow, coherent excursion can cross it too.
    const uncertainty =
      (1 - Math.min(s.confidence, o.confidence)) * 0.058 +
      clamp(s.distance - 1, 0, 1) * 0.025 +
      clamp(this.cadence - 40, 0, 80) * 0.00014
    const floor = 0.095 + Math.min(0.045, this.noise * 1.45) + uncertainty
    const arcPath = this.arcEvidence(s, hand === 'right' ? 1 : -1, floor)
    if (projected?.pending) {
      this.reason = 'preparing'
      return
    }
    if (arcPath.hook) {
      const mean = (arcPath.dx * 1000) / arcPath.ms
      return {
        kind: 'hook',
        reason: 'elbowArc',
        aim: s.raw.x * 2 + this.velocity.x * 0.1,
        power: clamp(0.12 + 0.14 * mean + 0.055 * arcPath.peak),
        low: w.y < -0.105,
        ms: Math.round(arcPath.ms),
        confidence: clamp((0.72 + 0.19 * clamp(mean / 1.6)) * s.confidence),
      }
    }
    if (
      this.phase === 'candidate' &&
      this.score > 0.22 &&
      this.time >= this.until &&
      (elapsed > windowMs || (small && reach < 0.018 + this.noise))
    ) {
      // Retain a rejected excursion long enough to inspect between HUD updates.
      this.decision = {
        player: 0,
        hand,
        phase: this.phase,
        trace: this.trace,
        reason: this.reason,
        confidence: this.score,
        accepted: false,
        ms: Math.round(prev.at - o.at),
      }
      this.until = now + 650
    }
    if (reach < 0.018 + this.noise && small && (speed < 0.26 || elapsed > 60)) {
      this.noise += 0.08 * (Math.min(length, 0.032) - this.noise)
      this.anchor(s, 'guard', 'quiet')
      return
    }
    if (elapsed > windowMs || forward < -0.055 || inward < -0.08 || rise < -0.11) {
      this.anchor(s, 'loading', forward < -0.055 ? 'return' : 'preparing')
      return
    }
    this.distance += length
    this.largestStep = Math.max(this.largestStep, length)
    this.peak = Math.max(this.peak, speed)
    this.acceleration = Math.max(this.acceleration, (speed - this.previousSpeed) * rate)
    this.previousSpeed = speed
    this.observations++
    const coherence = reach / Math.max(0.001, this.distance)
    const independent = s.raw.distanceTo(o.raw)
    this.score = clamp((reach / floor) * 0.52) * coherence * s.confidence
    this.phase = 'candidate'
    this.reason = 'short'
    if (this.observations < 2 || elapsed < 38 || reach < floor) return
    // A landmark that jumps once and then holds still is still only one
    // displacement, regardless of how many frames have since arrived.
    if (this.distance - this.largestStep < Math.max(0.009, 1.3 * this.noise)) {
      this.reason = 'unclear'
      return
    }
    if (independent < floor * 0.65 || coherence < 0.69) {
      this.reason = 'turn'
      return
    }
    if (step.dot(delta) < -0.012 * reach || arcPath.depthPoor) {
      this.reason = arcPath.depthPoor ? 'depth' : 'return'
      return
    }
    // A hook can start towards the camera. Measure curvature against the
    // chord before committing to a straight, especially with a bent elbow.
    const sideSpeed = (hand === 'right' ? 1 : -1) * this.velocity.x
    const bend =
      (inward * step.z - forward * (hand === 'right' ? 1 : -1) * step.x) / Math.max(0.001, reach * length)
    const curling = bend < -0.16 && sideSpeed > 0.38
    const side = Math.abs(delta.x)
    const vertical = Math.abs(rise)
    const arc =
      inward > floor * (curling ? 0.78 : 1.13) &&
      inward > vertical * 1.15 &&
      inward > forward * (curling ? 0.58 : 0.83)
    const up = rise > floor * 1.14 && rise > side * 1.17 && rise > forward * 0.86 && forward > 0.039
    // A wrist sliding across a resting elbow (or swapping landmarks at
    // an overlap) is not sufficient evidence when depth is flat. A short
    // hook may still pivot around a raised elbow without travelling forward.
    if (track && arc && forward < 0.02) {
      const [near, far] = hand === 'right' ? [14, 13] : [13, 14]
      const p = track.points
      const overlaps = (a: number, b: number) => Math.hypot(p[a].x - p[b].x, p[a].y - p[b].y) < 0.025
      const swapped = overlaps(near, far + 2) && overlaps(near + 2, far)
      const raised =
        s.elbow &&
        prev.elbow &&
        s.elbow.y > -0.16 &&
        prev.elbow.y > -0.18 &&
        s.elbow.x * (hand === 'right' ? 1 : -1) < 0.12
      // A late turn can reset the short candidate after the initial drive.
      // Check the whole arc before declaring depth flat at low frame rates.
      const droveForward = arcPath.dz > 0.055 && elbow > 0.045
      const pivot = raised && (elbow >= 0.04 || Math.abs(opening) >= 0.08)
      if (swapped || (!arcPath.swingPlane && !droveForward && !pivot)) {
        this.reason = 'unclear'
        return
      }
    }
    if (arc && arcPath.backToGuard) {
      this.reason = 'return'
      return
    }
    if (!arc && !up && (arcPath.swingPlane || projected?.lifting)) {
      this.reason = 'bent'
      return
    }
    const straight =
      forward > floor * (opening > 0.07 ? 0.84 : 1.04) &&
      forward > 1.5 * Math.max(side, vertical) &&
      !curling &&
      // If the wrist is already sweeping inwards, wait for a clear extension.
      (inward < Math.max(0.032, forward * 0.26) || forward > 0.155) &&
      elapsed >= 62 &&
      (o.elbow === undefined || opening > 0.035 || elbow > 0.045 || forward > 0.165)
    const speedMean = (reach * 1000) / elapsed
    if (speedMean < 0.41 || this.peak < 0.5 || (!arc && !up && !straight)) {
      this.reason = 'unclear'
      return
    }
    const kind = arc ? 'hook' : up ? 'uppercut' : hand === b.hand ? 'straight' : 'jab'
    const power = clamp(0.12 + 0.14 * speedMean + 0.055 * this.peak)
    const confidence = clamp(
      (0.42 +
        0.18 * coherence +
        0.18 * clamp(reach / (floor * 1.65)) +
        0.1 * clamp(this.acceleration / 18) +
        0.12 * clamp(elbow / 0.12 + Math.max(0, opening) * 3)) *
        s.confidence,
    )
    return {
      kind,
      confidence,
      power,
      low: (up ? (o.wrist.y + w.y) * 0.5 + 0.09 : w.y) < -0.105,
      aim: s.raw.x * 2 + this.velocity.x * 0.1,
      ms: Math.round(elapsed),
      reason: arc ? 'sweep' : up ? 'rise' : 'opening',
    }
  }
}
