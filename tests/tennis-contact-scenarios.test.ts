import { Quaternion, Vector3 } from 'three'
import { describe, expect, it } from 'vitest'
import type { GameConfig, GameEngine } from '../src/core/types'
import { createGame } from '../src/games/tennis'
import type { MotionPose } from '../src/motion/types'

const config: GameConfig = {
  sport: 'tennis', mode: 'training', difficulty: 'normal', doubles: false,
  players: ['Sol', 'Mar'].map(name => ({ name, id: name, color: '#ffffff' })),
}
const dt = 1 / 60
type Hand = MotionPose['hand']
type Trace = 'preparedForehand' | 'preparedBackhand' | 'swing' | 'opposite' | 'still' | 'tremor' | 'shake'
const up = new Vector3(0, 1, 0), forward = new Vector3(0, 0, 1)

function feed(match: GameEngine, server: number, aim: number) {
  match.act(server, { kind: 'serve', power: .65, aim, spin: 0 })
}
function changeEnds(match: GameEngine) {
  // Award a complete game using the public API so both ends face the same legal service.
  let clock = 0
  for (let i = 0; i < 180; i++) {
    const frame = match.frame()
    if (frame.status.en === 'First serve') {
      if (frame.activePlayer === 1) return clock
      feed(match, 0, 0)
    }
    clock += 150
    match.step(.15, clock)
  }
  throw Error('Could not reach the second service game')
}
const progress = (t: number, start: number, duration: number) =>
  .5 - .5 * Math.cos(Math.PI * Math.min(1, Math.max(0, (t - start) / duration)))

function repeatReturn(server: number, hand: Hand, aim: number, offset: number, trace: Trace, jitter = false) {
  const match = createGame(config), receiver = 1 - server
  const clock = server ? changeEnds(match) : 0
  const end = server ? -1 : 1, mirror = hand === 'right' ? 1 : -1
  const tilt = new Quaternion().setFromAxisAngle(forward, mirror * .20)
  const gyroAxis = up.clone().applyQuaternion(tilt.clone().invert())
  let trigger = Infinity, previousAngle = -.32, previousVertical = 0
  let crossed = false, bounced = false
  const packets: { due: number; pose: MotionPose }[] = []
  for (let i = 0; i < 180; i++) {
    const t = i * dt, ms = clock + t * 1000
    // A compact 54° forward arc taking 260ms. For the wrong-side control
    // the receiver changes sides too late for the feet to adjust.
    let angle = -.32 + .95 * progress(t, trigger + offset, .26)
    if (trace === 'preparedBackhand') angle = -.32 + Math.PI * progress(t, .55, .35) - .95 * progress(t, trigger + offset, .26)
    if (trace === 'opposite') angle += Math.PI * progress(t, trigger - .25, .16)
    if (trace === 'still') angle = -.32
    if (trace === 'tremor') angle = -.32 + .009 * Math.sin(2 * Math.PI * 4 * t)
    if (trace === 'shake') angle = -.32 + .09 * Math.sin(2 * Math.PI * 12 * t)
    const rotation = new Quaternion().setFromAxisAngle(up, mirror * angle).multiply(tilt)
    const omega = gyroAxis.clone().multiplyScalar(mirror * (angle - previousAngle) / dt)
    previousAngle = angle
    const pose: MotionPose = {
      hand, time: ms, epoch: 0, q: rotation, omega, acceleration: { x: 0, y: 0, z: 0 },
    }
    // Alternate zero and one frame of delivery jitter; the sensor timestamps remain original.
    packets.push({ due: jitter && i % 3 === 1 ? i + 1 : i, pose })
    while (packets[0] && packets[0].due <= i) match.track!(receiver, packets.shift()!.pose, ms)
    if (i === 18) feed(match, server, end * aim)
    match.step(dt, ms)
    const frame = match.frame(), ball = frame.entities.at(-1)!, state = frame.tennis!
    if (i < 18) continue
    const incoming = state.impact?.player === server
    if (incoming && end * ball.z < 0) crossed = true
    if (incoming && crossed && previousVertical < 0 && state.ballVelocity.y > 0) bounced = true
    previousVertical = state.ballVelocity.y
    // Estimate a reference time from the incoming ball alone, identical on both builds.
    if (trace.startsWith('prepared') && !Number.isFinite(trigger) && frame.status.en === 'Swing now!') trigger = t + .085
    if (!trace.startsWith('prepared') && !Number.isFinite(trigger) && -end * ball.z > 6.45)
      trigger = t + (8.6 + end * ball.z) / Math.abs(state.ballVelocity.z)
    const returned = state.impact?.player === receiver
    if (returned || frame.event?.kind === 'score' || frame.event?.kind === 'miss') {
      if (!bounced) throw Error('The receiver must let the legal serve bounce')
      if (returned && end * state.ballVelocity.z <= 0) throw Error('The return must travel back toward the net')
      return returned
    }
  }
  throw Error('Unresolved service')
}

const aims = [-.65, 0, .65]
const offsets = [-.10, -.05, 0, .05, .10]
describe.each([0, 1])('receiving serves from court end %i', server => {
  describe.each<Hand>(['left', 'right'])('%s-handed tracked receiver', hand => {
    it('can play three incoming lines across five start times', () => {
      for (const aim of aims) for (const delay of offsets)
        expect(repeatReturn(server, hand, aim, delay, 'swing'), `aim ${aim}, onset offset ${delay}s`).toBe(true)
    })
    it('returns with either preparation and the same reaction time', () => {
      for (const aim of aims) for (const delay of [-.04,-.02,0,.02,.04]) {
        for (const style of ['preparedForehand','preparedBackhand'] as const)
          expect(repeatReturn(server, hand, aim, delay, style), style + ', aim ' + aim + ', delay ' + delay).toBe(true)
      }
    })
    it('can return with irregular packet arrival', () => {
      for (const aim of aims)
        expect(repeatReturn(server, hand, aim, 0, 'swing', true), `aim ${aim}`).toBe(true)
    })
    it('rejects repeated short back-and-forth shakes even near the approaching ball', () => {
      for (const aim of aims)
        expect(repeatReturn(server, hand, aim, 0, 'shake'), `shake, aim ${aim}`).toBe(false)
    })
    it('misses wrong-side swings, movement after the ball passes, still grips and sub-degree tremor', () => {
      for (const aim of aims) {
        expect(repeatReturn(server, hand, aim, 0, 'opposite'), `opposite, aim ${aim}`).toBe(false)
        expect(repeatReturn(server, hand, aim, .65, 'swing'), `late, aim ${aim}`).toBe(false)
        expect(repeatReturn(server, hand, aim, 0, 'still'), `still, aim ${aim}`).toBe(false)
        expect(repeatReturn(server, hand, aim, 0, 'tremor'), `tremor, aim ${aim}`).toBe(false)
      }
    })
  })
})
