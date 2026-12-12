import { describe, expect, it, vi } from 'vitest'
import type { GameConfig, GameEngine } from '../src/core/types'
import { BowlingCard } from '../src/games/bowlingScore'
import { TennisScore } from '../src/games/tennisScore'
import { createGame as tennis } from '../src/games/tennis'
import { createGame as bowling } from '../src/games/bowling'

const config: GameConfig = { sport: 'tennis', players: [{ id: 'one', name: 'Sol', color: '#bdf458' }], difficulty: 'normal', mode: 'quick', doubles: false }
const normal = { kind: 'forehand', power: 0.7, aim: 0.12, spin: 0 }
const advance = (game: GameEngine, seconds: number) => {
  for (let i = 0; i < Math.round(seconds * 120); i++) game.step(1 / 120)
}
const deliveries = (rolls: number[]) => {
  const card = new BowlingCard()
  for (const n of rolls) card.add(n)
  return card
}

describe('ten-pin scoring', () => {
  it('scores all strikes and all spares including fill balls', () => {
    expect(deliveries(Array(12).fill(10)).total).toBe(300)
    expect(deliveries(Array(21).fill(5)).total).toBe(150)
    expect(deliveries(Array(10).fill([9, 0]).flat()).total).toBe(90)
  })
  it('leaves unearned bonuses blank, then resolves the strike using the following two throws', () => {
    const card = deliveries([10, 4])
    expect(card.cumulative()).toEqual([null, null])
    card.add(2)
    expect(card.cumulative()).toEqual([16, 22, null])
  })
  it('preserves remaining pins for a tenth-frame strike followed by a seven', () => {
    const card = deliveries([...Array(18).fill(0), 10, 7])
    expect(card.standing()).toBe(3)
    expect(() => card.add(4)).toThrow()
    card.add(3)
    expect(card.done).toBe(true)
    expect(card.total).toBe(20)
    expect(() => card.add(0)).toThrow()
  })
  it('resets the tenth-frame rack after a spare and forbids an eleventh frame', () => {
    const card = deliveries([...Array(18).fill(0), 2, 8])
    expect(card.standing()).toBe(10)
    card.add(9)
    expect(card.total).toBe(19)
    expect(card.frames).toHaveLength(10)
  })
})

describe('tennis set scoring', () => {
  it('handles deuce, advantage and break of service', () => {
    const s = new TennisScore()
    for (let i = 0; i < 3; i++) { s.award(0); s.award(1) }
    s.award(1)
    expect(s.label(1)).toBe('AD')
    s.award(0)
    expect(s.label(1)).toBe('40')
    s.award(1); s.award(1)
    expect(s.games).toEqual([0, 1])
    expect(s.server(2)).toBe(1)
  })
  it('rotates doubles servers, then awards a seven-point tiebreak by two', () => {
    const s = new TennisScore()
    for (let g = 0; g < 12; g++) {
      expect(s.server(4)).toBe(g % 4)
      for (let i = 0; i < 4; i++) s.award(g % 2 as 0 | 1)
    }
    expect(s.tiebreak).toBe(true)
    const servers: number[] = []
    for (let i = 0; i < 12; i++) { servers.push(s.server(4)); s.award(i % 2 as 0 | 1) }
    expect(servers.slice(0, 7)).toEqual([0, 1, 1, 2, 2, 3, 3])
    s.award(1)
    expect(s.winner).toBe(null)
    s.award(1)
    expect(s.winner).toBe(1)
    expect(s.games).toEqual([6, 7])
  })
})

describe('tablet-authoritative tennis play', () => {
  it('moves a legal serve across the net with gravity and awards a double bounce', () => {
    const g = tennis({...config, players: [...config.players, {id: '2', name:'Mar',color:'#f60'}] })
    const start = g.frame().entities.at(-1)!
    g.act(1, normal)
    expect(g.frame().entities.at(-1)).toEqual(start)
    g.act(0, normal)
    advance(g, 0.84)
    const flying = g.frame().entities.at(-1)!
    expect(flying.z).toBeLessThan(0)
    expect(flying.y).toBeGreaterThan(0)
    advance(g, 3.5)
    expect(g.frame().scores[0].value).toBe('0 · 15')
  })
  it('awards two consecutive wayward serves to the receiver', () => {
    const g = tennis(config)
    const wide = {...normal, aim: 1}
    g.act(0, wide)
    advance(g, 3)
    expect(g.frame().status.en).toBe('Second serve')
    g.act(0, wide)
    advance(g, 3)
    expect(g.frame().scores[1].value).toBe('0 · 15')
  })
  it('fills a doubles practice with AI and reaches a real return window', () => {
    const random = vi.spyOn(Math, 'random').mockReturnValue(0.55)
    try {
      const g = tennis({...config, doubles: true, mode: 'training'})
      expect(g.frame().entities.filter(x => x.kind === 'player')).toHaveLength(4)
      g.act(0,normal)
      let returned = false
      for (let i=0; i<900; i++) {
        g.step(1/120)
        if (g.frame().hint.en.startsWith('Return') && g.frame().event?.id === 2) { returned=true; break }
      }
      expect(returned).toBe(true)
    } finally { random.mockRestore() }
  })
})

describe('Rapier bowling', () => {
  it('collides with the rack, preserves standing pins and refuses an out-of-turn delivery', async () => {
    const g = await bowling({...config, sport:'bowling', players:[...config.players,{id:'2',name:'Mar',color:'#f60'}]})
    try {
      g.act(1,{...normal,kind:'roll'})
      advance(g,0.5)
      expect(g.frame().status.en).toBe('Lane ready')
      g.act(0,{...normal, kind:'roll', aim:0.33})
      advance(g,2.38)
      const pins = g.frame().entities.filter(e=>e.kind==='pin')
      expect(pins.some(e=>(e.tilt ?? 0)>0.1)).toBe(true)
      for(let i=0;i<850 && g.frame().bowling?.phase!=='aim';i++) g.step(1/120)
      const f = g.frame()
      expect(f.status.en).toBe('Your delivery')
      const standing = f.entities.filter(e=>e.kind==='pin').length
      expect(standing).toBeGreaterThan(0)
      expect(standing).toBeLessThan(10)
      expect(f.activePlayer).toBe(0)
      g.act(0,{...normal,kind:'roll',aim:1})
      advance(g,8)
      expect(g.frame().activePlayer).toBe(1)
      expect(g.frame().entities.filter(e=>e.kind==='pin')).toHaveLength(10)
    } finally { g.dispose?.() }
  })
  it('caps a practice round at five racks and records a zero for gutter balls', async () => {
    const g = await bowling({...config,sport:'bowling',mode:'training'})
    try {
      for (let i=0;i<5;i++) { g.act(0,{...normal,kind:'roll',aim:-1}); advance(g,8) }
      expect(g.frame().finished).toBe(true)
      expect(g.frame().scores[0].value).toBe('0')
      expect(g.frame().bowling?.players[0].frames).toEqual(Array.from({length:5},()=>['–']))
    } finally { g.dispose?.() }
  })
})

describe('contact and release feel', () => {
  const localVersus = {...config, players: [...config.players, {id:'two',name:'Mar',color:'#ff6600'}]}
  function returnAt(afterBounce: number, kind: string, spin = 0) {
    const game = tennis(localVersus)
    game.act(0, normal)
    for (let i = 0; i < 250; i++) {
      game.step(1 / 120)
      if (game.frame().status.en === 'Swing now!') break
    }
    advance(game, afterBounce)
    game.act(1, {kind, spin, aim:0, power:.75})
    expect(game.frame().event).toMatchObject({kind:'hit',id:2})
    const start = game.frame().entities.at(-1)!
    advance(game, .32)
    return {start, ball: game.frame().entities.at(-1)!}
  }
  it('sends otherwise identical forehands to different sides based on contact timing', () => {
    const early = returnAt(0, 'forehand')
    const late = returnAt(.18, 'forehand')
    expect(Math.abs(early.ball.x - late.ball.x)).toBeGreaterThan(.25)
  })
  it('gives early forehands and backhands opposite pull', () => {
    const forehand = returnAt(0, 'forehand')
    const backhand = returnAt(0, 'backhand')
    expect(Math.abs(forehand.ball.x - backhand.ball.x)).toBeGreaterThan(.42)
  })
  it('makes a bowling hook bend late and travel in either direction', async () => {
    async function line(spin: number) {
      const game = await bowling({...config,sport:'bowling'})
      try {
        game.act(0,{kind:'roll',power:.62,aim:0,spin})
        advance(game,.78)
        const oil = game.frame().entities.at(-1)!
        advance(game,1.34)
        const dry = game.frame().entities.at(-1)!
        return {oil,dry}
      } finally { game.dispose?.() }
    }
    const [left, straight, right] = await Promise.all([line(-1),line(0),line(1)])
    expect(Math.abs(right.oil.x - left.oil.x)).toBeLessThan(.02)
    expect(right.dry.x - straight.dry.x).toBeGreaterThan(.16)
    expect(straight.dry.x - left.dry.x).toBeGreaterThan(.16)
    expect(right.dry.rotation).not.toEqual(right.oil.rotation)
  })
})
