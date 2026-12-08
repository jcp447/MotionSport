import { Quaternion, Vector3 } from 'three'
import { TENNIS_RACKET } from '../motion/arm'
import type { ArmPose, MotionPose, Vec3 } from '../motion/types'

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
  string?: Vector3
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

/** Closest measured string to a ball centre, in court coordinates. */
export function closestOnStrings(ball: Vector3, racket: RacketFrame) {
  local.subVectors(ball, racket.center).applyQuaternion(inverse.copy(racket.rotation).invert())
  return stringPoint(local).clone().applyQuaternion(racket.rotation).add(racket.center)
}

/** Conservative advancement against a translating and rotating string bed in one physics step. */
export function sweepStrings(from: Vector3, to: Vector3, a: RacketFrame, b: RacketFrame, dt: number, margin = 0): (StringContact & { string: Vector3 }) | null {
  const radius = ballRadius + Math.max(0, margin)
  relative.subVectors(from, a.center)
  travel.subVectors(to, b.center).sub(relative)
  const t = clamp(-relative.dot(travel) / (travel.lengthSq() || 1), 0, 1)
  if (at.copy(relative).addScaledVector(travel, t).length() > TENNIS_RACKET.radiusX + radius + .002) return null
  const bound = travel.length() + a.rotation.angleTo(b.rotation) * TENNIS_RACKET.radiusX
  let fraction = 0
  for (let i = 0; i < 32 && fraction <= 1; i++) {
    at.lerpVectors(from, to, fraction)
    center.lerpVectors(a.center, b.center, fraction)
    q.slerpQuaternions(a.rotation, b.rotation, fraction)
    local.subVectors(at, center).applyQuaternion(inverse.copy(q).invert())
    const point = stringPoint(local)
    const gap = local.distanceTo(point) - radius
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

export type StrokeKind = 'serve' | 'forehand' | 'backhand' | 'volley' | 'lob' | 'topspin' | 'slice' | 'smash' | 'drop'
export interface PhysicalShot {
  kind: StrokeKind
  aim: number
  power: number
  brush: number
  sideSpin: number
  openness: number
  backhand: boolean
  lobStyle: 'attacking' | 'defensive' | null
  mishit?: number
}
type StrokeMotion = Pick<MotionPose, 'omega' | 'acceleration'>

/** All vectors used for aiming are in court space. The face is two-sided. */
export function readStroke(contact: StringContact, ball: TennisBall, avatar: Vec3, hand: ArmPose['hand'], forward: number,
  serving: boolean, volley: boolean, motion?: StrokeMotion, ballAtImpact: Vec3 = contact.point): PhysicalShot {
  const face = contact.normal.clone().normalize()
  if (face.z * forward < 0) face.negate()
  const v = contact.velocity
  const speed = v.length()
  const through = v.z * forward
  const normalSpeed = Math.abs(v.dot(face))
  const tangent = v.clone().addScaledVector(face, -v.dot(face))
  const backhand = (contact.point.x - avatar.x) * forward * (hand === 'right' ? -1 : 1) < -.04
  const timing = clamp(((ballAtImpact.z - avatar.z) * forward - .45) / .70, -1, 1)
  const pull = timing * (backhand ? -1 : 1) * (hand === 'right' ? 1 : -1) * forward
  const aim = clamp(face.x * .92 + v.x / (speed + 2.4) * .34 + pull * .24, -1.35, 1.35)
  // The IMU refines a measured stroke. A wrist twist without string travel does not generate power.
  let effort = 0
  if (motion && speed > .2) {
    const a = motion.acceleration, w = motion.omega
    const alongStroke = (forward * (a.x*v.x + a.z*v.z) + a.y*v.y) / speed
    effort = clamp(speed / 3, 0, 1) * (.045 * clamp(alongStroke / 12, 0, 1) + .05 * clamp(Math.hypot(w.x,w.y,w.z) / 8, 0, 1))
  }
  const power = clamp(.13 + normalSpeed * .09 + speed * .053 + Math.abs(ball.velocity.dot(face)) * .012 + effort, .12, 1.18)
  const brush = clamp(tangent.y * .28, -1, 1)
  const sideSpin = clamp(-tangent.x * forward * .22, -1, 1)
  const lob = !serving && face.y > .31 && v.y > .35
  let kind: StrokeKind
  if (serving) kind = 'serve'
  else if (contact.point.y - avatar.y > 1.76 && v.y < -1.05 && through > .75 && speed > 3.3 && face.y < .24) kind = 'smash'
  else if (lob) kind = 'lob'
  else if (face.y > .22 && v.y < .13 && speed > .28 && speed < 2.35 && normalSpeed < 1.6) kind = 'drop'
  else if (volley) kind = 'volley'
  else if (brush > .39) kind = 'topspin'
  else if (brush < -.39) kind = 'slice'
  else kind = backhand ? 'backhand' : 'forehand'
  const lobStyle = lob ? (through > 2.0 && through > .90 * v.y ? 'attacking' : 'defensive') : null
  const rim = contact.string ? Math.hypot(contact.string.x/TENNIS_RACKET.radiusX,contact.string.y/TENNIS_RACKET.radiusY) : 0
  const mishit = clamp((rim-.88)/.20,0,1)*clamp((.38-normalSpeed/(speed+.001))/.38,0,1)
    *clamp((-.12-face.y)/.32,0,1)
  return { kind, aim, power, brush, sideSpin, openness: face.y, backhand, lobStyle, mishit }
}

/** Ordinary deviations near a sideline are forgiving; very open lateral faces can still send the ball wide. */
function softenSideline(x: number, width: number) {
  const shoulder = width * .75
  if (Math.abs(x) <= shoulder) return x
  return Math.sign(x) * (shoulder + (Math.abs(x) - shoulder) * .22)
}

/** A neutral drive must rebound within arm's reach even at a short court depth.
 * Solve v_down = g*t/2 + fall/t, allowing for drag and a closed racket. */
export function minimumDriveTime(height: number, openness: number) {
  const down = 6.85 + .65 * Math.min(openness, 0)
  const determinant = down * down - 2 * gravity * (height - ballRadius)
  return determinant > 0 ? (down + Math.sqrt(determinant)) / gravity : 0
}

/** Solve the measured shot in the same flight model used during play. Feet and hands on
 * either side of the court produce mirrored targets, including in the two service boxes. */
export function launchMeasuredShot(ball: TennisBall, shot: PhysicalShot, forward: number, width: number, serverBoxSign: number) {
  const { power, aim, openness, brush, kind } = shot
  const origin = ball.position
  const serve = kind === 'serve'
  let depth = 4.9 + power * 5.7
  let pace = 12.2 + 10 * power
  if (serve) {
    depth = 2.4 + Math.min(power, 1) * 3.9
    pace = 13 + power * 8
  } else if (kind === 'drop') {
    depth = 1.20 + 1.45 * power + .11 * Math.abs(origin.z)
    pace = 8.4 + power * 2.6
  } else if (kind === 'lob') {
    depth = 7.3 + power * 3.0 + brush * .4
  } else if (kind === 'smash') {
    depth = 6.1 + power * 4.05
    pace = 19 + power * 10
  } else if (kind === 'volley') {
    depth = 3.6 + power * 6.6
    pace = 12.8 + power * 8.5
  }
  const z = forward * depth
  const travelZ = Math.abs(z - origin.z)
  const x = serve ? -serverBoxSign * 2.1 + aim * 2.45 : softenSideline(origin.x + aim * travelZ * .71, width)
  const target = new Vector3(x, ballRadius, z)
  const distance = Math.hypot(x - origin.x, travelZ)
  // Keep the familiar arc for prepared strokes. A markedly closed face, an
  // underpowered drive or excessive brush with a closed face removes lift.
  const closed = clamp((-.43-openness)/.43,0,1)
  const weak = kind === 'drop' || kind === 'lob' ? 0
    : clamp((.34-power)/.22,0,1)*clamp((.16-openness)/.24,0,1)
  const excessBrush = clamp((Math.abs(brush)-.79)/.21,0,1)*clamp((-.16-openness)/.33,0,1)
  const poorRelease = Math.max(closed,weak,excessBrush,shot.mishit ?? 0)
  let duration = Math.max(.39, distance / pace) * (1 + clamp(openness, -.65, .70) * .24)
  if (serve) duration = Math.max(1.12 - .12 * Math.max(0, power - .75), duration)
  if (kind === 'forehand' || kind === 'backhand' || kind === 'topspin') {
    duration = Math.max(duration, minimumDriveTime(origin.y, openness)*(1-.28*poorRelease))
  }
  if (kind === 'lob') {
    // Integrate an ascending and descending arc. A lifting, open wrist buys recovery time;
    // driving through the lift sends a lower, faster ball over the receiver.
    const apex = (shot.lobStyle === 'attacking' ? 2.5 : 4.0) + openness * 1.25 + .60 * power
    duration = Math.sqrt(2 * Math.max(.10, apex - origin.y) / gravity) + Math.sqrt(2 * (apex - ballRadius) / gravity)
  }
  const u = Math.abs(origin.z) / Math.max(.001, travelZ)
  if (!serve && u > .02 && u < .98) {
    const netX = origin.x + (x - origin.x) * u
    const clearance = .914 + .156 * Math.abs(netX) / (width + .91) + ballRadius + .17
    const chordY = origin.y + (ballRadius - origin.y) * u
    const minimumTime = Math.sqrt(2 * Math.max(0, clearance - chordY) / (gravity * u * (1 - u)))
    // A steeply closed racket can still find the net. For playable faces, keep a small
    // clearance when shortening the depth with a volley or feathered drop.
    duration = Math.max(duration, minimumTime * (1 + .18 * Math.min(openness, 0)) * (1-poorRelease))
  }
  ball.spin.set(forward * brush * 110, shot.sideSpin * 92, forward * brush * aim * 26)
  aimFlight(ball, target, duration)
  ball.velocity.y -= poorRelease * (serve ? 1.8 : 3.6)
  return target
}
