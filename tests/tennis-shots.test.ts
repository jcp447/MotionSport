import { describe, expect, it } from 'vitest'
import { Quaternion, Vector3 } from 'three'
import { ballRadius, bounce, fly, launchMeasuredShot, makeBall, readStroke, sweepStrings, worldRacket } from '../src/games/tennisPhysics'
import { solveArm } from '../src/motion/arm'
import { PoseTimeline } from '../src/motion/timeline'
import { playingStroke } from '../src/games/tennisContact'
import type { MotionPose } from '../src/motion/types'

type Hand = MotionPose['hand']
type Side = -1 | 1
type Input = {
  backhand?: boolean; volley?: boolean; serve?: boolean
  height?: number; sideX?: number; depth?: number; reach?: number; yaw?: number; pitch?: number
  sideways?: number; upwards?: number; forwards?: number; boxSign?: Side
  motion?: Pick<MotionPose, 'omega' | 'acceleration'>
}

// Inputs describe a measured string velocity (m/s) and face angles (degrees),
// mirrored at the ends of the court. Follow the launched ball until each bounce.
function flight(hand: Hand, forward: Side, input: Input = {}) {
  const rad = Math.PI / 180
  const sideOfBody = -forward * (hand === 'right' ? 1 : -1) * (input.backhand ? -1 : 1)
  const point = new Vector3(input.sideX ?? sideOfBody * 2.45, input.height ?? 1.4, -forward * (input.depth ?? 8.5))
  const avatar = new Vector3(point.x - .80 * sideOfBody, 0, point.z - forward * (input.reach ?? .45))
  const yaw = (input.yaw ?? 0) * rad, pitch = (input.pitch ?? 0) * rad
  const normal = new Vector3(Math.sin(yaw) * Math.cos(pitch), Math.sin(pitch), forward * Math.cos(yaw) * Math.cos(pitch))
  const velocity = new Vector3(input.sideways ?? 0, input.upwards ?? 0, forward * (input.forwards ?? 3))
  const ball = makeBall()
  ball.position.copy(point)
  ball.velocity.set(0, input.serve ? .65 : -.9, input.serve ? 0 : -14 * forward)
  const shot = readStroke({ point, normal, velocity, fraction: .4 }, ball, avatar, hand, forward,
    !!input.serve, !!input.volley, input.motion, ball.position)
  launchMeasuredShot(ball, shot, forward, 4.115, input.boxSign ?? 1)
  const initialSpeed = ball.velocity.length(), spin = ball.spin.clone()
  const previous = new Vector3()
  let apex = point.y, netY = -Infinity, netX = 0, elapsed = 0
  const dt = 1 / 120
  while (ball.position.y > ballRadius && elapsed < 5) {
    previous.copy(ball.position)
    fly(ball, dt)
    elapsed += dt
    apex = Math.max(apex, ball.position.y)
    if (previous.z * forward <= 0 && ball.position.z * forward > 0) {
      const t = -previous.z / (ball.position.z - previous.z)
      netY = previous.y + t * (ball.position.y - previous.y)
      netX = previous.x + t * (ball.position.x - previous.x)
    }
  }
  expect(elapsed).toBeLessThan(5)
  const t = (previous.y - ballRadius) / (previous.y - ball.position.y)
  const landingX = previous.x + t * (ball.position.x - previous.x)
  const landingDepth = forward * (previous.z + t * (ball.position.z - previous.z))
  const netClearance = netY - (.914 + .156 * Math.abs(netX) / (4.115 + .91)) - ballRadius
  bounce(ball)
  let rebound = ballRadius
  while (ball.velocity.y > 0) {
    fly(ball, dt)
    rebound = Math.max(rebound, ball.position.y)
  }
  return { shot, initialSpeed, spin, netClearance, apex, elapsed, landingX, landingDepth, rebound }
}

for (const hand of ['right', 'left'] as const) {
  for (const forward of [1, -1] as const) {
    describe(`${hand}-handed, playing toward world ${forward > 0 ? '+' : '-'}Z`, () => {
      for (const backhand of [false, true]) {
        const side = -forward * (hand === 'right' ? 1 : -1) * (backhand ? -1 : 1)
        const strokeName = backhand ? 'backhand' : 'forehand'
        it(`places a ${strokeName} down the line, in the centre and crosscourt`, () => {
          const downLine = flight(hand, forward, { backhand })
          const toCentre = flight(hand, forward, { backhand, yaw: -side * 12 })
          const cross = flight(hand, forward, { backhand, yaw: -side * 26, sideways: -side * .7 })
          for (const reply of [downLine, toCentre, cross]) {
            expect(reply.shot.kind).toBe(strokeName)
            expect(reply.netClearance).toBeGreaterThan(0)
            expect(Math.abs(reply.landingX)).toBeLessThan(4.115)
            expect(reply.landingDepth).toBeGreaterThan(4)
            expect(reply.landingDepth).toBeLessThan(11.885)
            expect(reply.rebound).toBeGreaterThan(1.15)
          }
          expect(side * downLine.landingX).toBeGreaterThan(2)
          expect(Math.abs(toCentre.landingX)).toBeLessThan(.65)
          expect(side * cross.landingX).toBeLessThan(-2)
        })

        it(`pulls an earlier ${strokeName} across the body and pushes a late one down the line`, () => {
          const early = flight(hand, forward, { backhand, reach: .79 })
          const late = flight(hand, forward, { backhand, reach: .21 })
          expect(side * (late.landingX - early.landingX)).toBeGreaterThan(1.5)
        })

        it(`produces a playable ${strokeName} volley with a short punch before the bounce`, () => {
          const volley = flight(hand, forward, { backhand, volley: true, depth: 3.2, forwards: 1.6 })
          expect(volley.shot.kind).toBe('volley')
          expect(volley.shot.backhand).toBe(backhand)
          expect(volley.netClearance).toBeGreaterThan(0)
          expect(volley.landingDepth).toBeGreaterThan(4.5)
          expect(volley.landingDepth).toBeLessThan(8)
        })
      }

      it('sets opposite spins on rising and falling brushes and changes the bounce', () => {
        const top = flight(hand, forward, { upwards: 2.6, forwards: 3 })
        const cut = flight(hand, forward, { upwards: -2.6, forwards: 3 })
        expect(top.shot.kind).toBe('topspin')
        expect(cut.shot.kind).toBe('slice')
        expect(top.spin.x * forward).toBeGreaterThan(60)
        expect(cut.spin.x * forward).toBeLessThan(-60)
        expect(top.netClearance).toBeGreaterThan(0)
        expect(cut.netClearance).toBeGreaterThan(0)
        expect(top.rebound).toBeGreaterThan(cut.rebound + .08)
      })

      it('produces a high defensive lob or a flatter attacking lob from the same open face', () => {
        const high = flight(hand, forward, { pitch: 32, upwards: 2.7, forwards: 1.2 })
        const quick = flight(hand, forward, { pitch: 32, upwards: 2.7, forwards: 4.6 })
        expect(high.shot.lobStyle).toBe('defensive')
        expect(quick.shot.lobStyle).toBe('attacking')
        expect(high.apex).toBeGreaterThan(quick.apex + .8)
        expect(high.elapsed).toBeGreaterThan(quick.elapsed + .18)
        for (const lob of [high, quick]) {
          expect(lob.shot.kind).toBe('lob')
          expect(lob.netClearance).toBeGreaterThan(1.8)
          expect(lob.landingDepth).toBeGreaterThan(7.5)
          expect(lob.landingDepth).toBeLessThan(11.8)
        }
      })

      it('separates a high overhead smash and a cushioned drop by landing point, speed and time', () => {
        const hard = flight(hand, forward, { volley: true, depth: 4, height: 2.22, pitch: -9, upwards: -2.5, forwards: 5.2 })
        const short = flight(hand, forward, { volley: true, depth: 4, height: 1.38, pitch: 26, upwards: -.3, forwards: .9 })
        expect(hard.shot.kind).toBe('smash')
        expect(short.shot.kind).toBe('drop')
        expect(hard.initialSpeed).toBeGreaterThan(short.initialSpeed + 4)
        expect(hard.landingDepth).toBeGreaterThan(8)
        expect(short.landingDepth).toBeGreaterThan(.6)
        expect(short.landingDepth).toBeLessThan(3)
        expect(hard.netClearance).toBeGreaterThan(0)
        expect(short.netClearance).toBeGreaterThan(0)
      })

      it.each([-1, 1] as const)('varies serve placement and speed in service box sign %i', boxSign => {
        const serve: Input = { serve: true, height: 2.18, depth: 12.1, sideX: boxSign * 2.5, boxSign }
        const body = flight(hand, forward, { ...serve, forwards: 1.9 })
        const wide = flight(hand, forward, { ...serve, forwards: 4.8, yaw: -boxSign * 25 })
        expect(body.shot.kind).toBe('serve')
        expect(wide.shot.kind).toBe('serve')
        expect(wide.initialSpeed).toBeGreaterThan(body.initialSpeed + .8)
        expect(wide.landingDepth).toBeGreaterThan(body.landingDepth + .8)
        expect(-boxSign * wide.landingX).toBeGreaterThan(-boxSign * body.landingX + .7)
        for (const serveFlight of [body, wide]) {
          expect(serveFlight.netClearance).toBeGreaterThan(0)
          expect(-boxSign * serveFlight.landingX).toBeGreaterThan(0)
          expect(-boxSign * serveFlight.landingX).toBeLessThan(4.115)
          expect(serveFlight.landingDepth).toBeLessThan(6.43)
        }
      })

      it('uses aligned linear acceleration and angular speed as bounded contributions to measured pace', () => {
        const ordinary = flight(hand, forward)
        const stronger = flight(hand, forward, { motion: {
          acceleration: { x: 0, y: 0, z: 12 }, omega: { x: 0, y: 8, z: 0 },
        } })
        expect(stronger.shot.power - ordinary.shot.power).toBeGreaterThan(.07)
        expect(stronger.shot.power - ordinary.shot.power).toBeLessThan(.1)
        expect(stronger.landingDepth).toBeGreaterThan(ordinary.landingDepth + .35)
      })
    })
  }
}

describe('measured phone turns through the actual arm and string bed', () => {
  const x = new Vector3(1, 0, 0), y = new Vector3(0, 1, 0), z = new Vector3(0, 0, 1)
  const turn = (axis: Vector3, degrees: number) => new Quaternion().setFromAxisAngle(axis, degrees * Math.PI / 180)
  // Already in a prepared pose, the phone then travels through this short arc. Rates are
  // in degrees/s; t=0 is the middle of the stroke. Mirror a rotation as M R M for a left hand.
  const strokes = {
    smash: (t: number) => turn(x, 35 + 340*t).multiply(turn(z, -52)),
    drop: (t: number) => turn(y, 3 + 50*t).multiply(turn(x, -25)),
    backhand: (t: number) => turn(y, -3 - 120*t).multiply(turn(z, -125)),
  }
  for (const hand of ['right', 'left'] as const) {
    for (const forward of [1, -1] as const) {
      it.each(['smash','drop','backhand'] as const)(`reads a %s from a 60 Hz ${hand}-handed handset facing ${forward}Z`, kind => {
        const timeline = new PoseTimeline(), avatar = new Vector3(0, 0, -forward * 7)
        let previousQ: Quaternion | undefined
        for (let frame = 0; frame <= 6; frame++) {
          const time = frame * 1000 / 60
          const q = strokes[kind]((time - 85) / 1000)
          if (hand === 'left') q.set(q.x, -q.y, -q.z, q.w)
          const delta = previousQ?.clone().invert().multiply(q) ?? new Quaternion()
          const omega = new Vector3(delta.x, delta.y, delta.z)
          const radians = 2 * Math.atan2(omega.length(), delta.w)
          omega.normalize().multiplyScalar(radians * 60)
          timeline.push({ time, hand, epoch: 0, q, omega, acceleration: { x: 0, y: 0, z: 0 } }, time)
          previousQ = q
        }
        const now = 110, dt = 1 / 120, yaw = forward === 1 ? 0 : Math.PI
        const world = (ms: number) => worldRacket(solveArm(timeline.sample(ms, false)!), avatar, yaw)
        const current = world(now), previous = world(now - 1000*dt)
        const face = new Vector3(0, 0, 1).applyQuaternion(current.rotation)
        if (face.z*forward < 0) face.negate()
        const from = current.center.clone().addScaledVector(face, .21)
        const to = current.center.clone().addScaledVector(face, .07)
        const hit = sweepStrings(from, to, previous, current, dt)
        expect(hit).not.toBeNull()
        if (!hit) throw Error('Ball passed through a measured racket')
        const older = world(now - 33)
        const pastString = hit.string.clone().applyQuaternion(older.rotation).add(older.center)
        hit.velocity.copy(hit.string).applyQuaternion(current.rotation).add(current.center).sub(pastString).divideScalar(.033)
        expect(playingStroke(hit.velocity, .033, hit.normal, forward, false)).toBe(true)
        const ball = makeBall()
        ball.position.lerpVectors(from, to, hit.fraction)
        ball.velocity.subVectors(to, from).divideScalar(dt)
        const shot = readStroke(hit, ball, avatar, hand, forward, false, kind !== 'backhand', timeline.sample(now, false)!, ball.position)
        expect(shot.kind).toBe(kind)
      })
    }
  }
})
