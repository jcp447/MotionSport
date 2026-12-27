import { Matrix4, Quaternion, Vector3 as V } from 'three'
import { stringsToPhone } from '../motion/grip'
import type { MotionPose } from '../motion/types'
import { clamp, sideSign, type Side } from './sportTools'
import { fighter, stance, world, solveGlove, sides, hands, ease } from './boxingRig'
import type { BodyPose } from '../motion/body'

export const length = 1.23,
  radius = 0.052,
  edge = 4.12
const forward = new V(0, 0, 1)
// Local blade +Z = phone top (+Y). +X stripe faces the screen on a right grip.
// Undo the racket adaptor, preserving the calibrated athlete basis and roll.
const mounts = [1, -1].map((s) =>
  stringsToPhone(s === 1 ? 'right' : 'left')
    .invert()
    .multiply(
      new Quaternion().setFromRotationMatrix(
        new Matrix4().makeBasis(new V(0, 0, s), new V(s, 0, 0), new V(0, 1, 0)),
      ),
    ),
)
export function swordRotation(p: MotionPose) {
  return new Quaternion()
    .copy(p.q)
    .multiply(mounts[Number(p.hand === 'left')])
    .normalize()
}

export const angle = (a: number, t: number) =>
  new Quaternion().setFromAxisAngle(new V(-Math.sin(a), Math.cos(a), 0), t)
const home = () => angle(2.04, 0.8)
export function duelist() {
  return Object.assign(fighter(), {
    q: home(),
    goal: home(),
    hand: 0,
    lease: 0,
    safe: 0,
    effort: 0,
    guarding: false,
    guardTime: 0,
    coverOffset: new V(),
    guardAngle: 0,
    aiDelay: 0.94,
    read: 0,
    lastLine: 0,
    comboLeft: 0,
    cut: null as null | { line: number; age: number; duration: number; fake: boolean },
    base: new V(),
    tip: new V(),
    oldBase: new V(),
    oldTip: new V(),
    velocity: new V(),
    active: false,
    spent: false,
    quiet: 0,
    line: new V(),
    cool: 0,
    lock: 0,
    speed: 0,
    recoil: 0,
    pull: 0,
    rest: 0,
    cost: 0,
    fatigue: 1,
    lane: 0,
    danger: 0,
    pressure: 0,
    wobble: 0,
    exposed: 0,
    charge: 0,
  })
}
export type Duelist = ReturnType<typeof duelist>
export function trackBlade(f: Duelist, p: MotionPose | null) {
  const old = f.phone
  if (p && old && p.epoch === old.epoch && p.time <= old.time) return
  if (
    !p ||
    !old ||
    old.epoch !== p.epoch ||
    p.hand !== old.hand ||
    p.time - old.time > 145 ||
    f.phoneAge > 0.16
  ) {
    f.safe = 0.19
    f.drive.setScalar(0)
    f.effort = 0
    f.spent = true
    f.active = false
    f.charge = 0
    f.line.setScalar(0)
    if (!p) f.lease = 0
  }
  f.phone = p
  f.phoneAge = 0
  if (!p) return
  f.hand = Number(p.hand === 'left')
  f.cut = null
  f.guardTime = 0
  const q = swordRotation(p)
  if (old && f.safe <= 0) {
    const dt = clamp((p.time - old.time) * 0.001, 0.005, 0.12)
    const spin = f.goal.angleTo(q) / dt
    const a = new V().copy(p.acceleration).clampLength(0, 22)
    f.drive
      .multiplyScalar(Math.exp(-dt * 12))
      .addScaledVector(a, dt)
      .clampLength(0, 0.82)
    f.effort = Math.max(
      f.effort,
      spin * 0.74 + Math.min(spin * 1.6, new V().copy(p.omega).length()) * 0.26 + a.length() * 0.065,
    )
  }
  f.goal.copy(q)
}
export function armCut(f: Duelist, line: number, power: number, fake = false) {
  if (f.phone || f.cut || f.stagger > 0 || f.cool > 0 || f.lease > 0) return
  f.guardTime = 0
  f.cut = { line, age: 0, duration: 0.355 - 0.213 * clamp(power), fake }
}
// Touch fallback and CPU steer the same limited-speed joint, without injecting hits.
function steer(f: Duelist, dt: number) {
  const cut = f.cut
  f.guarding = (f.lease > 0 || f.guardTime > 0) && f.stagger <= 0
  let attacking = false
  if (f.phone) {
    attacking = f.phoneAge < 0.11 && f.safe <= 0 && f.effort > 1.45
    f.phoneAge += dt
  } else if (cut) {
    cut.age += dt
    const t = (cut.age - 0.185) / cut.duration
    attacking = t >= 0 && t < 1 && !cut.fake
    f.goal.copy(angle(cut.line, -1.13 + (cut.fake ? 0.47 : 2.26) * ease(t)))
    if (t > 1.22) f.cut = null
  } else f.goal.copy(f.guarding ? angle(f.guardAngle, 1.51) : home())
  for (const k of ['safe', 'guardTime', 'lease', 'cool', 'stagger', 'lock'] as const)
    f[k] = Math.max(0, f[k] - dt)
  // Spread packet steps across simulation substeps. A fresh calibration
  // can reposition the blade but cannot initiate an attack.
  const rate = f.phone ? (f.safe > 0 ? 21 : clamp(f.effort * 1.52, 4.5, 21)) : 17
  if (f.exposed > 0) {
    // Roll the blade away from the contact, instead of allowing the
    // remainder of a parried swing to cut through the guard.
    f.q.rotateTowards(home(), dt * 6.4)
  } else if (f.lock <= 0) f.q.rotateTowards(f.goal, dt * rate)
  f.effort *= Math.exp(-dt * 10)
  f.twist *= Math.exp(-dt * 7)
  f.kick *= Math.exp(-dt * 9)
  f.nod *= Math.exp(-dt * 9)
  return attacking && !f.guarding && f.stagger <= 0 && f.lock <= 0
}

export function updateBlade(f: Duelist, i: Side, b: BodyPose | undefined, dt: number) {
  const attacking = steer(f, dt)
  f.x -= f.lane
  stance(f, i, b, dt)
  f.x += f.lane
  for (const zone of f.zones) zone.x += f.lane
  const d = forward.clone().applyQuaternion(f.q)
  const s = f.hand ? 1 : -1
  for (const j of sides) {
    const h = f.hands[j],
      key = hands[j]
    const shoulder = h.shoulder
      .set(j ? 0.196 : -0.196, 1.3, 0)
      .applyQuaternion(f.rotation)
      .add(f.pivot)
    const p = new V(j ? 0.35 : -0.35, 1.04, 0.19).applyQuaternion(f.rotation).add(f.pivot)
    if (j === f.hand) {
      const guard = f.guarding ? -0.46 : 0.275
      p.set(
        (f.guarding ? 0 : s * 0.092) + d.x * guard,
        1.25 + d.y * guard - f.duck,
        0.435 + 0.113 * Math.max(d.z, 0),
      )
      if (f.guarding) p.add(f.coverOffset)
      if (f.phone) p.addScaledVector(f.drive, 0.104 * clamp(1 - 5 * f.phoneAge))
    }
    if (b)
      p.lerp(
        b[key].clone().add(shoulder),
        b.weight * b.confidence[key] * (j === f.hand ? (f.guarding ? 0.42 : 0.74) : 0.95),
      )
    if (j === f.hand) {
      // Route a backswing outside the shoulder rather than flipping the tip.
      p.z = Math.max(p.z, 0.31 + f.lean * 0.42)
      const back = ease((-d.z - 0.04) / 0.5)
      p.x += (s * 0.645 - p.x) * back
      p.y = Math.max(p.y, 0.075 - length * d.y)
    }
    p.sub(shoulder).clampLength(0.15, 0.8).add(shoulder)
    h.raw.lerp(p, dt === 0 ? 1 : 1 - Math.exp(-dt * (j === f.hand ? 57 : 29)))
    h.world.copy(world(f, i, h.raw))
    solveGlove(f, i, j)
  }
  f.oldBase.copy(f.base)
  f.oldTip.copy(f.tip)
  const hand = f.hands[f.hand].world,
    sign = sideSign(i)
  d.x *= -sign
  d.z *= -sign
  f.base.copy(hand).addScaledVector(d, 0.135)
  f.tip.copy(hand).addScaledVector(d, length)
  f.velocity.subVectors(f.tip, f.oldTip).multiplyScalar(dt ? 1 / dt : 0)
  const transverse = f.velocity.clone().setZ(0)
  f.speed = transverse.length()
  const reversal = f.line.dot(transverse) < -1.6
  if (!attacking || f.speed < 1.32) f.quiet += dt
  else f.quiet = 0
  if (f.quiet > 0.055 || reversal) {
    f.charge = 0
    f.active = false
    f.line.setScalar(0)
    if (f.cool <= 0) f.spent = false
  }
  if (!attacking || f.spent || f.cool > 0 || f.speed < 1.32 || -sign * d.z < 0.035) return false
  if (!f.line.lengthSq()) f.line.copy(transverse).normalize()
  f.charge += dt * f.speed
  if (!f.active && f.charge > 0.16) {
    f.active = true
    f.attacks++
    f.fatigue = 0.31 + 0.69 * clamp(f.stamina / 45)
    f.cost = 0
    f.lastLine = Math.atan2(f.line.y, f.line.x)
  }
  if (f.active) {
    // Charge once at commitment, then only for additional peak effort.
    const cost = 14 + 10 * clamp((f.speed - 2) / 18)
    f.stamina = Math.max(0, f.stamina - Math.max(0, cost - f.cost))
    f.cost = Math.max(cost, f.cost)
    f.rest = 0.35
  }
  return f.active
}

// Continuous capsule contact via conservative advancement. Segment distance is
// Lipschitz bounded by the largest relative endpoint travel over the substep.
export type Sweep = { a: V; b: V; c: V; d: V }
export const blade = (f: Duelist): Sweep => ({ a: f.oldBase, b: f.oldTip, c: f.base, d: f.tip })
export function contact(u: Sweep, v: Sweep, r: number) {
  const ua = u.c.clone().sub(u.a),
    ub = u.d.clone().sub(u.b)
  const va = v.c.clone().sub(v.a),
    vb = v.d.clone().sub(v.b)
  const bound = Math.max(ua.distanceTo(va), ua.distanceTo(vb), ub.distanceTo(va), ub.distanceTo(vb))
  const p = new V(),
    q = new V(),
    x = new V(),
    y = new V(),
    w = new V()
  let t = 0
  for (let k = 0; k < 24 && t <= 1; k++) {
    p.lerpVectors(u.a, u.c, t)
    q.lerpVectors(v.a, v.c, t)
    x.lerpVectors(u.b, u.d, t).sub(p)
    y.lerpVectors(v.b, v.d, t).sub(q)
    w.subVectors(p, q)
    const a = x.lengthSq(),
      b = x.dot(y),
      c = y.lengthSq(),
      d = x.dot(w),
      e = y.dot(w),
      det = a * c - b * b
    let l = det > 1e-10 ? clamp((b * e - c * d) / det) : 0
    const m = c > 1e-10 ? clamp((b * l + e) / c) : 0
    l = a > 1e-10 ? clamp((b * m - d) / a) : 0
    p.addScaledVector(x, l)
    q.addScaledVector(y, m)
    const gap = p.distanceTo(q) - r
    if (gap < 0.0005)
      return {
        t,
        l,
        m,
        point: p.lerp(q, radius / r),
        separation: gap,
        relativeSpeed: ua.lerp(ub, l).sub(va.lerp(vb, m)).length(),
      }
    if (bound < 1e-9) break
    t += gap / bound
  }
}

// Resolve the visible wrist independently of the unimpeded input sweep.
// Cast along the full rigid blade to find the first safe depth, then ease
// back out. Neither a correction nor its release can initiate a new attack.
export function constrainWrist(f: Duelist, i: Side, b: Duelist, dt: number) {
  const h = f.hands[f.hand],
    p = h.world
  const ray = { a: p, b: p, c: f.tip, d: f.tip }
  const [head, chest, hip] = b.zones
  const face = contact(ray, { a: head, b: head, c: head, d: head }, 0.32)
  const trunk = contact(ray, { a: chest, b: hip, c: chest, d: hip }, 0.3)
  const safe = Math.min(face?.t ?? 1, trunk?.t ?? 1)
  f.pull = Math.max((1 - safe) * length, f.recoil, f.pull - dt * 3.4)
  f.recoil = Math.max(0, f.recoil - dt * 1.1)
  if (!f.pull) return
  const retreat = p.clone().sub(f.tip).setLength(f.pull)
  p.add(retreat)
  solveGlove(f, i, f.hand)
}

export function intercept(a: Duelist, b: Duelist) {
  const sweep = blade(a),
    guard = blade(b)
  // Limit assistance to the swept neighbourhood of the defending blade.
  const strike = contact(sweep, guard, 0.255)
  if (!strike) return
  const axis = guard.b
    .clone()
    .lerp(guard.d, strike.t)
    .sub(guard.a.clone().lerp(guard.c, strike.t))
    .normalize()
  const path = sweep.c.clone().sub(sweep.a).lerp(sweep.d.clone().sub(sweep.b), strike.l)
  path.z = 0
  if (path.lengthSq() < 1e-8) path.copy(a.line)
  else path.normalize()
  // World-space cross product along the combat axis discounts a guard
  // pointed lengthwise at the attacker, even if its XY projection looks good.
  const across = Math.abs(axis.x * path.y - axis.y * path.x)
  if (across < 0.44) return
  return { ...strike, kind: across >= 0.71 ? 'guard' : 'partial' }
}
