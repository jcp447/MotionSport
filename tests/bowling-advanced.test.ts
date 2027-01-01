import RAPIER from '@dimforge/rapier3d-compat'
import { describe, expect, it, vi } from 'vitest'
import { Vector3 } from 'three'
import { readMotion } from '../src/controller/sensors'
import { GripFusion } from '../src/motion/fusion'
import { flatPhone } from '../src/motion/grip'
import { BowlingSwing } from '../src/motion/bowlingSwing'
import { bowlingArm } from '../src/motion/bowlingArm'
import { createGame } from '../src/games/bowling'
import { bowlingPinMass, createLane, deadBallCollisionGroups, launchBall, pinColliders, rackPin } from '../src/games/bowlingPhysics'
import { BowlingCard, bowlingSymbols } from '../src/games/bowlingScore'
import { validAction } from '../src/net/wire'
import { bowlingLane } from '../src/core/bowling'
import type { Action, GameConfig, GameEngine } from '../src/core/types'

const config:GameConfig={sport:'bowling',players:[{id:'one',name:'Sol',color:'#c5ed62'},{id:'two',name:'Mar',color:'#ffa49b'}],
  mode:'quick',difficulty:'hard',doubles:false}
const dt=1/120
const step=(game:GameEngine,n=1)=>{for(let i=0;i<n;i++) game.step(dt)}
const frames=(g:GameEngine)=>g.frame(true).bowling!
const until=(game:GameEngine,phase:string,timeout=1400)=>{
  for(let n=0;n<timeout;n++) {
    if(frames(game).phase===phase) return
    step(game)
  }
  throw new Error('Expected '+phase+', found '+frames(game).phase)
}
const action=(kind:string,aim=0,power=.72,spin=0):Action=>({kind,aim,power,spin})
function rig(hand:'left'|'right', angle=0) {
  const fuse=new GripFusion(true)
  const stroke=new BowlingSwing()
  let t=1000
  const flat = {alpha:0,beta:0,gamma:0}
  const sample=(x:number,y:number,z:number,turn=0)=>{
    t+=1000/60
    const a=new Vector3(x,y,z).applyQuaternion(flatPhone.clone().invert())
    const w=new Vector3(0,turn,0).applyQuaternion(flatPhone.clone().invert())
    const device = {
      acceleration:a,accelerationIncludingGravity:{x:a.x,y:a.y,z:a.z+9.81},
      rotationRate:{ alpha:w.x,beta:w.y,gamma:w.z },
    } as unknown as DeviceMotionEvent
    return fuse.update(readMotion(device,flat,angle,t,true),hand)
  }
  for(let i=0;i<52;i++) sample(0,0,0)
  return {stroke,sample,time:()=>t}
}
function playShot(power:number,spin:number,lateral=0,hand:'left'|'right'='right',angle=0) {
  const {stroke,sample,time}=rig(hand,angle)
  for(let i=0;i<10;i++) stroke.update(sample(0,0,-8)!)
  for(let i=0;i<8;i++) stroke.update(sample(lateral,3,power,i<4?0:spin)!)
  return stroke.release(time(),1)
}
describe('advanced bowling sensors',()=>{
  it('distinguishes preparation, a timed forward release and late release',()=>{
    const {stroke,sample,time}=rig('right')
    for(let i=0;i<10;i++) stroke.update(sample(0,0,-16,160)!)
    expect(stroke.stage).toBe('backswing')
    expect(stroke.release(time(),1)).toBeNull()
    for(let i=0;i<8;i++) stroke.update(sample(0,3,14)!)
    expect(stroke.stage).toBe('forward')
    for(let i=0;i<28;i++) stroke.update(sample(0,0,0)!)
    expect(stroke.release(time(),1)?.power).toBeGreaterThan(0)
    for(let i=0;i<8;i++) stroke.update(sample(0,3,14)!)
    expect(stroke.release(time()+300,1)).toBeNull()
  })
  it('keeps mirrored holds and screen rotation consistent, with bounded physical variations',()=>{
    const smooth=playShot(6,0)!, hard=playShot(24,0)!, left=playShot(19,175,3,'left',90)!, right=playShot(19,-175,-3)!
    expect(hard.power-smooth.power).toBeGreaterThan(.30)
    expect(hard.power).toBeLessThan(1)
    expect(left.spin).toBeLessThan(-.2)
    expect(right.spin).toBeGreaterThan(.2)
    expect(left.aim).toBeLessThan(0)
    expect(right.aim).toBeGreaterThan(0)
    expect(playShot(19,175,3,'right',0)?.spin).toBeCloseTo(left.spin,8)
    expect([smooth,hard,left,right].every(validAction)).toBe(true)
    expect(validAction({...hard,loft:Infinity})).toBe(false)
  })
  it('keeps both bones at constant length and reaches behind, down and through',()=>{
    for(const hand of ['left','right'] as const) {
      const poses=[.72,-1.23,.16,1.53].map((s,i)=>bowlingArm(hand,s,[0,.12,.43,.09][i]))
      for(const pose of poses) {
        expect(pose.shoulder.distanceTo(pose.elbow)).toBeCloseTo(.356,9)
        expect(pose.elbow.distanceTo(pose.wrist)).toBeCloseTo(.324,9)
      }
      expect(poses[1].wrist.z).toBeLessThan(-.44)
      expect(poses[2].wrist.y).toBeLessThan(.30)
      expect(poses[3].wrist.z-poses[1].wrist.z).toBeGreaterThan(1.10)
    }
  })
})

describe('advanced bowling match',()=>{
  it('moves and aims independently and accepts one release from the active bowler',async()=>{
    const game=await createGame(config)
    try {
      const original=frames(game).guide!
      for(let i=0;i<10;i++) game.act(0,action('bowl-shift',1))
      const moved=frames(game).guide!
      expect(moved.from.x-original.from.x).toBeCloseTo(moved.to.x-original.to.x)
      for(let i=0;i<8;i++) game.act(0,action('bowl-turn',-1))
      const angled=frames(game).guide!
      expect(angled.from.x).toBe(moved.from.x)
      expect(angled.to.x).toBeLessThan(moved.to.x)
      expect(angled.to.z).toBeGreaterThan(bowlingLane.headPin+8)
      game.act(1,action('roll'))
      expect(frames(game).guide).toEqual(angled)
      const {sample,stroke,time}=rig('left')
      game.track!(0,sample(0,0,0),0)
      step(game,85)
      const heldBall=game.frame().entities.find(e=>e.kind==='ball')!
      const player=game.frame().entities.find(e=>e.kind==='player')!
      game.act(0,action('bowl-grip',-1))
      step(game,36)
      expect(frames(game)).toMatchObject({phase:'grip',held:true,inPlay:false})
      expect(game.frame().entities.find(e=>e.kind==='player')?.z).toBeCloseTo(player.z,6)
      expect(game.frame().entities.find(e=>e.kind==='ball')?.z).toBeCloseTo(heldBall.z,3)
      game.frame(true)
      for(let i=0;i<13;i++) {const p=sample(0,0,-12)!; stroke.update(p);game.track!(0,p,0);step(game,2)}
      expect(frames(game).phase).toBe('backswing')
      const gathered=game.frame().entities.find(e=>e.kind==='player')!
      expect(gathered.z).toBeLessThan(player.z)
      expect(player.z-gathered.z).toBeLessThan(.51)
      expect(frames(game).guide).toBeUndefined()
      for(let i=0;i<9;i++) {const p=sample(-1,2,16,-75)!;stroke.update(p);game.track!(0,p,0);step(game,2)}
      expect(frames(game).phase).toBe('forward')
      const drive=game.frame().entities.find(e=>e.kind==='player')!
      expect(drive.z).toBeLessThan(gathered.z)
      expect(drive.crouch!).toBeGreaterThan(gathered.crouch!)
      const beforeRelease=game.frame().entities.find(e=>e.kind==='ball')!
      game.act(0,stroke.release(time(),1)!)
      const afterRelease=game.frame().entities.find(e=>e.kind==='ball')!
      expect(Math.hypot(afterRelease.x-beforeRelease.x,afterRelease.y-beforeRelease.y,afterRelease.z-beforeRelease.z)).toBeLessThan(.003)
      const release=frames(game).debug!
      const id=game.frame().event?.id
      game.act(0,action('roll'))
      expect(game.frame().event?.id).toBe(id)
      expect(release.launch!.speed).toBeGreaterThan(6)
      expect(release.trail.length).toBeGreaterThan(15)
      until(game,'result')
      expect(frames(game).inPlay).toBe(false)
    } finally { game.dispose?.() }
  })

  it('records a physical strike, finishes a spare on a retained rack, and scores gutters as zero',async()=>{
    const result = async (aim:number,offset=0,power=.96,spin=0)=>{
      const game=await createGame(config)
      try {
        for(let i=0;i<Math.abs(offset);i++) game.act(0,action('bowl-shift',Math.sign(offset)))
        game.act(0,action('roll',aim,power,spin))
        until(game,'result')
        return {result:frames(game), pins:game.frame().entities.filter(e=>e.kind==='pin')}
      } finally {game.dispose?.()}
    }
    // The full-speed overhook used to clear the rack even on a poor line.
    expect((await result(.14,0,1,-.84)).result.knocked).toBeLessThan(10)
    const strike=await result(.11,0,.83)
    expect(strike.result).toMatchObject({call:'strike',knocked:10})
    expect(strike.result.debug!.pinEnergy).toBeGreaterThan(3)
    expect(strike.result.debug!.contacts).toBeGreaterThan(8)
    const gutter=await result(1,13)
    expect(gutter.result).toMatchObject({call:'gutter',knocked:0})
    expect(gutter.result.debug!.contacts).toBe(0)
    const game=await createGame(config)
    try {
      game.act(0,action('roll',.28,.69))
      until(game,'result')
      const first=frames(game).knocked
      expect(first).toBeGreaterThan(0)
      expect(first).toBeLessThan(10)
      until(game,'aim')
      const standing=game.frame().entities.filter(e=>e.kind==='pin')
      expect(standing.length).toBe(10-first)
      game.act(0,action('roll',.14,1))
      until(game,'result')
      expect(frames(game).call).toBe('spare')
      expect(frames(game).players[0].frames[0]).toEqual([String(first),'/'])
    } finally {game.dispose?.()}
  },20_000)

  it('keeps a late forward release valid, stops the approach, and hands off to a CPU',async()=>{
    const random=vi.spyOn(Math,'random').mockReturnValue(.72)
    const game=await createGame({...config,players:config.players.slice(0,1),bowlingCpu:1})
    try {
      game.act(0,action('roll',.33,.7))
      until(game,'result')
      const remaining=10-frames(game).knocked
      until(game,'aim')
      game.act(0,action('bowl-grip',1))
      const {sample}=rig('right')
      for(let i=0;i<70;i++) {game.track!(0,sample(0,0,9),0);step(game,2)}
      expect(game.frame().entities.find(p=>p.kind==='player')!.z).toBeGreaterThan(bowlingLane.foulLine+.20)
      game.act(0,{...action('roll',0,.6),loft:.04})
      expect(frames(game)).toMatchObject({phase:'rolling',held:false})
      until(game,'result')
      expect(frames(game).players[0].frames[0]).toHaveLength(2)
      expect(frames(game).knocked).toBeLessThanOrEqual(remaining)
      until(game,'aim')
      expect(frames(game).cpu).toBe(true)
      expect(game.frame().entities.filter(e=>e.kind==='pin')).toHaveLength(10)
      until(game,'result')
      expect(frames(game).debug!.contacts).toBeGreaterThan(0)
    } finally {random.mockRestore();game.dispose?.()}
  })

  it('lets a dead ball hit the lane without transferring an impulse to a pin in its path',async()=>{
    await RAPIER.init()
    const verify=(dead:boolean)=>{
      const world=new RAPIER.World({x:0,y:-9.81,z:0})
      world.timestep=dt
      try {
        createLane(world)
        const pin=world.createRigidBody(RAPIER.RigidBodyDesc.dynamic().setTranslation(0,.001,bowlingLane.headPin))
        for(const shape of pinColliders()) world.createCollider(shape,pin)
        const {ball}=launchBall(world,0,0,.70,0,0,bowlingLane.headPin+1.4)
        if(dead) ball.collider(0).setCollisionGroups(deadBallCollisionGroups)
        for(let i=0;i<35;i++) world.step()
        const onLane=ball.translation().y
        for(let i=0;i<72;i++) world.step()
        return {onLane,height:ball.translation().y,pinZ:pin.translation().z}
      } finally {world.free()}
    }
    const dead=verify(true)
    const live=verify(false)
    expect(dead.pinZ).toBeCloseTo(bowlingLane.headPin,3)
    expect(live.pinZ).toBeLessThan(bowlingLane.headPin-.25)
    expect(dead.onLane).toBeGreaterThan(.09)
    expect(dead.height).toBeLessThan(-.25)
  })

  it.each([.465,.49])('allows a light off-centre impulse of %s to rock a regulation rack pin without tipping it',async(force)=>{
    await RAPIER.init()
    const world=new RAPIER.World({x:0,y:-9.81,z:0})
    world.timestep=1/240
    world.numSolverIterations=12
    world.maxCcdSubsteps=6
    try {
      createLane(world)
      const pin=world.createRigidBody(rackPin(0,bowlingLane.headPin))
      for(const shape of pinColliders()) world.createCollider(shape,pin)
      for(let i=0;i<60;i++) world.step()
      expect(pin.mass()).toBeCloseTo(bowlingPinMass)
      pin.applyImpulseAtPoint({x:force,y:0,z:.02},{x:0,y:.266,z:bowlingLane.headPin+.018},true)
      const tilt=()=>{const q=pin.rotation();return Math.acos(Math.max(-1,1-2*(q.x*q.x+q.z*q.z)))}
      let peak=0
      for(let i=0;i<660;i++){world.step();peak=Math.max(peak,tilt())}
      expect(peak).toBeGreaterThan(force === .465 ? .12 : .14)
      expect(tilt()).toBeLessThan(.11)
      expect(pin.translation().y).toBeGreaterThan(-.008)
    } finally {world.free()}
  })

  it('renders tenth-frame fill symbols and scores a legal 300',()=>{
    expect(bowlingSymbols([10,7,3],9)).toEqual(['X','7','/'])
    expect(bowlingSymbols([7,3,10],9)).toEqual(['7','/','X'])
    expect(bowlingSymbols([10,10,10],9)).toEqual(['X','X','X'])
    const perfect = new BowlingCard()
    for(let i=0;i<12;i++) perfect.add(10)
    expect(perfect.total).toBe(300)
    expect(perfect.done).toBe(true)
  })
})
