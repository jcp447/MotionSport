import { reboundInStadium, tennisCallSeconds } from '../src/games/tennisCourt'
import { describe, expect, it } from 'vitest'
import type { GameConfig, GameEngine } from '../src/core/types'
import { createGame } from '../src/games/tennis'
import { nextTennisSun, projectTennisShadow, tennisCallPosition, tennisNetShadow } from '../src/render/tennisAppearance'

const config: GameConfig = {
  sport:'tennis', mode:'quick', difficulty:'normal', doubles:false,
  players:[{id:'p0',name:'Ari',color:'#bdf458'},{id:'p1',name:'Luz',color:'#ef8159'}],
}
const frame = (game: GameEngine) => game.frame().tennis!.presentation!
const serve = (game: GameEngine, aim = 0) => game.act(0,{kind:'serve',power:.67,aim,spin:0})
function throughPoint(game: GameEngine) {
  expect(frame(game).inPlay).toBe(true)
  for (let i=0; i<680 && frame(game).inPlay; i++) game.step(1/120)
  expect(frame(game).inPlay).toBe(false)
  const call = frame(game).bounceCall!
  const ball = game.frame().entities.find(e=>e.id==='ball')!
  expect(call.at).toEqual({x:ball.x,y:0,z:ball.z})
  return call
}

describe('tennis match presentation', () => {
  it('uses the exact service bounce to call OUT and clears it before the next serve', () => {
    const game = createGame(config)
    expect(frame(game).inPlay).toBe(false)
    expect(frame(game).sides.map(s=>s.players[0].name)).toEqual(['Ari','Luz'])
    serve(game,-1)
    const call = throughPoint(game)
    expect(call.kind).toBe('out')
    expect(Math.abs(call.at.x)).toBeGreaterThan(4.148)
    expect(frame(game).sides.map(s=>s.points)).toEqual(['0','0'])
    const score = game.frame().scores
    for (let i=0; i<60; i++) game.step(1/120)
    const moving = game.frame().entities.find(e=>e.id==='ball')!
    expect(moving.z).toBeLessThan(call.at.z - .5)
    expect(moving.y).toBeGreaterThan(.3)
    expect(frame(game).bounceCall).toEqual(call)
    expect(game.frame().scores).toEqual(score)
    for (let i=60; i<tennisCallSeconds*120-1; i++) game.step(1/120)
    expect(frame(game).bounceCall).toEqual(call)
    expect(frame(game).resetFade).toBeGreaterThan(.8)
    for (let i=0; i<3; i++) game.step(1/120)
    expect(frame(game).bounceCall).toBeUndefined()
  })

  it('calls the second bounce, resets point scores and reports games independently', () => {
    const game = createGame(config)
    for (const point of ['15','30','40','0']) {
      serve(game)
      const call = throughPoint(game)
      expect(call.kind).toBe('doubleBounce')
      for (let i=0; i<40; i++) game.step(1/120)
      const moving = game.frame().entities.find(e=>e.id==='ball')!
      expect(moving.z).toBeLessThan(call.at.z-.3)
      expect(frame(game).bounceCall).toEqual(call)
      expect(frame(game).sides[0].points).toBe(point)
      for (let i=40; i<245; i++) game.step(1/120)
    }
    expect(frame(game).sides.map(s=>s.games)).toEqual([1,0])
  })

  it('damps wall rebounds only at the stadium barrier', () => {
    const ball = {x:9,y:.55,z:-10}, velocity = {x:12,z:-3}
    reboundInStadium(ball,velocity,.145)
    expect(velocity.x).toBe(12)
    ball.x = 12.5
    reboundInStadium(ball,velocity,.145)
    expect(ball.x).toBeCloseTo(12.255)
    expect(velocity.x).toBeCloseTo(-5.76)
    expect(velocity.z).toBe(-3)
  })

  it('renders independent profiles and changes the CPU roster between matches', () => {
    const setup = {...config, doubles:true, players:config.players.map((p,i)=>
      ({...p,avatar:i ? 'man' as const : 'woman' as const}))}
    const first = createGame(setup), second = createGame(setup)
    const names = (g: GameEngine) => frame(g).sides.map(side=>side.players[1].name)
    expect(first.frame().entities.slice(0,2).map(p=>p.avatar)).toEqual(['woman','man'])
    expect(new Set([...names(first),...names(second)]).size).toBe(4)
    expect(names(first).every(name=>!name.startsWith('CPU'))).toBe(true)
  })

  it('uses the selected light for net, player and ball projection', () => {
    let light = nextTennisSun()
    for (let i=0; i<10; i++) {
      const next = nextTennisSun()
      expect(next).not.toEqual(light)
      light = next
      expect(light[1]).toBeGreaterThan(10)
      const roof = {x:0,y:2,z:0}
      const shadow = projectTennisShadow(roof,light)
      expect(shadow.x).toBeCloseTo(-light[0]*2/light[1],8)
      expect(shadow.z).toBeCloseTo(-light[2]*2/light[1],8)
      const segments: {x:number;y:number;z:number}[] = []
      tennisNetShadow((_a,b)=>segments.push(b),light)
      expect(segments.length).toBeGreaterThan(40)
      expect(segments.every(p=>p.y===.010)).toBe(true)
      expect(segments.some(p=>p.z<-.20)).toBe(true)
    }
    expect(tennisCallPosition(0,0)).toEqual({x:50,y:50})
    expect(tennisCallPosition(2,-2)).toEqual({x:98,y:98})
  })
})
