import { afterEach, expect, it, vi } from 'vitest'
import { Quaternion, Vector3 } from 'three'
import { createGame, volleyballSetWon, volleyballTouch } from '../src/games/volleyball'
import { beachCourt, beachStands, volleyballSlot } from '../src/core/volleyball'
import type { GameConfig, GameEngine } from '../src/core/types'
import type { MotionPose } from '../src/motion/types'
import type { VolleyballHit } from '../src/core/volleyball'
import { flatPhone, stringsToPhone } from '../src/motion/grip'
import { tennisNetOffset } from '../src/render/tennisAppearance'
import { makeBall } from '../src/games/ballPhysics'
import { bounceVolleyball, flyVolleyball, measuredVolleySurface, reboundVolleyballNet, strikeVolleyball, sweepPlatform, volleyballNet } from '../src/games/volleyballPhysics'
import { volleyballGesture, volleyballHands, volleyballIntent } from '../src/motion/volleyballHands'
import { cameraShot } from '../src/render/camera'
import { usesSplitVolleyball } from '../src/render/courtViewports'

const people = Array.from({length:4},(_,i)=>({id:'h'+i,name:'Human '+i,color:'#aad351',avatar:i===1?'woman' as const:'man' as const}))
const config: GameConfig = {sport:'volleyball',difficulty:'normal',mode:'quick',doubles:false,volleyballPoints:5,players:people}
const run = (game:GameEngine,frames:number)=>{for(let n=0;n<frames;n++) game.step(1/120)}
afterEach(()=>vi.restoreAllMocks())

it.each([5,10,15,21] as const)('requires two clear points when playing to %i',target=>{
  expect(volleyballSetWon(target,target-2,target)).toBe(true)
  expect(volleyballSetWon(target,target-1,target)).toBe(false)
  expect(volleyballSetWon(target+2,target,target)).toBe(true)
  expect(createGame({...config,volleyballPoints:target}).frame().volleyball?.target).toBe(target)
})

it('counts team contacts and distinguishes a block, a double contact and the fourth hit',()=>{
  expect(volleyballTouch(0,-1,0,false)).toEqual({count:1,last:0})
  expect(volleyballTouch(1,0,2,false)).toEqual({count:2,last:2})
  expect(volleyballTouch(2,2,0,false)).toEqual({count:3,last:0})
  expect(volleyballTouch(3,0,2,false).fault).toBe('fourHits')
  expect(volleyballTouch(1,0,0,false).fault).toBe('doubleContact')
  expect(volleyballTouch(3,0,0,true)).toEqual({count:0,last:-1})
})

it.each(['underhand','float','overhand','jumpServe'] as const)('makes an actual %s contact and scores an ace',kind=>{
  const game=createGame(config)
  game.act(0,{kind,power:.66,spin:kind==='float'?0:.2,aim:0})
  let apex=0, floorTime=-1, nextReady=-1, loose=false
  for(let n=0;n<540;n++){
    game.step(1/120)
    const f=game.frame()
    apex=Math.max(apex,f.entities.find(e=>e.id==='p0')!.y)
    if(f.event?.kind==='score'&&floorTime<0) floorTime=n
    if(floorTime>=0&&n>floorTime&&f.entities[0].y>beachCourt.radius+.01) loose=true
    if(floorTime>=0&&f.status.en.startsWith('Serve ·')) {nextReady=n;break}
  }
  expect(game.frame().volleyball?.impact?.kind).toBe(kind)
  expect(game.frame().scores.map(t=>t.value)).toEqual(['1','0'])
  expect(nextReady-floorTime).toBeGreaterThanOrEqual(239)
  expect(loose).toBe(true)
  if(kind==='jumpServe') {
    expect(apex).toBeGreaterThan(.8)
    expect(game.frame().volleyball?.impact?.at.y).toBeGreaterThan(2.4)
  }
  expect(game.drainCourtEvents!()).toContainEqual({kind:'call',clips:['ace']})
})

it('calls a wide serve OUT and keeps the physical floor position',()=>{
  const game=createGame({...config,players:people.slice(0,1)})
  game.act(0,{kind:'overhand',power:.74,aim:-.8,spin:.5})
  run(game,290)
  const frame=game.frame()
  expect(frame.volleyball?.out?.kind).toBe('out')
  expect(Math.abs(frame.volleyball!.out!.at.x)).toBeGreaterThan(beachCourt.width)
  expect(frame.scores.map(s=>s.value)).toEqual(['0','1'])
})

it('keeps the standard touch overhand serve inside while allowing a long serve',()=>{
  for (const [power,score] of [[.72,['1','0']],[.88,['0','1']]] as const) {
    const game=createGame(config)
    game.act(0,{kind:'overhand',power,aim:0,spin:0})
    run(game,320)
    expect(game.frame().scores.map(s=>s.value)).toEqual(score)
  }
})

const axis=new Vector3(1,0,0)
const phonePose=(phone:Quaternion, time=0, acceleration=new Vector3(), omega=new Vector3(), hand:MotionPose['hand']='right'):MotionPose=>
  ({q:phone.clone().multiply(stringsToPhone(hand)),omega,acceleration,epoch:0,time,hand})

it.each(['right','left'] as const)('shows deliberate screen orientation at rest and detects a measured underhand serve (%s)',hand=>{
  const game=createGame(config)
  const start=game.frame().entities[1].hands![0].rotation
  for(let n=0;n<174;n++){
    const device=flatPhone.clone().premultiply(new Quaternion().setFromAxisAngle(axis,n<55?n/140:.37))
    const swing=n>=55&&n<65
    const motion=phonePose(device,n*1000/120,new Vector3(0,swing?4:0,swing?16:0),new Vector3(0,swing?8:0,0),hand)
    if(n%2===0) game.track!(0,motion,motion.time)
    game.step(1/120,motion.time)
    if(n===48){
      const current=game.frame()
      expect(new Quaternion().copy(start).angleTo(new Quaternion().copy(current.entities[1].hands![0].rotation))).toBeGreaterThan(.25)
      expect(current.volleyball?.inPlay).toBe(false)
    }
  }
  expect(game.frame().volleyball?.impact?.kind).toBe('underhand')
})

function jumpServe(swingAt:number,open:number) {
  const game=createGame(config)
  let highest=0
  for(let n=0;n<490;n++){
    const device=flatPhone.clone(), accel=new Vector3(), gyro=new Vector3()
    if(n>=55&&n<62) accel.y=13
    if(n>=swingAt-12){
      const facing=new Quaternion(0,0,1,0).premultiply(new Quaternion().setFromAxisAngle(axis,-open))
      device.slerp(facing,Math.min(1,(n-(swingAt-12))/10))
    }
    if(n>=swingAt&&n<swingAt+9){accel.set(0,-6,25);gyro.x=-7}
    if(n%2===0) game.track!(0,phonePose(device,n*1000/120,accel,gyro),n*1000/120)
    game.step(1/120,n*1000/120)
    highest=Math.max(highest,game.frame().entities[1].y)
  }
  return {game,highest}
}

it('separates the upward takeoff from the attack and penalizes an early or missing strike',()=>{
  const good=jumpServe(115,.28), early=jumpServe(102,.28), noSwing=jumpServe(1000,0)
  expect(good.highest).toBeGreaterThan(.8)
  expect(good.game.frame().entities[1].y).toBe(0)
  expect(good.game.frame().volleyball?.impact?.kind).toBe('jumpServe')
  expect(good.game.frame().volleyball?.impact?.at.y).toBeGreaterThan(2.5)
  expect(good.game.frame().scores.map(s=>s.value)).toEqual(['1','0'])
  for(const missed of [early,noSwing]){
    expect(missed.game.frame().volleyball?.impact).toBeUndefined()
    expect(missed.game.frame().scores.map(s=>s.value)).toEqual(['0','1'])
  }
})

it.each(['first touch','second touch','standing attack'] as const)('uses measured contacts to cross the net on the %s',scenario=>{
  const game=createGame(config)
  game.act(0,{kind:'overhand',power:.6,aim:0,spin:0})
  const hits:VolleyballHit[]=[]
  let event=0, fired=-Infinity, player=-1, crossed=false, attackerHeight=0
  for(let n=0;n<845;n++){
    const frame=game.frame(), volley=frame.volleyball!, ball=frame.entities[0]
    if(frame.event && frame.event.id!==event){
      event=frame.event.id
      if(frame.event.kind==='score') break
      if(frame.event.kind==='hit' && volley.impact!.player%2===1){
        hits.push(volley.impact!.kind)
        attackerHeight=frame.entities.find(e=>e.id==='p'+volley.impact!.player)!.y
      }
    }
    if(hits.length && ball.z>.36 && ball.y>beachCourt.net) crossed=true
    const second=hits.length>0, attack=second&&scenario==='standing attack'
    const early=player===-1 && ball.y<1.63
    const followup=hits.length===1 && player!==frame.activePlayer && n>fired+43 && ball.y<2.1
    if(volley.inPlay && frame.activePlayer%2===1 && volley.velocity.y<0 && (early||followup)){
      fired=n; player=frame.activePlayer
    }
    const turn=new Quaternion().setFromAxisAngle(axis,attack?-.27:second?.61:.50)
    const device=(attack?new Quaternion(0,0,1,0):flatPhone.clone()).premultiply(turn)
    const power=second?(attack?23:24):scenario==='first touch'?27:9
    const time=n*1000/120
    for (const index of [1,3]) {
      const push=index===player && n<fired+13
      const lift=second?(attack?-5:6):scenario==='first touch'?4.7:8
      const accel=push?new Vector3(0,lift,power):new Vector3()
      const gyro=push?new Vector3(0,0,-(second?35:power)*.42):new Vector3()
      if(n%2===0) game.track!(index,phonePose(device,time,accel,gyro),time)
    }
    game.step(1/120,time)
  }
  expect(crossed).toBe(true)
  expect(hits).toEqual(scenario==='first touch'?['set']:scenario==='second touch'?['set','set']:['set','spike'])
  expect(attackerHeight).toBe(0)
  if(scenario!=='standing attack') expect(game.frame().scores.map(s=>s.value)).toEqual(['0','1'])
})

it('completes team receive–set–spike sequences, blocks and wins physically with AI',()=>{
  let seed=5
  vi.spyOn(Math,'random').mockImplementation(()=>(seed=Math.imul(seed,1664525)+1013904223>>>0)/4294967296)
  const game=createGame({...config,players:[]})
  const hits:string[]=[]
  let event=-1, firstReceive=-1, sequence=false, blockedSpike=false
  for(let i=0;i<120*220;i++){
    game.step(1/120)
    const frame=game.frame(), hit=frame.volleyball!.impact
    if (frame.event?.id!==event && frame.event?.kind==='hit' && hit) {
      event=frame.event.id
      hits.push(hit.kind)
      if(hit.kind==='receive') firstReceive=hit.player
      if(hit.kind==='set'&&hits.at(-2)==='receive') expect(hit.player).toBe((firstReceive+2)%4)
      if(hit.kind==='spike'&&hits.slice(-3).join('/')==='receive/set/spike') sequence=true
      if(hit.kind==='block') {
        expect(hit.at.y).toBeGreaterThan(beachCourt.net-.15)
        expect(hits.slice(-2,-1)).not.toContain('underhand')
        blockedSpike ||= hits.at(-2)==='spike'
      }
    }
    if(frame.finished) break
  }
  expect(sequence).toBe(true)
  expect(blockedSpike).toBe(true)
  expect(game.frame().finished).toBe(true)
  const score=game.frame().scores.map(t=>+t.value)
  expect(Math.abs(score[0]-score[1])).toBeGreaterThanOrEqual(2)
  expect(game.drainCourtEvents!().at(-1)?.kind).toBe('result')
})

it('shares continuous contact with the tennis sweep and ignores lateral misses',()=>{
  const p={a:new Vector3(-.2,2.4,0),b:new Vector3(.2,2.4,0),radius:.13}
  const moved={a:p.a.clone().add(new Vector3(0,0,.2)),b:p.b.clone().add(new Vector3(0,0,.2)),radius:p.radius}
  const hit=sweepPlatform(new Vector3(0,2.4,-1.2),new Vector3(0,2.4,1.2),p,moved)!
  expect(hit.t).toBeCloseTo((1.2-p.radius-beachCourt.radius)/2.2,2)
  expect(hit.carry.z).toBeCloseTo(.2)
  expect(hit.point.z).toBeLessThan(0)
  expect(sweepPlatform(new Vector3(.8,2.4,-1.2),new Vector3(.8,2.4,1.2),p,p)).toBeUndefined()
})

it('checks the actual crossing plane and the physical antenna, allowing a return from beyond the sideline',()=>{
  const through=(x:number,y:number,nx=x)=>volleyballNet({x,y,z:1},{x:nx,y,z:-1})
  expect(through(0,2)?.kind).toBe('mesh')
  expect(through(0,2.38)?.kind).toBe('tape')
  expect(through(4,2.68)?.kind).toBe('antenna')
  expect(through(0,1)?.kind).toBe('under')
  expect(through(4.5,4,4.1)?.kind).toBe('outside')
  expect(through(4.8,4,2.5)).toBeUndefined()
  expect(through(0,2.54)).toBeUndefined()
})

it('lets the tape roll a ball across while the mesh absorbs or returns the ball',()=>{
  const ball=makeBall()
  const strike=(y:number,vy:number,vz:number)=>{
    const net=volleyballNet({x:0,y,z:1},{x:0,y,z:-1})!
    if(!('surface' in net)) throw Error('Expected physical contact')
    ball.position.set(net.x,net.y,net.z); ball.velocity.set(2,vy,vz)
    reboundVolleyballNet(ball,net)
    return ball.velocity.clone()
  }
  expect(strike(2,0,-13).z).toBeGreaterThan(0)
  expect(strike(2,0,-.8).length()).toBeLessThan(1.0)
  const lip=strike(2.46,-1,-13)
  expect(lip.z).toBeLessThan(0)
  expect(lip.y).toBeGreaterThan(0)
  ball.velocity.y=-8
  bounceVolleyball(ball)
  expect(ball.velocity.y).toBeCloseTo(8*.36)
  const ripple={x:0,y:2,age:0,strength:.8,direction:1}
  expect(tennisNetOffset(0,2,ripple,beachCourt.width,beachCourt.meshBottom)).toBeGreaterThan(.12)
  expect(tennisNetOffset(beachCourt.width,2,ripple,beachCourt.width,beachCourt.meshBottom)).toBe(0)
})

function measured(kind:VolleyballHit, normal:Vector3, power:number, spin=0) {
  const ball=makeBall()
  ball.velocity.set(0,-4,0)
  const forward=normal.clone().normalize()
  const surface=measuredVolleySurface(kind,forward,forward.clone().multiplyScalar(power),new Vector3(0,spin,0),new Vector3(),forward.clone())
  strikeVolleyball(ball,kind,surface)
  return ball
}

it.each(['receive','set'] as const)('sends the same %s forward, back or sideways according to the screen',kind=>{
  const front=measured(kind,new Vector3(0,.65,1),16)
  const repeat=measured(kind,new Vector3(0,.65,1),16)
  const back=measured(kind,new Vector3(0,.65,-1),16)
  const left=measured(kind,new Vector3(-.8,.7,0),16)
  const right=measured(kind,new Vector3(.8,.7,0),16)
  expect(front.velocity.toArray()).toEqual(repeat.velocity.toArray())
  expect(front.velocity.z).toBeGreaterThan(3)
  expect(back.velocity.z).toBeLessThan(-3)
  expect(left.velocity.x).toBeLessThan(-3)
  expect(right.velocity.x).toBeGreaterThan(3)
  const reach=(power:number)=>{
    const ball=measured(kind,new Vector3(0,.85,1),power)
    ball.position.set(0,1.82,-2)
    while(ball.position.y>beachCourt.radius&&ball.position.z<22)flyVolleyball(ball,1/120,0)
    return ball.position.z
  }
  expect(reach(2)).toBeLessThan(0)
  expect(reach(32)).toBeGreaterThan(0)
  expect(reach(64)).toBeGreaterThan(beachCourt.depth)
})

it('selects fingers or forearms on the same input and distinguishes a soft tip from a spike',()=>{
  const push=volleyballGesture(phonePose(flatPhone,0,new Vector3(0,4,3)))
  expect(volleyballIntent(push,1)).toBe('receive')
  expect(volleyballIntent(push,1.9)).toBe('set')
  const face=new Quaternion(0,0,1,0)
  const attack=(effort:number)=>volleyballGesture(phonePose(face,0,new Vector3(0,-effort,effort*1.6)))
  expect(volleyballIntent(attack(3),1.9)).toBe('tip')
  expect(volleyballIntent(attack(15),1.9)).toBe('spike')
  const line=measured('spike',new Vector3(0,-.18,1),38)
  const plain=measured('spike',new Vector3(.68,-.18,.74),38)
  const cross=measured('spike',new Vector3(.68,-.18,.74),38,8)
  const tip=measured('tip',new Vector3(0,.45,1),11)
  expect(Math.abs(line.velocity.x)).toBeLessThan(.02)
  expect(cross.velocity.x).toBeGreaterThan(8)
  expect(cross.spin.y-plain.spin.y).toBeGreaterThan(10)
  expect(tip.velocity.length()).toBeLessThan(line.velocity.length()*.5)
  expect(tip.velocity.y).toBeGreaterThan(line.velocity.y)
})

it('only exposes stands along the two longitudinal sides',()=>{
  expect(beachStands).toHaveLength(2)
  for (const [[x,z],[nx,nz]] of beachStands) {
    expect(x).toBe(nx)
    expect(z).toBe(-nz)
    expect(Math.abs(x)).toBeGreaterThan(beachCourt.width)
  }
})

it('keeps arm lengths across inferred contacts and assigns allies, rivals and two camera views',()=>{
  for(const kind of ['receive','set','spike','block'] as const)
    for(const hand of volleyballHands(kind,.13)) {
      expect(new Vector3().copy(hand.shoulder).distanceTo(hand.elbow)).toBeCloseTo(.338,7)
      expect(new Vector3().copy(hand.elbow).distanceTo(hand.wrist)).toBeCloseTo(.306,7)
    }
  for(const together of [true,false]){
    const match={...config,volleyballTogether:together,players:people.slice(0,2)}
    const g=createGame(match), frame=g.frame()
    expect(frame.entities.find(e=>e.faceKey===people[1].name)?.id).toBe('p'+volleyballSlot(1,together))
    expect(usesSplitVolleyball(match,match.players.map(p=>({id:p.id,connected:true})))).toBe(!together)
  }
  const frame=createGame(config).frame()
  expect(cameraShot('volleyball',frame,1.8,8,'p0').eye[2]).toBeGreaterThan(8)
  expect(cameraShot('volleyball',frame,1.8,8,'p1').eye[2]).toBeLessThan(-8)
})
