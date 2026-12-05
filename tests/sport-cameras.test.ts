import { describe, expect, it } from 'vitest'
import type { GameConfig, GameEngine, SportId } from '../src/core/types'
import { createGame as golf } from '../src/games/golf'
import { createGame as baseball } from '../src/games/baseball'
import { createGame as boxing } from '../src/games/boxing'
import { cameraShot } from '../src/render/camera'
import { arenas } from '../src/render/arenas'

const config: GameConfig = {
  sport: 'tennis', mode: 'quick', difficulty: 'normal', doubles: false,
  players: [{ id: 'sun', name: 'Sol', color: '#bdf458' }, { id: 'sea', name: 'Mar', color: '#aa4120' }]
}
const ball = (game: GameEngine) => game.frame().entities.find(entity => entity.id === 'ball')!
const step = (game: GameEngine, n: number) => { for (let i=0; i<n; i++) game.step(1/120) }
const hit = {kind:'swing',power:.8,aim:0,spin:0}

describe('sport mechanics and camera phases', () => {
  it('switches golf between address, ball flight and the putting view', () => {
    const drive = golf({...config,sport:'golf'})
    const putt = golf({...config,sport:'golf'})
    const address = cameraShot('golf',drive.frame(),1.9,12)
    drive.act(0,{...hit,kind:'drive'})
    putt.act(0,{...hit,kind:'putt'})
    step(drive,42);step(putt,42)
    expect(drive.frame().view).toBe('flight')
    expect(ball(drive).y).toBeGreaterThan(.8)
    expect(cameraShot('golf',drive.frame(),1.9,12).eye).not.toEqual(address.eye)
    expect(putt.frame().view).toBe('putt')
    expect(ball(putt).y).toBeCloseTo(.09)
  })
  it('follows a pitched and batted ball without teleporting at contact',()=>{
    const game=baseball({...config,sport:'baseball'})
    game.act(1,{...hit,kind:'fastball'})
    step(game,102)
    const pre=ball(game)
    expect(game.frame().view).toBe('bat')
    game.act(0,hit)
    expect(game.frame().view).toBe('field')
    expect(ball(game)).toEqual(pre)
    step(game,22)
    expect(ball(game).z).toBeLessThan(pre.z)
    expect(ball(game).y).toBeGreaterThan(pre.y)
  })
  it('animates impact recoil and reduces damage if a guard is timed',()=>{
    const defended=boxing({...config,sport:'boxing'})
    const exposed=boxing({...config,sport:'boxing'})
    defended.act(1,{...hit,kind:'block'})
    for(const game of [defended,exposed]){
      game.act(0,{...hit,kind:'hook'});step(game,42)
    }
    expect(defended.frame().scores[1].value.startsWith('♥ 99')).toBe(true)
    expect(exposed.frame().entities[1].action).toBe('recoil')
    expect(exposed.frame().scores[1].value.startsWith('♥ 99')).toBe(false)
  })
  it.each<SportId>(['tennis','bowling','golf','baseball','boxing'])('%s keeps distinct finite shots at a narrow aspect', sport=>{
    const frame=golf({...config,sport:'golf'}).frame()
    const view=cameraShot(sport,frame,.85,arenas[sport].depth)
    expect([...view.eye,...view.target,view.fov].every(Number.isFinite)).toBe(true)
    expect(view.eye).not.toEqual(view.target)
    expect(view.fov).toBeGreaterThan(30)
  })
})
