import { Euler, Quaternion, Vector3 } from 'three'
import { solveArmReach } from '../motion/arm'
import type { BodyPose } from '../motion/body'
import type { MotionPose } from '../motion/types'
import { clamp, sideSign, type Side } from './sportTools'

export const gloveRadius = 0.145
export const punches = {
  jab: { duration: 0.17, cost: 7, damage: 6.4 },
  straight: { duration: 0.218, cost: 11, damage: 9 },
  hook: { duration: 0.256, cost: 14, damage: 11.4 },
  uppercut: { duration: 0.295, cost: 16, damage: 12.5 },
}
export type Punch = keyof typeof punches
export const hands = ['right', 'left'] as const
export const sides = [0, 1] as const
export const ease = (v: number) => clamp(v) ** 2 * (3 - 2 * clamp(v))
const direction = (hand: number) => (hand ? 1 : -1)
export const guardPoint = (i: number) => new Vector3(0.29 * direction(i), 1.31, 0.255)
export type Stroke = {
  kind: Punch
  source: 'button' | 'phone' | 'camera'
  power: number
  low: boolean
  aim: number
  age: number
  duration: number
  origin: Vector3
  speed: Vector3
  spent: boolean
}
function mitt(i: number) {
  return {
    point: guardPoint(i),
    raw: guardPoint(i),
    previous: new Vector3(),
    world: new Vector3(),
    camera: new Vector3(),
    seen: false,
    extension: 0,
    sample: -1,
    depth: 0,
    rest: 0,
    returning: false,
    ready: false,
    velocity: new Vector3(),
    rotation: new Quaternion(),
    stroke: null as Stroke | null,
    cooldown: 0,
    guarding: false,
    elbow: new Vector3(),
    shoulder: new Vector3(),
    wrist: new Vector3(),
  }
}
export function fighter() {
  return {
    hands: [mitt(0), mitt(1)],
    phone: null as MotionPose | null,
    phoneAge: 0,
    drive: new Vector3(),
    phoneReady: true,
    retract: 0,
    x: 0,
    z: 0.56,
    duck: 0,
    stride: 0,
    offset: 0,
    defense: '',
    cover: 0,
    turn: 0,
    tilt: 0,
    lean: 0,
    kick: 0,
    twist: 0,
    nod: 0,
    stagger: 0,
    stepWait: 0,
    falls: 0,
    points: 0,
    hits: 0,
    chain: 0,
    combo: 0,
    hp: 100,
    stamina: 100,
    fall: 0,
    zones: [new Vector3(), new Vector3(), new Vector3()],
    oldZones: [new Vector3(), new Vector3(), new Vector3()],
    pivot: new Vector3(),
    rotation: new Quaternion(),
    recovery: 0,
    high: 0,
    attacks: 0,
  }
}
export type Fighter = ReturnType<typeof fighter>
export function world(f: Fighter, side: Side, local: Vector3) {
  const sign = sideSign(side)
  return new Vector3(f.x - sign * local.x, local.y, sign * (f.z - local.z))
}
export function local(f: Fighter, side: Side, p: Vector3) {
  const sign = sideSign(side)
  return new Vector3(sign * (f.x - p.x), p.y, f.z - sign * p.z)
}

// Earliest entry of two moving spheres, in the target's moving frame.
export function sweep(from: Vector3, to: Vector3, other: Vector3, next: Vector3, r: number) {
  const d = from.clone().sub(other),
    v = to.clone().sub(next).sub(d)
  const c = d.lengthSq() - r * r,
    b = d.dot(v),
    a = v.lengthSq()
  if (b >= 0 || a < 1e-12) return Infinity
  if (c <= 0) return 0
  const disc = b * b - a * c
  if (disc < 0) return Infinity
  const t = c / (-b + Math.sqrt(disc))
  return t <= 1 ? t : Infinity
}

export function travel(a: Stroke) {
  return ease(a.age < a.duration ? a.age / a.duration : 1 - (a.age - a.duration) / 0.165)
}

export function stance(f: Fighter, side: Side, b: BodyPose | undefined, dt: number) {
  const weight = b?.weight ?? 0
  const blend = 1 - Math.exp(-dt * 21)
  const [right, left] = f.hands.map((h) =>
    h.stroke ? (h.stroke.source === 'button' ? travel(h.stroke) : clamp((h.raw.z - 0.25) * 1.8)) : 0,
  )
  const pitch = b?.lean ?? 0
  const roll = b?.tilt ?? 0
  const lean =
    (pitch < 0 ? -Math.min(0.4, Math.max(0, -pitch - 0.023) * 2.65) : Math.min(0.32, pitch)) * weight
  const tilt = Math.sign(roll) * Math.min(0.49, Math.max(0, Math.abs(roll) - 0.023) * 2.7) * weight
  const slip = f.cover > 0 && f.defense === 'dodge' ? f.offset : 0
  const sign = sideSign(side)
  f.x +=
    (-sign *
      clamp(
        Math.sign(b?.shift ?? 0) * Math.max(0, Math.abs(b?.shift ?? 0) - 0.014) * weight -
          tilt * 0.52 +
          slip * 0.58,
        -0.52,
        0.52,
      ) -
      f.x) *
    blend
  f.z +=
    (0.56 + f.stride + f.kick - Math.max(right, left) * 0.048 - lean * (lean < 0 ? 0.46 : 0.19) - f.z) * blend
  f.duck += (clamp((b?.crouch ?? 0) * 1.46, 0, 0.42) * weight - f.duck) * blend
  f.lean += (lean * 0.62 + 0.035 + Math.max(right, left) * 0.04 - f.kick * 0.68 - f.lean) * blend
  f.tilt += (tilt * 0.84 - slip * 0.58 + f.twist * 0.24 - f.tilt) * blend
  f.turn +=
    (clamp(((b?.turn ?? 0) * 0.75 + (b?.hipTurn ?? 0) * 0.25) * weight, -1.15, 1.15) +
      0.25 * (right - left) +
      f.twist -
      f.turn) *
    blend
  f.rotation.setFromEuler(new Euler(f.lean, f.turn, f.tilt, 'YXZ'))
  f.pivot
    .set(0, -0.78, 0)
    .applyQuaternion(f.rotation)
    .add(new Vector3(0, 0.78 - f.duck, 0))
  for (const [j, y] of [1.65, 1.18, 0.935].entries()) {
    f.oldZones[j].copy(f.zones[j])
    f.zones[j].copy(world(f, side, new Vector3(0, y, 0).applyQuaternion(f.rotation).add(f.pivot)))
  }
}

export function position(f: Fighter, side: Side, i: number, b: BodyPose | undefined, dt: number) {
  const h = f.hands[i],
    key = hands[i],
    s = direction(i),
    a = h.stroke
  h.previous.copy(h.world)
  const confidence = b ? b.confidence[key] * b.weight : 0
  const phone = f.phone?.hand === key && f.phoneAge < 0.22 ? f.phone : null
  const shoulder = h.shoulder
    .set(s * 0.196, 1.3, 0)
    .applyQuaternion(f.rotation)
    .add(f.pivot)
  const p = guardPoint(i).applyQuaternion(f.rotation).add(f.pivot)
  const q = phone ? new Quaternion().copy(phone.q).normalize() : new Quaternion()
  const forward = new Vector3(0, 0, 1).applyQuaternion(q)
  if (phone) {
    p.x += forward.x * 0.265 + clamp(f.drive.x, -0.4, 0.4) * 0.21
    p.y += forward.y * 0.355 + clamp(f.drive.y, -0.35, 0.35) * 0.24
    p.z += Math.max(0, f.drive.z) * 0.2
  }
  if (b && confidence > 0) {
    // BodyFusion reports each wrist relative to its own shoulder in athlete axes.
    const tracked = b[key].clone().add(shoulder)
    tracked.z += 0.082 + h.depth
    if (phone) tracked.addScaledVector(forward, 0.044)
    p.lerp(tracked, confidence)
  }
  const cover = f.cover > 0 && (f.defense === 'block' || f.defense === 'lowguard')
  if (cover && !a) p.set(s * 0.128, (f.defense === 'block' ? 1.6 : 1.07) - f.duck, 0.354)
  if (a) {
    const t = travel(a)
    if (a.source === 'button') {
      const arc = Math.sin(t * Math.PI)
      p.lerp(new Vector3(a.aim * 0.48 + s * 0.052, (a.low ? 1.048 : 1.615) - f.duck, 0.855), t)
      if (a.kind === 'hook') p.x += s * 0.24 * arc
      if (a.kind === 'uppercut') p.y -= 0.32 * arc
    } else if (phone && (a.source === 'phone' || f.drive.z > 0.14)) {
      // Inertial displacement is bounded. Keep steering the fist during extension.
      const thrust = Math.hypot(Math.max(0, f.drive.z), Math.max(0, f.drive.y) * 0.86, f.drive.x * 0.8)
      const reach = ease((thrust - 0.095) / 0.27) * clamp((a.duration + 0.12 - a.age) / 0.12)
      const arc = Math.sin(Math.PI * reach)
      const target = new Vector3(
        s * 0.055 + 0.46 * forward.x + 0.14 * f.drive.x,
        1.6 - f.duck + 0.57 * forward.y + 0.16 * f.drive.y,
        0.83,
      )
      if (a.kind === 'hook') target.x += s * 0.26 * arc
      if (a.kind === 'uppercut') target.y -= 0.35 * arc
      // Even a high-confidence wrist can be foreshortened. Fuse depth
      // separately, preserving lateral aim and the actual guard height.
      const trackedZ = p.z
      p.lerp(target, reach * (1 - confidence))
      if (a.kind === 'straight' && f.drive.z > 0) {
        const missing = clamp((0.69 - trackedZ) / 0.28)
        p.z += Math.max(0, target.z - p.z) * reach * confidence * missing
        p.x += (target.x - p.x) * reach * confidence * missing * 0.54
      }
    }
    // A small extension along the measured forearm, never a snap to the opponent.
    if (confidence > 0.45 && a.source !== 'button' && p.z > 0.38)
      p.addScaledVector(p.clone().sub(shoulder).normalize(), 0.117 * confidence)
  }
  p.z = Math.max(0.107, p.z)
  const face = new Vector3(0, 1.65, 0).applyQuaternion(f.rotation).add(f.pivot)
  if (p.distanceTo(face) < 0.353) p.sub(face).normalize().multiplyScalar(0.353).add(face)
  const reach = p.clone().sub(shoulder).clampLength(0.16, 0.826)
  p.copy(shoulder).add(reach)
  h.raw.lerp(p, dt === 0 ? 1 : 1 - Math.exp(-dt * (a ? (a.source === 'button' ? 95 : 52) : cover ? 40 : 32)))
  h.guarding = !a && (cover || ((confidence > 0.42 || !!phone) && h.raw.z > 0.16 && h.raw.z < 0.59))
  h.world.copy(world(f, side, h.raw))
  h.rotation.slerp(q, 1 - Math.exp(-dt * 48))
}

export function solveGlove(f: Fighter, side: Side, i: number) {
  const h = f.hands[i]
  h.point.copy(local(f, side, h.world))
  const axis = h.point.clone().sub(h.shoulder)
  const { wrist, elbow } = solveArmReach(
    h.shoulder,
    axis.clone().setLength(Math.max(0.15, axis.length() - 0.115)),
    direction(i),
    [0.37, 0.352],
  )
  h.wrist.copy(wrist)
  h.elbow.copy(elbow)
}
