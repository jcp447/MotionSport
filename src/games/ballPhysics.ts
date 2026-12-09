import { Quaternion, Vector3 } from 'three'
import type { Vec3 } from '../motion/types'

export const gravity = 9.81
export interface BallSpec {
  radius: number
  physicalRadius: number
  drag: number
  magnus: number | ((velocity:Vector3, spin:Vector3)=>number)
  magnusLimit?: number
  restitution: number
  friction: number
  spinDecay: number
}
export const vec = (p: Vec3) => new Vector3(p.x, p.y, p.z)
export const xyz = (v: Vec3): Vec3 => ({ x: v.x, y: v.y, z: v.z })

export function makeBall() {
  return { position: new Vector3(), velocity: new Vector3(), spin: new Vector3(), rotation: new Quaternion() }
}
export type CourtBall = ReturnType<typeof makeBall>

const acceleration = new Vector3(), rotationStep = new Quaternion(), axis = new Vector3()
export function magnusAcceleration(ball: CourtBall, spec: BallSpec, out: Vector3) {
  const coefficient=typeof spec.magnus==='number' ? spec.magnus : spec.magnus(ball.velocity,ball.spin)
  out.crossVectors(ball.spin, ball.velocity).multiplyScalar(coefficient)
  return spec.magnusLimit === undefined ? out : out.clampLength(0, spec.magnusLimit)
}

/** Spin in world rad/s. Lift is perpendicular to velocity, drag always opposes travel. */
export function flyBall(ball: CourtBall, spec: BallSpec, dt: number, rotate = true, air?: Vector3) {
  const { position, velocity, spin } = ball
  magnusAcceleration(ball, spec, acceleration)
    .addScaledVector(velocity, -spec.drag * velocity.length())
  if (air) acceleration.add(air)
  acceleration.y -= gravity
  position.addScaledVector(velocity, dt).addScaledVector(acceleration, dt * dt * .5)
  velocity.addScaledVector(acceleration, dt)
  const speed = spin.length()
  if (rotate && speed > .001) {
    rotationStep.setFromAxisAngle(axis.copy(spin).multiplyScalar(1 / speed), speed * dt)
    ball.rotation.premultiply(rotationStep).normalize()
  }
  spin.multiplyScalar(Math.exp(-spec.spinDecay * dt))
}

/** Friction reacts to the velocity of the contacting surface, including its rotation. */
export function bounceBall(ball: CourtBall, spec: BallSpec) {
  const {physicalRadius} = spec
  const v = ball.velocity, w = ball.spin
  const impulse = Math.max(0, -v.y) * (1 + spec.restitution)
  const slipX = v.x + physicalRadius * w.z, slipZ = v.z - physicalRadius * w.x
  const friction = Math.min(.38, spec.friction * impulse / Math.max(.001, Math.hypot(slipX, slipZ)))
  const dx = -friction * slipX, dz = -friction * slipZ
  v.x += dx
  v.z += dz
  v.y += impulse
  w.x -= 1.5 * dz / physicalRadius
  w.z += 1.5 * dx / physicalRadius
  w.y *= .86
  ball.position.y = spec.radius
}

/** Arcade depth assistance solves launch velocity under the same drag and lift used in flight. */
export function aimBall(ball: CourtBall, spec: BallSpec, target: Vector3, duration: number) {
  ball.velocity.subVectors(target, ball.position).multiplyScalar(1 / duration)
  ball.velocity.y += gravity * duration * .5
  const probe = makeBall()
  for (let iteration = 0; iteration < 3; iteration++) {
    probe.position.copy(ball.position)
    probe.velocity.copy(ball.velocity)
    probe.spin.copy(ball.spin)
    for (let i = 0; i < 32; i++) flyBall(probe, spec, duration / 32, false)
    ball.velocity.addScaledVector(axis.subVectors(target, probe.position), 1.12 / duration)
  }
}
