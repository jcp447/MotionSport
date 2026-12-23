import { it, expect } from 'vitest'
import { createGame } from '../src/games/boxing'
const ring = () =>
  createGame({
    sport: 'boxing',
    players: ['a', 'b'].map((id) => ({ id, name: id, color: '#333333' })),
    mode: 'quick',
    difficulty: 'normal',
    doubles: false,
  })
const jab = { kind: 'jab', power: 1, aim: 0, spin: 0 }
function advance(r: ReturnType<typeof ring>, n: number) {
  for (let i = 0; i < n; i++) r.step(1 / 60)
}
it('uses glove contact once and respects evasion and guard height', () => {
  for (const defense of ['none', 'dodge', 'block', 'lowguard']) {
    const r = ring()
    if (defense !== 'none') r.act(1, { ...jab, kind: defense })
    r.act(0, jab)
    advance(r, 16)
    const hp = r.frame().ringside![1].hp
    if (defense === 'dodge') expect(hp).toBe(100)
    else if (defense === 'block') expect(hp).toBeGreaterThan(99)
    else expect(hp).toBeLessThan(96)
    advance(r, 30)
    expect(r.frame().ringside![1].hp).toBe(hp)
  }
})
it('counts knockdowns and awards KO without a second impact during the count', () => {
  const r = ring()
  for (let n = 0; n < 150 && !r.frame().finished; n++) {
    r.act(0, jab)
    advance(r, 39)
  }
  expect(r.frame().finished).toBe(true)
  expect(r.frame().winner).toBe(0)
  expect(r.frame().hint.en).toContain('KO')
})
it('recognizes short intentional phone punches but not neutral holds', () => {
  const r = ring()
  const send = (time: number, z: number) =>
    r.track!(
      0,
      {
        time,
        epoch: 1,
        hand: 'left',
        q: { x: 0, y: 0, z: 0, w: 1 },
        omega: { x: 0, y: 0, z: 0 },
        acceleration: { x: 0, y: 0, z },
      },
      time,
    )
  for (let i = 0; i < 30; i++) send(i * 16, 0.2)
  advance(r, 30)
  expect(r.frame().ringside![1].hp).toBe(100)
  for (let i = 30; i < 40; i++) send(i * 16, 6)
  advance(r, 26)
  expect(r.frame().ringside![1].hp).toBeLessThan(100)
})
