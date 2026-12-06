import { Quaternion, Vector3 } from 'three'
import { TENNIS_RACKET } from '../motion/arm'
import type { ArmPose, Vec3 } from '../motion/types'

export const gravity = 9.81
// The contact sphere matches the enlarged, high-visibility ball in the existing renderer.
export const ballRadius = .145
const physicalRadius = .0335
const drag = .011
const magnus = .00105
const clamp = (x: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, x))
export const vec = (p: Vec3) => new Vector3(p.x, p.y, p.z)
export const xyz = (v: Vec3): Vec3 => ({ x: v.x, y: v.y, z: v.z })

export function makeBall() {
  return { position: new Vector3(), velocity: new Vector3(), spin: new Vector3(), rotation: new Quaternion() }
}
export type TennisBall = ReturnType<typeof makeBall>

const acceleration = new Vector3(), rotationStep = new Quaternion(), axis = new Vector3()
/** Spin in world rad/s. Lift is perpendicular to velocity, drag always opposes travel. */
export function fly(ball: TennisBall, dt: number, rotate = true) {
  const { position, velocity, spin } = ball
  acceleration.crossVectors(spin, velocity).multiplyScalar(magnus)
    .addScaledVector(velocity, -drag * velocity.length())
  acceleration.y -= gravity
  position.addScaledVector(velocity, dt).addScaledVector(acceleration, dt * dt * .5)
  velocity.addScaledVector(acceleration, dt)
  const speed = spin.length()
  if (rotate && speed > .001) {
    rotationStep.setFromAxisAngle(axis.copy(spin).multiplyScalar(1 / speed), speed * dt)
    ball.rotation.premultiply(rotationStep).normalize()
  }
  spin.multiplyScalar(Math.exp(-.16 * dt))
}

/** Friction reacts to the velocity of the contacting surface, including its rotation. */
export function bounce(ball: TennisBall) {
  const v = ball.velocity, w = ball.spin
  const impulse = Math.max(0, -v.y) * 1.76
  const slipX = v.x + physicalRadius * w.z, slipZ = v.z - physicalRadius * w.x
  const friction = Math.min(.38, .32 * impulse / Math.max(.001, Math.hypot(slipX, slipZ)))
  const dx = -friction * slipX, dz = -friction * slipZ
  v.x += dx
  v.z += dz
  v.y += impulse
  w.x -= 1.5 * dz / physicalRadius
  w.z += 1.5 * dx / physicalRadius
  w.y *= .86
  ball.position.y = ballRadius
}

/** Arcade depth assistance solves launch velocity under the same drag and lift used in flight. */
export function aimFlight(ball: TennisBall, target: Vector3, duration: number) {
  ball.velocity.subVectors(target, ball.position).multiplyScalar(1 / duration)
  ball.velocity.y += gravity * duration * .5
  const probe = makeBall()
  for (let iteration = 0; iteration < 3; iteration++) {
    probe.position.copy(ball.position)
    probe.velocity.copy(ball.velocity)
    probe.spin.copy(ball.spin)
    for (let i = 0; i < 32; i++) fly(probe, duration / 32, false)
    ball.velocity.addScaledVector(axis.subVectors(target, probe.position), 1.12 / duration)
  }
}

export interface RacketFrame { center: Vector3; rotation: Quaternion }
export interface StringContact {
  fraction: number
  point: Vector3
  normal: Vector3
  velocity: Vector3
}

export function worldRacket(arm: ArmPose, avatar: Vec3, yaw: number): RacketFrame {
  const root = new Quaternion().setFromAxisAngle(new Vector3(0, 1, 0), yaw)
  return {
    center: vec(arm.center).applyQuaternion(root).add(avatar),
    rotation: root.multiply(new Quaternion().copy(arm.rotation)),
  }
}

const local = new Vector3(), closest = new Vector3(), at = new Vector3(), center = new Vector3()
const q = new Quaternion(), inverse = new Quaternion(), relative = new Vector3(), travel = new Vector3()
/** Closest point on a filled ellipse in its own plane, including edge-on approaches. */
function stringPoint(p: Vector3) {
  const a = TENNIS_RACKET.radiusX, b = TENNIS_RACKET.radiusY
  const a2 = a*a, b2 = b*b
  if (p.x*p.x / a2 + p.y*p.y / b2 <= 1) return closest.set(p.x, p.y, 0)
  let lo = 0, hi = a * Math.hypot(p.x, p.y)
  for (let i = 0; i < 15; i++) {
    const m = (lo + hi) / 2
    if ((a*p.x/(m+a2))**2 + (b*p.y/(m+b2))**2 > 1) lo = m
    else hi = m
  }
  return closest.set(a2*p.x/(hi+a2), b2*p.y/(hi+b2), 0)
}

/** Conservative advancement against a translating and rotating string bed in one physics step. */
export function sweepStrings(from: Vector3, to: Vector3, a: RacketFrame, b: RacketFrame, dt: number): (StringContact & { string: Vector3 }) | null {
  relative.subVectors(from, a.center)
  travel.subVectors(to, b.center).sub(relative)
  const t = clamp(-relative.dot(travel) / (travel.lengthSq() || 1), 0, 1)
  if (at.copy(relative).addScaledVector(travel, t).length() > TENNIS_RACKET.radiusX + ballRadius + .002) return null
  const bound = travel.length() + a.rotation.angleTo(b.rotation) * TENNIS_RACKET.radiusX
  let fraction = 0
  for (let i = 0; i < 32 && fraction <= 1; i++) {
    at.lerpVectors(from, to, fraction)
    center.lerpVectors(a.center, b.center, fraction)
    q.slerpQuaternions(a.rotation, b.rotation, fraction)
    local.subVectors(at, center).applyQuaternion(inverse.copy(q).invert())
    const point = stringPoint(local)
    const gap = local.distanceTo(point) - ballRadius
    if (gap <= .0004) {
      // Velocity at the contacted string, including rotation about the grip.
      const v0 = point.clone().applyQuaternion(a.rotation).add(a.center)
      const velocity = point.clone().applyQuaternion(b.rotation).add(b.center).sub(v0).divideScalar(dt)
      return { fraction, string: point.clone(), point: point.clone().applyQuaternion(q).add(center),
        normal: new Vector3(0, 0, 1).applyQuaternion(q), velocity }
    }
    if (bound < .00001) break
    fraction += gap / bound
  }
  return null
}

export type StrokeKind = 'serve' | 'forehand' | 'backhand' | 'volley' | 'lob' | 'topspin' | 'slice'
export interface PhysicalShot { kind: StrokeKind; aim: number; power: number; brush: number; sideSpin: number; openness: number; backhand: boolean }
/** The strings set the angle; translation and brushing set pace, loft and signed spin. */
export function readStroke(contact: StringContact, ball: TennisBall, avatar: Vec3, hand: ArmPose['hand'], forward: number, serving: boolean, volley: boolean): PhysicalShot {
  const face = contact.normal.clone()
  if (face.z * forward < 0) face.negate()
  const speed = contact.velocity.length()
  const normalSpeed = Math.abs(contact.velocity.dot(face))
  const tangent = contact.velocity.clone().addScaledVector(face, -contact.velocity.dot(face))
  const backhand = (contact.point.x - avatar.x) * forward * (hand === 'right' ? -1 : 1) < -.04
  const timing = clamp(((contact.point.z - avatar.z) * forward - .45) / .70, -1, 1)
  const pull = timing * (backhand ? -1 : 1) * (hand === 'right' ? 1 : -1) * forward
  const aim = clamp(face.x * .92 + contact.velocity.x / (speed + 2.4) * .34 + pull * .24, -1.35, 1.35)
  const power = clamp(.13 + normalSpeed * .09 + speed * .053 + Math.abs(ball.velocity.dot(face)) * .012, .12, 1.18)
  const brush = clamp(tangent.y * .28, -1, 1)
  const sideSpin = clamp(-tangent.x * forward * .22, -1, 1)
  const lob = !serving && face.y > .31 && contact.velocity.y > .35
  const kind = serving ? 'serve' : lob ? 'lob' : volley ? 'volley' : brush > .39 ? 'topspin'
    : brush < -.39 ? 'slice' : backhand ? 'backhand' : 'forehand'
  return { kind, aim, power, brush, sideSpin, openness: face.y, backhand }
}
