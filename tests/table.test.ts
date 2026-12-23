import { it, expect } from 'vitest'
import { Vector3, Quaternion } from 'three'
import { createGame, crossesPaddle } from '../src/games/pingpong'
const start = (ai = false) =>
  createGame({
    sport: 'pingpong',
    mode: 'quick',
    difficulty: 'normal',
    doubles: false,
    players: (ai ? ['A'] : ['A', 'B']).map((id) => ({ id, name: id, color: '#227733' })),
  })
const swing = { kind: 'forehand', power: 0.6, aim: 0, spin: 0 }
it('detects a fast sweep but not a remote pass', () => {
  const a = new Vector3(0, 0, 0.4),
    b = new Vector3(0, 0, -0.5),
    n = new Vector3(0, 0, 1)
  expect(crossesPaddle(a, b, n, 0)).toBe(true)
  a.x = b.x = 0.47
  expect(crossesPaddle(a, b, n, 0.15)).toBe(false)
})
it('can rally repeatedly with one impact after each legal bounce', () => {
  const g = start()
  let last = 0,
    hits = 0,
    bounces = 0
  for (let i = 0; i < 1200; i++) {
    const f = g.frame(),
      ball = f.entities[0]
    if (!i || (Math.abs(ball.z) > 1.02 && ball.z * (f.activePlayer === 0 ? 1 : -1) > 0))
      g.act(f.activePlayer, swing)
    g.step(1 / 120)
    const e = g.frame().event
    if (e && e.id !== last) {
      last = e.id
      if (e.cue === 'table') bounces++
      if (e.cue === 'paddle') {
        if (hits) expect(bounces).toBe(hits === 1 ? 2 : 1)
        hits++
        bounces = 0
      }
      if (e.kind === 'score') break
    }
  }
  expect(hits).toBeGreaterThan(7)
})
it('serves via calibrated gestures with either hand and does not hit from rest', () => {
  for (const hand of ['left', 'right'] as const) {
    const g = start()
    for (let i = 0; i < 60; i++) {
      const z = i >= 30 && i < 38 ? 6 : 0
      g.track!(
        0,
        {
          time: i * 16,
          hand,
          epoch: 1,
          q: new Quaternion(),
          omega: new Vector3(),
          acceleration: new Vector3(0, 0, z),
        },
        i * 16,
      )
      g.step(0.016)
      if (i < 30) expect(g.frame().event).toBeUndefined()
    }
    expect(g.frame().event?.id).toBeGreaterThan(0)
    expect(g.frame().entities[1].arm?.hand).toBe(hand)
  }
})
it('plays a full match with the CPU on a shared table', () => {
  const g = start(true)
  let replies = 0,
    last = 0
  for (let i = 0; i < 30000 && !g.frame().finished; i++) {
    const f = g.frame()
    if (f.status.es.startsWith('Saque') && f.activePlayer === 0) g.act(0, swing)
    if (f.event && f.event.id !== last) {
      last = f.event.id
      if (f.event.player === 1 && f.status.es.startsWith('Mesa')) replies++
    }
    g.step(1 / 90)
  }
  expect(replies).toBeGreaterThan(1)
  expect(g.frame().winner).toBe(-1)
})
it('makes a serve depend on face contact, ignores the opponent and discards a lost gesture', () => {
  const g = start()
  g.act(1, swing)
  g.step(0.3)
  expect(g.frame().event).toBeUndefined()
  const q = new Quaternion().setFromAxisAngle(new Vector3(1, 0, 0), 1.49)
  g.track!(0, { time: 20, hand: 'right', epoch: 1, q, omega: new Vector3(), acceleration: new Vector3() }, 20)
  g.act(0, swing)
  g.step(0.33)
  expect(g.frame().event).toBeUndefined()
  g.track!(0, null, 365)
  g.step(0.3)
  g.act(0, swing)
  g.step(0.17)
  expect(g.frame().event?.cue).toBe('paddle')
})
it('keeps serve direction, lift and power as independent inputs', () => {
  function flight(aim: number, power: number, spin: number) {
    const g = start()
    g.act(0, { ...swing, power, aim, spin })
    g.step(0.355)
    return g.frame().entities[0]
  }
  expect(flight(0.6, 0.5, 0).x).toBeLessThan(flight(-0.6, 0.5, 0).x)
  expect(flight(0, 0.8, 0).z).toBeLessThan(flight(0, 0.4, 0).z)
  expect(flight(0, 0.6, 0.7).y).not.toBeCloseTo(flight(0, 0.6, -0.7).y, 3)
})
it('sweeps the rim tangentially and leaves follow-through visible without extra hits', () => {
  const n = new Vector3(0, 0, 1)
  expect(crossesPaddle(new Vector3(-0.4, 0, 0.03), new Vector3(0.4, 0, 0.03), n, 0)).toBe(true)
  const g = start()
  g.act(0, swing)
  g.step(0.1)
  expect(g.frame().entities[1].action).toBe('forehand')
  const id = g.frame().event?.id
  g.act(0, swing)
  g.step(0.07)
  expect(g.frame().event?.id).toBe(id)
  g.step(0.2)
  expect(g.frame().entities[1].action).toBe('')
})
