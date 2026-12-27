import { baseballBat } from '../src/core/baseballBat'
import { baseballMoundZ, baseballPitchDistance, baseballPitchScale, baseballPlateZ } from '../src/core/baseballField'
import { PerspectiveCamera, Quaternion, Vector3 } from 'three'
import { describe, expect, it } from 'vitest'
import type { GameConfig, GameEngine, SportId } from '../src/core/types'
import type { MotionPose } from '../src/motion/types'
import { createGame as golf } from '../src/games/golf'
import { createGame as baseball } from '../src/games/baseball'
import { createGame as boxing } from '../src/games/boxing'
import { baseballShowsCatcher, cameraShot } from '../src/render/camera'
import { arenas } from '../src/render/arenas'

const config: GameConfig = {
  sport: 'tennis', mode: 'quick', difficulty: 'normal', doubles: false,
  players: [{ id: 'sun', name: 'Sol', color: '#bdf458' }, { id: 'sea', name: 'Mar', color: '#aa4120' }]
}
const ball = (game: GameEngine) => game.frame().entities.find(entity => entity.id === 'ball')!
const step = (game: GameEngine, n: number) => { for (let i=0; i<n; i++) game.step(1/120) }
const hit = {kind:'swing',power:.8,aim:0,spin:0}
const dt = 1 / 120

function trackedPose(time: number, angle: number, omega = 0): MotionPose {
  const q = new Quaternion().setFromAxisAngle(new Vector3(0, 1, 0), angle)
  return {
    q: { x: q.x, y: q.y, z: q.z, w: q.w },
    omega: { x: 0, y: omega, z: 0 },
    acceleration: { x: 0, y: 0, z: 0 },
    time, epoch: 1, hand: 'right',
  }
}

describe('sport mechanics and camera phases', () => {
  it.each([.80, 1.33, 1.90])('keeps the batter, plate and pitching arm in view for either hand at aspect %s', aspect => {
    for (const hand of ['left','right'] as const) {
      const game = baseball({...config,sport:'baseball'})
      game.track?.(0, {...trackedPose(8,0),hand},8)
      game.step(dt,8)
      const frame=game.frame()
      const shot=cameraShot('baseball',frame,aspect,arenas.baseball.depth)
      const cam=new PerspectiveCamera(shot.fov,aspect,.1,180)
      cam.position.set(...shot.eye)
      cam.lookAt(new Vector3(...shot.target))
      cam.updateMatrixWorld()
      const hitter=frame.entities.find(e=>e.id==='batter')!
      expect(baseballShowsCatcher(frame)).toBe(false)
      const batPose = hitter.baseballBat!
      const tip = new Vector3(0,0,baseballBat.tip-baseballBat.lowerHand)
        .applyQuaternion(new Quaternion().copy(batPose.rotation)).add(batPose.position)
      const points = [new Vector3(hitter.x,2.13,hitter.z), new Vector3(0,.01,baseballPlateZ),
        new Vector3(0,1.65,baseballMoundZ), new Vector3(hitter.x-tip.x,tip.y,hitter.z-tip.z)]
      for (const point of points) {
        point.project(cam)
        expect(Math.abs(point.x)).toBeLessThan(1)
        expect(Math.abs(point.y)).toBeLessThan(1)
      }
    }
  })
  it.each([.80, 1.90])('keeps the live ball framed across the expanded outfield at aspect %s', aspect => {
    const game = baseball({...config,sport:'baseball'})
    const frame = game.frame()
    const camera = new PerspectiveCamera(45,aspect,.1,180)
    for (const [x,y,z] of [[0,2,2], [-13,4,-21], [20,1,-29], [0,5,-54], [-40,3,-35], [40,3,-35]]) {
      const shot = cameraShot('baseball',{...frame, view:'field', entities:[{id:'ball',kind:'ball',x,y,z}]},
        aspect,arenas.baseball.depth)
      camera.fov = shot.fov
      camera.position.set(...shot.eye)
      camera.lookAt(new Vector3(...shot.target))
      camera.updateProjectionMatrix()
      camera.updateMatrixWorld()
      const ball = new Vector3(x,y,z).project(camera)
      expect(Math.abs(ball.x)).toBeLessThan(.95)
      expect(Math.abs(ball.y)).toBeLessThan(.95)
    }
  })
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
    let now = 0
    const post = (angle: number, omega = 0) => {
      now += dt * 1000
      game.track?.(0, trackedPose(now, angle, omega), now)
      game.step(dt, now)
    }
    post(-.45)
    post(.12)
    post(.62)
    game.act(1,{...hit,kind:'fastball'})
    game.act(1,{...hit,kind:'pitch'})
    let contacted = false
    let pre = ball(game)
    for (let frame = 0; frame < 180 && !contacted; frame++) {
      const state = game.frame()
      const pitchBall = ball(game)
      const progress = 1 + (pitchBall.z - baseballPlateZ) / baseballPitchDistance * baseballPitchScale
      const phase = Math.max(0, Math.min(1, (progress - .81) / .15))
      const arc = .9
      const angle = -.45 + arc * phase
      pre = { ...pitchBall }
      post(angle, phase > 0 && phase < 1 ? arc / (.15 * 1.4) : 0)
      contacted = game.frame().baseball?.phase === 'flight' && !!game.frame().baseball?.contact
      if (!contacted && state.baseball?.phase !== 'pitch') break
    }
    expect(contacted).toBe(true)
    expect(game.frame().view).toBe('field')
    expect(Math.abs(ball(game).z - pre.z)).toBeLessThan(.2 * baseballPitchScale)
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

it.each(['boxing','sword'] as const)('uses the single-player rear perspective per %s pane',async sport=>{
  const create=sport==='boxing'?boxing:(await import('../src/games/sword')).createGame
  const solo=create({...config,sport,players:config.players.slice(0,1)}).frame()
  const pair=create({...config,sport}).frame()
  for(const aspect of [.72,1.8]){
    const a=cameraShot(sport,pair,aspect,4,'p0')
    const b=cameraShot(sport,pair,aspect,4,'p1')
    expect(a).toEqual(cameraShot(sport,solo,aspect,4,'p0'))
    expect(a.eye[2]).toBeGreaterThan(pair.entities[0].z)
    expect(b.eye[2]).toBeLessThan(pair.entities[1].z)
    expect(b.eye[0]).toBeCloseTo(-a.eye[0])
    expect(b.target[2]).toBeCloseTo(-a.target[2])
    if(sport==='boxing')expect(a.eye[0]).toBeCloseTo(0)
  }
})
