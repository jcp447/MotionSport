import { Quaternion, Vector3 } from 'three'
import { afterEach, expect, it, vi } from 'vitest'
import { createGame } from '../src/games/tennis'

afterEach(() => { vi.restoreAllMocks() })

it('plays a measured serve and three returns against the normal solo CPU, then loses the point when the hand stays still', () => {
  // Fix only the CPU's decision and placement. Its footwork, first bounce,
  // attempts to return and resulting trajectories run through the match engine.
  vi.spyOn(Math, 'random').mockReturnValue(.5)
  const game = createGame({ sport: 'tennis', mode: 'quick', difficulty: 'normal', doubles: false,
    players: [{ id: 'phone', name: 'Ana', color: '#ffffff' }] })
  const hz = 60, up = new Vector3(0, 1, 0), roll = new Vector3(0, 0, 1)
  const players: number[] = []
  let swingAt = -10, previousEvent = 0, previous = new Quaternion()

  for (let frame = 0; frame < 20 * hz; frame++) {
    const time = frame / hz, ms = time * 1000
    const state = game.frame(), telemetry = state.tennis!
    if (state.event && state.event.id !== previousEvent) {
      previousEvent = state.event.id
      if (state.event.kind === 'score') {
        expect(players).toEqual([0, 1, 0, 1, 0, 1, 0, 1])
        expect(state.scores[1].value).toBe('0 · 15')
        expect(telemetry.collision?.miss).toMatchObject({ player: 0, reason: 'motion' })
        return
      }
      expect(state.event.kind).toBe('hit')
      const impact = telemetry.impact!
      players.push(impact.player)
      if (impact.player === 0) {
        expect(impact.kind === 'serve').toBe(players.length === 1)
        expect(impact.racketVelocity).toBeDefined()
        expect(impact.outgoing!.z).toBeLessThan(0)
      }
    }

    // Swing once as each incoming ball approaches the player's hitting plane.
    // After three returns, deliberately let the next CPU ball pass.
    const ball = state.entities.at(-1)!, player = state.entities[0]
    if (players.at(-1) === 1 && players.length <= 6 && ball.z > 0 && telemetry.ballVelocity.z > 0) {
      const untilArrival = (player.z - .35 - ball.z) / telemetry.ballVelocity.z
      if (untilArrival >= 0 && untilArrival < .14 && time - swingAt > .65) swingAt = time
    }
    const elapsed = time - swingAt
    const progress = elapsed < .20 ? elapsed / .20 : Math.max(0, 1 - (elapsed - .20) / .23)
    const prepare = Math.min(1, Math.max(0, (time - 1.6) * 2))
    const tossSwing = -Math.min(.75, Math.max(0, time - .72) * 4.2) * Math.max(0, Math.min(1, (1.6 - time) / .4))
    // Return to the neutral grip after serving. Each forehand is a short
    // 36° arc at the same height, even after the CPU changes to a volley.
    const q = new Quaternion().setFromAxisAngle(up, (-.22 + .62 * progress) * prepare)
      .multiply(new Quaternion().setFromAxisAngle(roll, tossSwing))
    const delta = previous.clone().invert().multiply(q)
    const axis = new Vector3(delta.x, delta.y, delta.z)
    const omega = axis.clone().normalize().multiplyScalar(2 * Math.atan2(axis.length(), delta.w) * hz)
    game.track!(0, { time: ms, epoch: 0, hand: 'right', q, omega, acceleration: { x: 0, y: 0, z: 0 } }, ms)
    previous = q
    if (frame === 30) game.act(0, { kind: 'toss', aim: 0, spin: 0, power: 0 })
    game.step(frame ? 1 / hz : 0, ms)
  }
  throw Error('Expected the point to finish after the deliberately missed return')
})
