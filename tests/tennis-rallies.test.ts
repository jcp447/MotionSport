import { Quaternion, Vector3 } from 'three'
import { expect, it } from 'vitest'
import type { GameConfig } from '../src/core/types'
import { createGame } from '../src/games/tennis'
import type { MotionPose } from '../src/motion/types'

const config: GameConfig = {
  sport: 'tennis', mode: 'quick', difficulty: 'normal', doubles: false,
  players: ['Sol', 'Mar'].map(name => ({ id: name, name, color: '#ffffff' })),
}
const up = new Vector3(0, 1, 0), forward = new Vector3(0, 0, 1)
const hz = 60
type Hand = MotionPose['hand']

// A routine forward drive followed by recovery, with one measured orientation
// and its matching body-space gyro per frame. The first player tosses and serves.
function phone(player: number, hand: Hand, t: number, start: number, previous: Quaternion): MotionPose {
  const age = t - start, mirror = hand === 'right' ? 1 : -1
  const sweep = age < 0 ? 0 : age <= .20 ? age * 3.1 : .62 * Math.max(0, 1 - (age - .20) / .23)
  const q = new Quaternion().setFromAxisAngle(up, mirror * (-.22 + sweep))
  if (player === 0 && t < 1.25) {
    const lift = -Math.min(.75, Math.max(0, t - .72) * 4.2)
    const toss = new Quaternion().setFromAxisAngle(forward, mirror * lift)
    q.slerpQuaternions(toss, q, Math.min(1, Math.max(0, (t - .95) / .30)))
  }
  const delta = previous.clone().invert().multiply(q)
  const angle = 2 * Math.atan2(Math.hypot(delta.x, delta.y, delta.z), delta.w)
  const omega = new Vector3(delta.x, delta.y, delta.z).normalize().multiplyScalar(angle * hz)
  previous.copy(q)
  return { q, omega, time: t * 1000, hand, epoch: 0, acceleration: { x: 0, y: 0, z: 0 } }
}

it.each([
  ['right', 'right'], ['left', 'left'], ['left', 'right'], ['right', 'left'],
] as const)('sustains thirteen measured returns after a measured serve with %s and %s controllers', (near, far) => {
  const game = createGame(config)
  const hands = [near, far]
  const previous = [new Quaternion(), new Quaternion()]
  const swingStart = [-Infinity, -Infinity]
  let previousHitter = -1, hits = 0, cues = 0, hasSwung = false

  for (let frame = 0; frame < 60 * hz && hits < 14; frame++) {
    const t = frame / hz, ms = t * 1000
    const state = game.frame(), tennis = state.tennis!
    expect(['miss', 'score', 'win']).not.toContain(state.event?.kind)
    if (tennis.impact && tennis.impact.player !== previousHitter) {
      expect(tennis.impact.player).toBe(hits % 2)
      expect(tennis.impact.racketVelocity).toBeDefined()
      expect(tennis.impact.kind === 'serve').toBe(hits === 0)
      hits++
      previousHitter = tennis.impact.player
      hasSwung = false
    }
    // Respond to the same cue shown on the tablet with a fixed reaction time.
    // Once the stroke has started, ball position never alters the input trace.
    if (hits && !hasSwung && state.status.en === 'Swing now!') {
      swingStart[1 - previousHitter] = t + .09
      hasSwung = true
      cues++
    }
    for (const [player, hand] of hands.entries()) {
      game.track!(player, phone(player, hand, t, swingStart[player], previous[player]), ms)
    }
    if (frame === 30) game.act(0, { kind: 'toss', power: 0, aim: 0, spin: 0 })
    game.step(1 / hz, ms)
  }
  expect(hits).toBe(14)
  expect(cues).toBe(13)
  expect(game.frame().scores.map(s => s.value)).toEqual(['0 · 0', '0 · 0'])
})
