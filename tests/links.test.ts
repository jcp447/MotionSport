import { expect, it } from 'vitest'
import { createGame, golfSurface } from '../src/games/golf'
import { holes } from '../src/core/linksCourse'
const game = () =>
  createGame({
    sport: 'golf',
    players: ['a', 'b'].map((id) => ({ id, name: id, color: '#333333' })),
    mode: 'quick',
    difficulty: 'normal',
    doubles: false,
  })
const base = { kind: 'swing', power: 0.7, aim: 0, spin: 0 }
it('arms one stroke only across practice, release and recovery', () => {
  const g = game()
  let time = 0
  function swing() {
    for (const a of [0, 0.15, 0.4, 0.55, 0.41, 0.29, 0.12, 0, -0.12]) {
      time += 25
      g.track!(
        0,
        {
          time,
          epoch: 1,
          hand: 'right',
          q: { x: 0, y: Math.sin(a / 2), z: 0, w: Math.cos(a / 2) },
          omega: { x: 0, y: 0, z: 0 },
          acceleration: { x: 0, y: 0, z: 0 },
        },
        time,
      )
    }
  }
  swing()
  expect(g.frame().scores[0].value).toBe('0')
  g.act(0, { ...base, kind: 'address' })
  swing()
  swing()
  expect(g.frame().scores[0].value).toBe('1')
  expect(g.frame().view).toBe('flight')
  expect(golfSurface(-2.85, 0.4, holes[0])).toBe('water')
})
it('finishes every hole in turn and keeps a separate card per golfer', () => {
  const g = game()
  for (let n = 0; n < 5500 && !g.frame().finished; n++) {
    const f = g.frame()
    if (n % 10 === 0) g.act(f.activePlayer, base)
    g.step(0.1)
  }
  const f = g.frame()
  expect(f.finished).toBe(true)
  f.golf!.card.forEach((card, i) => {
    expect(card.every((v) => v > 0)).toBe(true)
    expect(card.reduce((a, b) => a + b)).toBe(Number(f.scores[i].value))
  })
})
it('holds the camera bearing through an overhit drive and the end of its roll', () => {
  const g=game()
  const origin=g.frame().golf!.bearing
  g.act(0,{...base,power:1})
  let crossed=false
  for(let i=0;i<320;i++){
    const f=g.frame()
    if(f.activePlayer!==0)break
    expect(f.golf!.bearing).toBeCloseTo(origin)
    crossed ||= f.entities[1].z < holes[0].z
    g.step(.02)
  }
  expect(crossed).toBe(true)
})
