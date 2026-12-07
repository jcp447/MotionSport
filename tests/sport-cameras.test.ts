import { PerspectiveCamera, Vector3 } from 'three'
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


it.each([.80, 1.33, 1.90])('frames each tennis end and deep balls behind the focused player at aspect %s', aspect => {
  for (const sign of [-1,1]) {
    const game = golf({...config,sport:'golf'}).frame()
    game.entities = [
      {id:'p0',kind:'player',x:0,y:0,z:8,yaw:Math.PI},
      {id:'p1',kind:'player',x:0,y:0,z:-8,yaw:0},
    ]
    const focus = sign === 1 ? 'p0' : 'p1'
    const player = game.entities.find(e=>e.id===focus)!
    for (const [px,pz,bx,by,bz] of [[0,12,0,1.4,11.8],[5.5,12,-4,4,-3],[5.5,4,-4,1,13],[-5.5,13,6,1,12],[0,2,0,4,-1]]) {
      Object.assign(player,{x:px*sign,z:pz*sign})
      game.entities[2] = {id:'ball',kind:'ball',x:bx*sign,y:by,z:bz*sign}
      const shot = cameraShot('tennis',game,aspect,11.885,focus)
      expect(Math.sign(shot.eye[2])).toBe(sign)
      expect(shot.eye[1]).toBeLessThan(12)
      const cam = new PerspectiveCamera(shot.fov,aspect,.1,180)
      cam.position.set(...shot.eye); cam.lookAt(...shot.target); cam.updateMatrixWorld()
      for (const p of [[player.x,0,player.z],[player.x,1.9,player.z],[bx*sign,by,bz*sign],[-5.48,0,-11.885*sign],[5.48,0,-11.885*sign]]) {
        const projected = new Vector3(...p).project(cam)
        expect(Math.max(Math.abs(projected.x),Math.abs(projected.y))).toBeLessThan(1)
      }
    }
  }
})
