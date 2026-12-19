import { afterEach, expect, it, vi } from 'vitest'
import { Euler, Quaternion, Vector3 } from 'three'
import { createGame, volleyballSetWon, volleyballTouch } from '../src/games/volleyball'
import { beachCourt, beachStands, volleyballImpactPulse, volleyballSlot, volleyballTuning } from '../src/core/volleyball'
import type { GameConfig, GameEngine } from '../src/core/types'
import type { MotionPose } from '../src/motion/types'
import type { VolleyballFrame, VolleyballHit } from '../src/core/volleyball'
import { flatPhone, stringsToPhone } from '../src/motion/grip'
import { GripFusion } from '../src/motion/fusion'
import { readMotion } from '../src/controller/sensors'
import { readPacket } from '../src/net/wire'
import { tennisNetOffset } from '../src/render/tennisAppearance'
import { magnusAcceleration, makeBall } from '../src/games/ballPhysics'
import { beachBall, bounceVolleyball, flyVolleyball, measuredVolleySurface, reboundVolleyballNet, strikeVolleyball, sweepPlatform, virtualVolleySurface, volleyballNet, volleyballPower } from '../src/games/volleyballPhysics'
import { volleyballBody, volleyballFingertip, volleyballGesture, volleyballHands, volleyballIntent, volleyballPlatform } from '../src/motion/volleyballHands'
import { spikeWristCorrection } from '../src/motion/volleyballSpike'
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
  if(kind==='jumpServe') game.act(0,{kind:'jump',power:0,spin:0,aim:0})
  game.act(0,{kind:kind==='jumpServe'?'spike':kind,power:.66,spin:kind==='float'?0:.2,aim:0})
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
  game.act(0,{kind:'overhand',power:.74,aim:-.98,spin:.5})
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

// Convert a continuous movement back into inputs the mobile browser would see.
// The engine receives the packet emitted by the same calibration and filter as the controller.
function phoneSensors(fusion:GripFusion,q:Quaternion,time:number,acceleration:Vector3,hand:MotionPose['hand']) {
  const toDegrees=180/Math.PI
  const deviceAttitude=new Euler().setFromQuaternion(flatPhone.clone().invert().multiply(q),'ZXY')
  const orientation={alpha:deviceAttitude.z*toDegrees,beta:deviceAttitude.x*toDegrees,gamma:deviceAttitude.y*toDegrees}
  const linear=acceleration.clone().applyQuaternion(q.clone().invert())
  const event={acceleration:linear} as unknown as DeviceMotionEvent
  return fusion.update(readMotion(event,orientation,0,time,true),hand)
}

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
  let highest=0, prepared=false, backswing=0
  const phases=new Set<string>()
  for(let n=0;n<490;n++){
    const device=flatPhone.clone(), accel=new Vector3(), gyro=new Vector3()
    if(n>=72&&n<138) {
      device.slerp(new Quaternion(0,0,1,0),.9)
      accel.set(0,n<100?8:13,n<100?-9:4); gyro.x=-8
    }
    if(n>=swingAt-12){
      const facing=new Quaternion(0,0,1,0).premultiply(new Quaternion().setFromAxisAngle(axis,-open))
      device.slerp(facing,Math.min(1,(n-(swingAt-12))/10))
    }
    if(n>=swingAt&&n<swingAt+12){accel.set(0,-5,25);gyro.x=-7}
    if(n%2===0) game.track!(0,phonePose(device,n*1000/120,accel,gyro),n*1000/120)
    if(n===55) {
      expect(game.frame().volleyball?.inPlay).toBe(false)
      expect(game.frame().volleyball?.diagnostics[0].state).toBe('ground')
      game.act(0,{kind:'jump',power:0,spin:0,aim:0})
      expect(game.frame().volleyball?.diagnostics[0].jump).toMatchObject({kind:'serve',result:'accepted'})
    }
    game.step(1/120,n*1000/120)
    const frame=game.frame(), row=frame.volleyball!.diagnostics[0]
    highest=Math.max(highest,frame.entities[1].y)
    if (row.swingPhase) phases.add(row.swingPhase)
    if (n>=72&&n<swingAt) {
      expect(frame.volleyball?.impact).toBeUndefined()
      expect(row.surface?.active).not.toBe(true)
      prepared ||= row.gesture?.reason==='preparation'
      backswing=Math.min(backswing,frame.entities[1].hands![0].wrist.z)
    }
  }
  return {game,highest,prepared,backswing,phases}
}

it('allows a full preparation on the toss and requires deliberate forward contact during the jump',()=>{
  const good=jumpServe(160,.24), low=jumpServe(160,-.90)
  const late=jumpServe(222,.28), noSwing=jumpServe(1000,0)
  expect(good.prepared).toBe(true)
  expect(good.backswing).toBeLessThan(-.10)
  expect([...good.phases]).toEqual(['toss','takeoff','preparation','forward','contact','followThrough','landing'])
  expect(good.highest).toBeGreaterThan(.8)
  expect(good.game.frame().entities[1].y).toBe(0)
  expect(good.game.frame().volleyball?.impact?.kind).toBe('jumpServe')
  expect(good.game.frame().volleyball?.impact?.at.y).toBeGreaterThan(3.05)
  const impact=good.game.frame().volleyball!.impact!
  expect(impact.at.y-impact.center.y).toBeGreaterThanOrEqual(beachCourt.radius*.20)
  expect(good.game.frame().scores.map(s=>s.value)).toEqual(['1','0'])
  expect(low.game.frame().volleyball?.impact?.kind).toBe('jumpServe')
  expect(low.game.frame().scores.map(s=>s.value)).toEqual(['0','1'])
  expect(low.game.frame().volleyball?.impact?.outgoing).toEqual(low.game.frame().volleyball?.impact?.measuredOutgoing)
  for(const missed of [late,noSwing]){
    expect(missed.game.frame().volleyball?.impact).toBeUndefined()
    expect(missed.game.frame().scores.map(s=>s.value)).toEqual(['0','1'])
  }
})

it.each([[1.0,false],[1.3,true],[1.6,false]] as const)('receives a sustained upward gesture at height %s without a second touch (packet gap: %s)',(height,gap)=>{
  const game=createGame(config)
  game.act(0,{kind:'overhand',power:.6,aim:0,spin:0})
  let start=Infinity, receiver=-1, last=-1, touches=0, apex=0, contactTime=-1
  for(let n=0;n<560;n++){
    const frame=game.frame(), volley=frame.volleyball!, ball=frame.entities[0]
    if(receiver===-1 && volley.inPlay && frame.activePlayer%2===1 && volley.velocity.y<0 && ball.y<height){
      start=n; receiver=frame.activePlayer
    }
    if(frame.event?.id!==last && frame.event?.kind==='hit'){
      last=frame.event.id
      if(volley.impact?.player===receiver){ touches++; contactTime=n }
    }
    if(receiver>=0) apex=Math.max(apex,frame.entities[receiver+1].y)
    if(contactTime>=0 && n>contactTime+30) {
      expect(volley.diagnostics[receiver].gesture).toMatchObject({input:'lift',interpreted:'receive',result:'accepted'})
      expect(volley.impact?.outgoing.z).toBeLessThan(0)
      break
    }
    const time=n*1000/120
    if(gap && n===contactTime+1 && contactTime>=0) game.track!(receiver,null,time)
    for (const index of [1,3]) if(n%2===0 && !(gap && index===receiver && contactTime>=0 && n<=contactTime+16))
      game.track!(index,phonePose(flatPhone,time,new Vector3(0,index===receiver && n<start+80 ? 8 : 0,0)),time)
    game.step(1/120,time)
  }
  expect(touches).toBe(1)
  expect(apex).toBe(0)
  expect(game.frame().scores.map(s=>s.value)).toEqual(['0','0'])
})

it.each(['attack','crosscourt','block','raw right','raw left'] as const)('uses the jump button and sweeps a volleyball contact in %s context',mode=>{
  const attackMode=mode!=='block', raw=mode==='raw right'||mode==='raw left', crosscourt=mode==='crosscourt'||raw
  const hand=mode==='raw left'?'left':'right', handSign=hand==='right'?1:-1
  const fusion=new GripFusion(true)
  if (raw) for(let n=-60;n<=0;n++) phoneSensors(fusion,flatPhone,n*1000/60,new Vector3(),hand)
  const game=createGame(config)
  game.act(0,{kind:'overhand',power:.6,aim:0,spin:0})
  let prev=0, fired=-Infinity, receiver=-1, hits=0, setting=false
  let takeoff=Infinity, jumpPlayer=-1, swing=Infinity, accepted=false, airborne=0, spikeHeight=0, handAboveNet=0
  let woundUpInAir=false, spike:VolleyballFrame['impact'], magnusY=0, peakAboveHead=0, peakReach=0
  for(let n=0;n<1060;n++){
    const frame=game.frame(raw), volley=frame.volleyball!, ball=frame.entities[0]
    if(frame.event&&frame.event.id!==prev){
      prev=frame.event.id
      if(frame.event.kind==='score' && (spike || mode==='block')) break
      if(frame.event.kind==='hit'&&volley.impact!.player%2===1){
        hits++
        if(volley.impact!.kind==='spike') {
          spike=volley.impact
          magnusY=volley.magnus.y
          spikeHeight=frame.entities[1+spike!.player].y
        }
      }
    }
    if(volley.inPlay&&frame.activePlayer%2===1&&volley.velocity.y<0){
      if(receiver===-1&&ball.y<(attackMode?1.48:1.42)){fired=n;receiver=frame.activePlayer}
      else if(hits===1&&!setting&&receiver!==frame.activePlayer&&n>fired+43&&ball.y<(attackMode?2.10:1.90)){
        game.act(frame.activePlayer,{kind:'set',power:raw?.43:attackMode?.37:.27,aim:0,spin:attackMode?-.70:0}); setting=true
      }
    }
    if(jumpPlayer===-1&&hits>=1){
      const row=mode==='block'
        ? volley.diagnostics.find(d=>d.player%2===0&&d.role==='block'&&Math.abs(frame.entities[d.player+1].z)<2.05)
        : volley.diagnostics.find(d=>d.player%2===1&&d.role==='attack'&&hits===2&&Math.abs(frame.entities[d.player+1].z)<3.15)
      if(row&&(mode==='block'||ball.y>2.25&&volley.velocity.y<3)){takeoff=n;jumpPlayer=row.player}
    }
    if(jumpPlayer!==-1){
      const row=volley.diagnostics[jumpPlayer], y=frame.entities[jumpPlayer+1].y
      if(n===takeoff+5) {
        expect(row.state).toBe('ground')
        expect(row.jump).toBeUndefined()
        game.act(jumpPlayer,{kind:'jump',power:0,spin:0,aim:0})
        if(mode==='block') game.track!(jumpPlayer,null,n*1000/120)
      }
      accepted ||= row.jump?.result==='accepted' && row.jump.kind===(attackMode?'attack':'block')
      airborne=Math.max(airborne,y)
      handAboveNet=Math.max(handAboveNet,row.handAboveNet)
      if (row.arm && y>.1) {
        peakAboveHead=Math.max(peakAboveHead,row.arm.heightAboveHead)
        peakReach=Math.max(peakReach,row.arm.reach)
      }
      if(attackMode&&y>.1&&n<swing&&row.gesture?.reason==='preparation') {
        expect(row.surface?.active).not.toBe(true)
        woundUpInAir=true
      }
      if(attackMode&&hits===2&&swing===Infinity&&y>(crosscourt?1.20:1.27)&&volley.velocity.y<1.6&&ball.y<3.78) swing=n
    }
    const time=n*1000/120
    const windupBegun=raw&&jumpPlayer>=0&&n>=takeoff
    if (raw && !windupBegun && n%2===0) phoneSensors(fusion,flatPhone,time,new Vector3(),hand)
    for(let i=0;i<4;i++) if(n%2===0){
      const up=i===jumpPlayer&&n>=takeoff&&n<takeoff+(attackMode?33:14)
      const hit=i===jumpPlayer&&n>=swing&&n<swing+15
      const push=i===receiver&&n<fired+15
      const attack=i===jumpPlayer && n>=swing
      if (windupBegun && i===jumpPlayer) {
        const lift=Math.min(1,(n-takeoff)/17), extend=Math.min(1,Math.max(0,(n-swing+9)/12))
        const twist=handSign*1.5
        const roll=new Vector3(0,0,1), yaw=new Vector3(0,1,0)
        const preparation=flatPhone.clone().premultiply(new Quaternion().setFromAxisAngle(axis,.53*lift))
          .multiply(new Quaternion().setFromAxisAngle(roll,twist*.61*lift))
        const face=new Quaternion().setFromAxisAngle(roll,twist)
          .premultiply(new Quaternion().setFromAxisAngle(axis,.25))
          .premultiply(new Quaternion().setFromAxisAngle(yaw,.34*handSign))
        const drive=hit ? Math.max(0,Math.sin((n-swing+3)*Math.PI/18)) : 0
        const accel=hit ? new Vector3(0,-6*drive,24*drive) : up ? new Vector3(0,8,-4) : new Vector3()
        const sample=phoneSensors(fusion,preparation.slerp(face,extend),time,accel,hand)
        const packet=sample&&readPacket(JSON.stringify({t:'pose',run:1,seq:n,pose:sample}))
        expect(packet?.t).toBe('pose')
        if (packet && packet.t==='pose') game.track!(i,packet.pose,time)
        continue
      }
      const phone=attack ? (crosscourt ? new Quaternion() : new Quaternion(0,0,1,0))
        .premultiply(new Quaternion().setFromAxisAngle(axis,crosscourt?.02:.17))
        .premultiply(new Quaternion().setFromAxisAngle(new Vector3(0,1,0),crosscourt?.40:0)) : flatPhone.clone()
      if(i%2!==0&&!up&&!attack&&(i!==jumpPlayer||n<takeoff)) phone.premultiply(new Quaternion().setFromAxisAngle(axis,setting?.61:.50))
      const accel=hit?new Vector3(0,-6,crosscourt?25:18):up?new Vector3(0,8,-4):push?new Vector3(0,8,6):new Vector3()
      const gyro=hit?new Vector3(0,0,-12):push?new Vector3(0,0,-(attackMode?8:6)*.42):new Vector3()
      game.track!(i,phonePose(phone,time,accel,gyro,raw&&i%2===1?hand:'right'),time)
    }
    game.step(1/120,time)
  }
  expect(accepted).toBe(true)
  expect(airborne).toBeCloseTo(volleyballTuning.jumpHeight[attackMode?'attack':'block'],2)
  expect(handAboveNet).toBeGreaterThan(attackMode?.85:.55)
  if(attackMode) {
    expect(woundUpInAir).toBe(true)
    expect(spikeHeight).toBeGreaterThan(1.20)
    expect(spike?.at.y).toBeGreaterThan(beachCourt.net+.85)
    expect(spike?.outgoing.y).toBeLessThan(0)
    expect(spike?.outgoing.z).toBeGreaterThan(14)
    expect(game.frame().scores.reduce((total,row)=>total+Number(row.value),0)).toBe(1)
    if(mode==='crosscourt') expect(game.frame().scores.map(s=>s.value)).toEqual(['0','1'])
    if (crosscourt) {
      expect(spike!.at.y-spike!.center.y).toBeGreaterThan(.10)
      expect(spike!.outgoing.x*handSign).toBeGreaterThan(raw?2.5:4)
      expect(spike!.spinChange.x).toBeGreaterThan(18)
      expect(magnusY).toBeLessThan(-2)
      expect(spike!.assistance).toBeLessThanOrEqual(spikeWristCorrection)
      expect(game.drainVolleyballContacts!().filter(event=>event.player===spike!.player).at(-1)?.pulse).toBe(spike!.pulse)
      if (raw) {
        const {arm,at,center}=spike!
        // A diagonal extension meets the lower set out in front. The full
        // vertical reach is checked separately with the arm fully extended.
        expect(peakAboveHead).toBeGreaterThan(.40)
        expect(peakReach).toBeGreaterThan(.77)
        expect(arm.reach).toBeLessThanOrEqual(volleyballBody.maxPalmReach)
        // The pad meets the higher part of the ball while the palm itself
        // remains above the point of impact, even on an assisted brush.
        expect(arm.palm.y-at.y).toBeGreaterThan(.01)
        expect(arm.horizontalReach).toBeGreaterThan(.23)
        expect(at.z).toBeLessThan(center.z)
      }
    }
  }
})

it('preserves the phone normal while allowing full anatomical extension in every direction',()=>{
  const knownNormal=new Vector3(0,0,1)
  const max=volleyballBody.maxPalmReach
  for (const direction of [[0,1,0],[0,-1,0],[1,0,0],[-1,0,0],[0,0,1],[0,0,-1],[1,1,1]]) {
    const ray=new Vector3(...direction).normalize()
    const sample={...phonePose(new Quaternion()),displacement:ray.clone().multiplyScalar(.18)}
    const [arm]=volleyballHands('ready',0,sample)
    const wrist=new Vector3().copy(arm.wrist).sub(arm.shoulder)
    expect(wrist.dot(ray)).toBeCloseTo(volleyballBody.links[0]+volleyballBody.links[1]-.008,7)
    expect(volleyballFingertip(arm).distanceTo(arm.shoulder)).toBeLessThanOrEqual(max+1e-8)
  }
  for (const roll of [-1.6,0,1.6,Math.PI]) {
    const q=new Quaternion().setFromAxisAngle(knownNormal,roll)
    const [arm]=volleyballHands('spike',0,phonePose(q),-.15,.20,undefined,1,1)
    expect(volleyballFingertip(arm).y-volleyballBody.stature).toBeGreaterThan(.50)
    expect(new Vector3(0,0,1).applyQuaternion(new Quaternion().copy(arm.rotation)).distanceTo(knownNormal)).toBeLessThan(1e-7)
  }
})

it.each([-1,1])('hits the upper surface with the reachable hand capsule and no margin (side %i)',sign=>{
  const hands=volleyballHands('spike',0,phonePose(new Quaternion()),0,.16,undefined,1,1)
  const palm=volleyballPlatform('spike',hands,'right',1)
  const ball=makeBall()
  ball.position.set(0,3.20,-sign*1.35)
  const pivot=palm.pivot!
  const rootY=3.40-palm.a.y
  expect(rootY).toBeLessThan(volleyballTuning.jumpHeight.attack)
  const handAt=(depth:number)=>{
    const world=(v:Vector3)=>new Vector3(sign*(v.x-pivot.x),v.y+rootY,
      ball.position.z+sign*(v.z-pivot.z-depth))
    return {a:world(palm.a),b:world(palm.b),pivot:world(pivot),radius:palm.radius}
  }
  const hit=sweepPlatform(ball.position,ball.position,handAt(.61),handAt(.10))
  expect(hit?.assistance).toBe(0)
  expect(hit!.point.distanceTo(ball.position)).toBeCloseTo(beachCourt.radius,7)
  expect(hit!.point.y-ball.position.y).toBeGreaterThan(.13)
  const face=new Vector3(0,-.10,sign).normalize()
  strikeVolleyball(ball,'spike',measuredVolleySurface('spike',face,new Vector3(0,-4,25*sign),
    new Vector3(0,0,0),new Vector3(0,0,1.8*sign),hit!.radial,hit!.lever))
  expect(ball.spin.x*sign).toBeGreaterThan(10)
  expect(magnusAcceleration(ball,beachBall,new Vector3()).y).toBeLessThan(-2)
})

it('derives short non-repeating pulses from physical impacts and ignores a jump without contact',()=>{
  expect([0,2,3,5,8,30].map(volleyballImpactPulse)).toEqual([10,14,19,24,28,28])
  const game=createGame(config)
  game.act(0,{kind:'jump',power:0,aim:0,spin:0})
  run(game,210)
  expect(game.drainVolleyballContacts!()).toEqual([])
  for (const power of [.3,.86]) {
    const serve=createGame(config)
    serve.act(0,{kind:'overhand',power,aim:0,spin:0})
    run(serve,110)
    const impact=serve.frame().volleyball!.impact
    expect(impact?.pulse).toBe(volleyballImpactPulse(impact!.impulse))
    expect(serve.drainVolleyballContacts!()).toEqual([{player:0,pulse:impact!.pulse}])
    expect(serve.drainVolleyballContacts!()).toEqual([])
  }
})

it('retimes the entire ball arc and bounce by 0.9 without shortening its path',()=>{
  const fast=makeBall(), slow=makeBall()
  for (const ball of [fast,slow]) {
    ball.position.set(0,1.8,0)
    ball.velocity.set(2,5,-12)
    ball.spin.set(12,2,-4)
  }
  function runToBounce(ball:ReturnType<typeof makeBall>,step:number,rate:number) {
    let time=0
    while(ball.position.y>beachCourt.radius) {
      time+=step
      flyVolleyball(ball,step,time,true,rate)
    }
    bounceVolleyball(ball)
    return time
  }
  const first=runToBounce(fast,1/120,1), second=runToBounce(slow,1/108,volleyballTuning.ballSpeed)
  expect(second/first).toBeCloseTo(1/.9,8)
  expect(slow.position.distanceTo(fast.position)).toBeLessThan(1e-8)
  expect(slow.velocity.distanceTo(fast.velocity)).toBeLessThan(1e-8)
  expect(slow.spin.distanceTo(fast.spin)).toBeLessThan(1e-8)
})

it.each(['first touch','second touch','standing attack'] as const)('uses measured contacts to cross the net on the %s',scenario=>{
  const game=createGame(config)
  game.act(0,{kind:'overhand',power:.6,aim:0,spin:0})
  const hits:VolleyballHit[]=[]
  let event=0, fired=-Infinity, player=-1, swings=0, crossed=false, attackerHeight=0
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
    const early=player===-1 && ball.y<(scenario==='first touch'?1.63:1.41)
    const followup=hits.length===1 && player!==frame.activePlayer && n>fired+43 && ball.y<2.22
    if(volley.inPlay && frame.activePlayer%2===1 && volley.velocity.y<0 && (early||followup)){
      fired=n; player=frame.activePlayer; swings++
    }
    const second=swings===2, attack=second&&scenario==='standing attack'
    const turn=new Quaternion().setFromAxisAngle(axis,attack?-.52:second?.43:.50)
    const device=(attack?new Quaternion(0,0,1,0):flatPhone.clone()).premultiply(turn)
    const power=second?(attack?23:13):scenario==='first touch'?27:5
    const time=n*1000/120
    for (const index of [1,3]) {
      const push=index===player && n<fired+15
      const lift=second?(attack?-5:6):scenario==='first touch'?4.7:8
      const accel=push?new Vector3(0,lift,power):new Vector3()
      const gyro=push?new Vector3(0,0,-(second?35:power)*.42):new Vector3()
      if(n%2===0) game.track!(index,phonePose(device,time,accel,gyro),time)
    }
    game.step(1/120,time)
  }
  expect(crossed,JSON.stringify({hits,swings,impact:game.frame().volleyball?.impact})).toBe(true)
  expect(hits).toEqual(scenario==='first touch'?['set']:scenario==='second touch'?['receive','set']:['receive','spike'])
  expect(attackerHeight).toBe(0)
  if(scenario!=='standing attack') expect(game.frame().scores.map(s=>s.value)).toEqual(['0','1'])
})

it('completes team receive–set–spike sequences, blocks and wins physically with AI',()=>{
  let seed=5
  vi.spyOn(Math,'random').mockImplementation(()=>(seed=Math.imul(seed,1664525)+1013904223>>>0)/4294967296)
  const game=createGame({...config,players:[]})
  const hits:string[]=[]
  const legalSpikes=new Set<number>()
  let event=-1, firstReceive=-1, sequence=false, blockedSpike=false
  for(let i=0;i<120*220;i++){
    game.step(1/120)
    const frame=game.frame(), hit=frame.volleyball!.impact
    if (frame.event?.id!==event && frame.event?.kind==='hit' && hit) {
      event=frame.event.id
      hits.push(hit.kind)
      if(hit.kind==='receive') firstReceive=hit.player
      if(hit.kind==='set'&&hits.at(-2)==='receive') expect(hit.player).toBe((firstReceive+2)%4)
      if(hit.kind==='spike') {
        const trace=game.frame(true).volleyball!.diagnostics[hit.player].attack!
        expect(trace.activeAt).toBeDefined()
        expect(trace.trace[0].active).toBe(false)
        expect(trace.trace.some(sample=>sample.active)).toBe(true)
        expect(hit.arm.reach).toBeLessThanOrEqual(volleyballBody.maxPalmReach)
        expect(hit.arm.jumpHeight).toBeLessThan(volleyballTuning.jumpHeight.attack+.005)
        sequence ||= hits.slice(-3).join('/')==='receive/set/spike'
        const volley=frame.volleyball!, shot=makeBall()
        const rate=volleyballTuning.ballSpeed
        shot.position.copy(frame.entities[0])
        shot.velocity.copy(volley.velocity).divideScalar(rate)
        shot.spin.copy(volley.spin).divideScalar(rate)
        const previous=new Vector3()
        let netContact=false
        while (shot.position.y>beachCourt.radius && Math.abs(shot.position.z)<beachCourt.depth+1) {
          previous.copy(shot.position)
          flyVolleyball(shot,1/120,0,false)
          if (volleyballNet(previous,shot.position)) { netContact=true; break }
        }
        const side=hit.player%2
        if (!netContact && hit.at.y>hit.center.y && hit.outgoing.y<0 && volley.magnus.y<0 && Math.abs(shot.position.x)<=beachCourt.width &&
          shot.position.z*(side===0?-1:1)>0 && Math.abs(shot.position.z)<=beachCourt.depth)
          legalSpikes.add(side)
      }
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
  expect([...legalSpikes].sort()).toEqual([0,1])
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
  expect(through(beachCourt.width,2.68)?.kind).toBe('antenna')
  expect(through(0,1)?.kind).toBe('under')
  expect(through(beachCourt.width+.5,4,beachCourt.width+.1)?.kind).toBe('outside')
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
  const surface=measuredVolleySurface(kind,forward,forward.clone().multiplyScalar(power),new Vector3(0,spin,0),new Vector3(),forward.clone(),new Vector3(0,.08,.19))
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
  const cross=measured('spike',new Vector3(.68,-.18,.74),38,12)
  const tip=measured('tip',new Vector3(0,.45,1),11)
  expect(Math.abs(line.velocity.x)).toBeLessThan(.02)
  expect(cross.velocity.x).toBeGreaterThan(8)
  expect(Math.abs(cross.spin.y-plain.spin.y)).toBeGreaterThan(4)
  expect(tip.velocity.length()).toBeLessThan(line.velocity.length()*.5)
  expect(tip.velocity.y).toBeGreaterThan(line.velocity.y)
})

it.each([-1,1])('makes a powerful brushed ball clear the net and land earlier than its flat equivalent (side %i)',sign=>{
  const getBall=(height:number)=>{
    const ball=makeBall()
    ball.position.set(0,3.28,-sign*1.48)
    const face=new Vector3(0,-.10,sign).normalize()
    const radial=height===0 ? face : new Vector3(0,-height,sign).normalize()
    const acceleration=height===0 ? face.clone().multiplyScalar(33) : new Vector3(0,0,24*sign)
    const surface=measuredVolleySurface('spike',face,acceleration,new Vector3(-Math.sign(height)*10*sign,0,0),
      new Vector3(),radial,new Vector3(0,.12,.10*sign))
    strikeVolleyball(ball,'spike',surface)
    return ball
  }
  const flat=getBall(0), top=getBall(.62), back=getBall(-.62)
  expect(flat.spin.length()).toBeLessThan(1)
  expect(top.spin.x*sign).toBeGreaterThan(15)
  expect(back.spin.x*sign).toBeLessThan(-15)
  // Give all three simulations exactly the same launch velocity to isolate Magnus lift.
  flat.velocity.copy(top.velocity)
  back.velocity.copy(top.velocity)
  const launch=top.velocity.clone()
  expect(launch.z*sign).toBeGreaterThan(16)
  expect(launch.y).toBeGreaterThan(-2.6)
  expect(magnusAcceleration(top,beachBall,new Vector3()).y).toBeLessThan(-4)
  expect(magnusAcceleration(back,beachBall,new Vector3()).y).toBeGreaterThan(4)
  expect(magnusAcceleration(flat,beachBall,new Vector3()).length()).toBeLessThan(1e-8)
  const plot=(ball:ReturnType<typeof makeBall>)=>{
    let elapsed=0, clearance=0
    const previous=new Vector3()
    while(ball.position.y>beachCourt.radius && elapsed<4) {
      previous.copy(ball.position)
      flyVolleyball(ball,1/120,0)
      expect(volleyballNet(previous,ball.position)).toBeUndefined()
      if(previous.z*sign<0 && ball.position.z*sign>=0) clearance=ball.position.y-beachCourt.net
      elapsed+=1/120
    }
    expect(clearance).toBeGreaterThan(beachCourt.radius)
    return ball.position.z*sign
  }
  const topped=plot(top), unspun=plot(flat), underspun=plot(back)
  expect(topped).toBeGreaterThan(0)
  expect(topped).toBeLessThan(beachCourt.depth)
  expect(unspun).toBeGreaterThan(beachCourt.depth)
  expect(unspun-topped).toBeGreaterThan(1.25)
  expect(underspun).toBeGreaterThan(unspun)
})

it('changes angular momentum with off-centre contact and preserves incoming spin under a centred strike',()=>{
  const sample=(offset:number,wrist:number,incoming:number)=>{
    const ball=makeBall(), face=new Vector3(0,0,1)
    ball.spin.set(incoming,0,0)
    const surface=measuredVolleySurface('spike',face,new Vector3(0,0,30),new Vector3(0,wrist,0),
      new Vector3(),new Vector3(offset,0,1).normalize(),new Vector3(0,.09,.16))
    strikeVolleyball(ball,'spike',surface)
    return ball
  }
  expect(sample(.65,0,0).spin.y).toBeGreaterThan(10)
  expect(sample(-.65,0,0).spin.y).toBeLessThan(-10)
  expect(sample(0,12,0).spin.y).not.toBeCloseTo(sample(0,0,0).spin.y)
  expect(sample(0,0,18).spin.x).toBeGreaterThan(4)
})

it.each([-1,1])('gives a centred virtual brush the intended Magnus direction for side %i',forward=>{
  const forces=[.65,0,-.65].map(spin=>{
    const ball=makeBall()
    const radial=new Vector3(0,0,-forward)
    strikeVolleyball(ball,'spike',virtualVolleySurface('spike',.72,0,spin,forward,radial,new Vector3(),undefined,0))
    expect(ball.velocity.z*-forward).toBeGreaterThan(14)
    return magnusAcceleration(ball,beachBall,new Vector3()).y
  })
  expect(forces[0]).toBeLessThan(-2)
  expect(forces[1]).toBeCloseTo(0)
  expect(forces[2]).toBeGreaterThan(2)
})

it.each(Object.keys(volleyballPower) as VolleyballHit[])('retains weak %s hits and progressively saturates strong ones',kind=>{
  const [knee,limit]=volleyballPower[kind]
  const hit=(power:number)=>{
    const ball=makeBall()
    const direction=new Vector3(.3,.15,1).normalize()
    const speeds=strikeVolleyball(ball,kind,{normal:direction,radial:direction,angular:new Vector3(),
      velocity:direction.clone().multiplyScalar(power)})
    expect(ball.velocity.length()).toBeCloseTo(speeds.limited,7)
    expect(ball.velocity.clone().normalize().dot(direction)).toBeCloseTo(1,7)
    return speeds
  }
  const easy=hit(4), strong=hit(35), extreme=hit(160)
  expect(easy.limited).toBe(easy.raw)
  expect(easy.limited).toBeLessThan(knee)
  expect(strong.limited).toBeGreaterThan(easy.limited)
  expect(extreme.raw).toBeGreaterThan(limit)
  expect(extreme.limited).toBeGreaterThan(strong.limited)
  expect(extreme.limited).toBeLessThanOrEqual(limit)
  expect(extreme.limited/extreme.raw).toBeLessThan(strong.limited/strong.raw)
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
      expect(new Vector3().copy(hand.shoulder).distanceTo(hand.elbow)).toBeCloseTo(volleyballBody.links[0],7)
      expect(new Vector3().copy(hand.elbow).distanceTo(hand.wrist)).toBeCloseTo(volleyballBody.links[1],7)
      expect(new Vector3().copy(hand.shoulder).distanceTo(hand.center)).toBeLessThanOrEqual(volleyballBody.maxPalmReach+1e-8)
    }
  const block=volleyballHands('block',0)
  expect(block[0].center.y).toBeGreaterThan(2.08)
  expect(block[1].center.y).toBeGreaterThan(2.08)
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

it.each([30,60,120])('accepts a gradual pass once and rejects drift at %i Hz',hz=>{
  function receive(peak:number){
    const game=createGame(config)
    game.act(0,{kind:'overhand',power:.6,aim:0,spin:0})
    let receiver=-1,start=Infinity,previous=-1
    const hits:number[]=[]
    for(let n=0;n<460;n++){
      const frame=game.frame(),volley=frame.volleyball!
      if(receiver===-1 && volley.inPlay && frame.activePlayer%2===1 && volley.velocity.y<0 && frame.entities[0].y<2.30){
        receiver=frame.activePlayer
        start=n
      }
      if(frame.event?.id!==previous && frame.event?.kind==='hit'){
        previous=frame.event.id
        if(volley.impact?.player===receiver)hits.push(volley.impact.outgoing.y)
      }
      const t=n*1000/120
      if(n%(120/hz)===0)for(const player of [1,3]){
        const up=player===receiver?peak*Math.min(1,(n-start)/14):0
        game.track!(player,phonePose(flatPhone,t,new Vector3(0,up,0)),t)
      }
      game.step(1/120,t)
    }
    return hits
  }
  expect(receive(0)).toEqual([])
  expect(receive(.45)).toEqual([])
  const soft=receive(2),fast=receive(9)
  expect(soft).toHaveLength(1)
  expect(fast).toHaveLength(1)
  expect(soft[0]).toBeGreaterThan(0)
  expect(fast[0]).toBeGreaterThan(soft[0])
})
