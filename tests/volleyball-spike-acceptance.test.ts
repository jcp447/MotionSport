import { mkdirSync, writeFileSync } from 'node:fs'
import { dirname } from 'node:path'
import process from 'node:process'
import { afterEach, expect, it, vi } from 'vitest'
import { Euler, Quaternion, Vector3 } from 'three'
import { readMotion } from '../src/controller/sensors'
import { beachCourt, volleyballTuning, type VolleyballFrame } from '../src/core/volleyball'
import type { GameConfig } from '../src/core/types'
import { createGame } from '../src/games/volleyball'
import * as physics from '../src/games/ballPhysics'
import { flyVolleyball, volleyballNet, volleyballPower } from '../src/games/volleyballPhysics'
import { guideAirAttack } from '../src/games/volleyballAttack'
import { GripFusion } from '../src/motion/fusion'
import { flatPhone, stringsToPhone } from '../src/motion/grip'
import type { MotionPose, Vec3 } from '../src/motion/types'
import { volleyballBlockGrip, volleyballBody, volleyballGesture } from '../src/motion/volleyballHands'
import { PoseInbox, readPacket } from '../src/net/wire'
import { solveTennisLegs, TennisLocomotion } from '../src/render/tennisLocomotion'

const config:GameConfig={sport:'volleyball',difficulty:'normal',mode:'quick',doubles:false,volleyballPoints:5,
  players:Array.from({length:4},(_,i)=>({id:'h'+i,name:'Human '+i,color:'#aad351'}))}
const dt=1/120
const degrees=180/Math.PI
const X=new Vector3(1,0,0), Y=new Vector3(0,1,0), Z=new Vector3(0,0,1)
const angles=[
  ['front',0,-2.8],['back',0,2.8],['left',2.8,0],['right',-2.8,0],
  ['front-left',2.0,-2.0],['back-right',-2.0,2.0],
] as const
const heights=[3.09,3.35,3.59]
const timings=[-8,-2,3,9] // fixed offset from frame 77 of the set, at 120 Hz
const energies=[13,26]
// Eligibility is fixed before the engine runs. Every valid row uses the same
// legal receive, set and jump, a deliberate phone swing and a set through
// the attack lane near the jump apex. A lost contact never changes eligibility.
const spikeAttempts=angles.flatMap(([arrival,vx,vz],a)=>heights.flatMap((height,h)=>
  timings.flatMap((timing,t)=>energies.map((strength,e)=>({
    arrival,vx,vz,height,timing,strength,valid:true,
    x:[-1.54,-2.19,-.84][(a+h+t)%3], z:[-2.55,-3.04,-2.31][(h+t)%3],
    yaw:[-.32,-.13,0,.25,.38][(a+h+t+e)%5], pitch:[.09,.20,.31][(a+t+e)%3],
    roll:[-.9,-.35,.4,.92][(a+h+t)%4], gyro:(a+h+t+e)%2===0, hand:(a+h+t)%2===0?'right' as const:'left' as const,
    frameStride:(a+2*h+t+e)%5===0?4:2,
  })))))
type Attempt=typeof spikeAttempts[number]&{gentle?:true; grip?:'landscape'|'portrait'; brush?:boolean}
const attempts:Attempt[]=[...spikeAttempts,...spikeAttempts.filter((_,i)=>i%12===7)
  .map(row=>({...row,strength:4.8,gentle:true as const}))]

function simulatePhone(trial:Attempt,sign=1) {
  const filter=new GripFusion(true)
  const inbox=new PoseInbox()
  let previous:Quaternion|undefined
  let before=-Infinity, seq=0
  return (phone:Quaternion,now:number,acceleration:Vector3) => {
    const attitude=flatPhone.clone().invert().multiply(phone)
    const euler=new Euler().setFromQuaternion(attitude,'ZXY')
    const orientation={alpha:euler.z*degrees,beta:euler.x*degrees,gamma:euler.y*degrees}
    const inverse=phone.clone().invert()
    const linear=acceleration.clone().applyQuaternion(inverse)
    const total=new Vector3(0,9.81,0).applyQuaternion(inverse).add(linear)
    const rotation=new Vector3()
    if (previous && now>before) {
      const delta=previous.clone().invert().multiply(attitude)
      rotation.set(delta.x,delta.y,delta.z)
      const length=rotation.length()
      if (length>1e-8) rotation.multiplyScalar(2*Math.atan2(length,Math.abs(delta.w))*degrees*1000/(length*(now-before))*(delta.w<0?-1:1))
    }
    previous=attitude
    before=now
    const event={acceleration:linear.multiplyScalar(sign),accelerationIncludingGravity:total.multiplyScalar(sign),
      rotationRate:trial.gyro?{alpha:rotation.x,beta:rotation.y,gamma:rotation.z}:null} as unknown as DeviceMotionEvent
    const pose=filter.update(readMotion(event,orientation,trial.grip==='landscape'?90:0,now,true),trial.hand)
    if (!pose || now<0) return
    const packet=readPacket(JSON.stringify({t:'pose',run:1,seq:++seq,pose}))
    if(packet?.t==='pose' && inbox.accept(packet.seq,packet.pose,now+9)) return packet.pose
  }
}

function deliveredSet(ball:physics.CourtBall,trial:Attempt,side:0|1) {
  const facing=side===1 ? 1 : -1
  const path=physics.makeBall()
  path.velocity.set(facing*trial.vx,5.6,facing*trial.vz)
  for(let n=0;n<102;n++) flyVolleyball(path,dt,0,false)
  ball.position.set(facing*trial.x-path.position.x,trial.height-path.position.y,facing*trial.z-path.position.z)
  ball.velocity.set(facing*trial.vx,5.6,facing*trial.vz)
  ball.spin.setScalar(0)
}

function face(pitch:number,yaw:number,roll=0) {
  return new Quaternion().setFromAxisAngle(Z,roll).premultiply(new Quaternion().setFromAxisAngle(X,pitch))
    .premultiply(new Quaternion().setFromAxisAngle(Y,yaw))
}

function attempt(trial:Attempt,side:0|1=1,cpuTeammate=false,touch:2|3=3,early=false,sign=1) {
  const matchBall=physics.makeBall()
  const spy=vi.spyOn(physics,'makeBall').mockReturnValueOnce(matchBall)
  const game=createGame(cpuTeammate ? {...config,players:config.players.slice(0,2)} : config)
  spy.mockRestore()
  const serve={kind:'overhand',power:.6,aim:0,spin:0} as const
  game.act(0,cpuTeammate ? {...serve,power:.53+trial.strength*.008,aim:(trial.yaw+.20)*.4} : serve)
  if (side===0) {
    // Give the other side the first serve so the mirrored set comes from
    // a real receive and teammate touch on this half of the court too.
    let endedOpeningServe=false
    for(let i=0;i<420;i++){
      game.step(dt)
      const state=game.frame()
      if (!endedOpeningServe && state.event?.kind==='hit') {
        endedOpeningServe=true
        matchBall.position.set(beachCourt.width+1,beachCourt.radius+.01,5)
        matchBall.velocity.set(0,-4,0)
      }
      if (state.status.en.startsWith('Serve ·') && state.activePlayer%2===1) {
        game.act(state.activePlayer,serve)
        break
      }
    }
  }
  const phone=simulatePhone(trial,sign)
  for(let frame=-120;frame<0;frame+=trial.frameStride) phone(flatPhone,frame*1000/120,new Vector3())
  let event=0, receiver=-1, beginReceive=Infinity, touches=0, set=false, setAt=Infinity, attacker=-1
  let pressedAt=Infinity, acceptedAt=Infinity, impact:VolleyballFrame['impact'], magnus:Vec3|undefined, minimumHand=Infinity, limbError=0
  let spacingAtImpact:number|undefined, heightAboveHead:number|undefined, spacingAtSwing:number|undefined, armed=false, jump=false, attempted=false, miss='', pulses=0, contactTime=Infinity, hitCount=0
  let initialHand:Vec3|undefined, finishingHand:Vec3|undefined, settledHand:Vec3|undefined, initialWristBehind=0, playerAtSwing:Vec3|undefined
  let finalScore:string[]=[], pointCall:string|undefined, finishingKneeHeight:number|undefined
  let flightResult:ReturnType<typeof unopposedFlight>|undefined, actualTouch:number|undefined, jumpReason:string|undefined
  const gait=new TennisLocomotion()
  const trajectory:Vec3[]=[]
  for(let frame=0;frame<(cpuTeammate?1100:770);frame++){
    const snapshot=game.frame(frame>=setAt), data=snapshot.volleyball!, ball=snapshot.entities[0]
    if (snapshot.event?.kind==='hit' && snapshot.event.id!==event) {
      event=snapshot.event.id
      const hit=data.impact!
      if (hit.player%2===side) touches++
      if (touch===2 && touches===1 && hit.kind==='receive') {
        setAt=frame
        deliveredSet(matchBall,trial,side)
      }
      if (hit.kind==='set' && hit.player%2===side) {
        setAt=frame
        if (!cpuTeammate) deliveredSet(matchBall,trial,side)
      }
      if (hit.player===attacker && (hit.kind==='spike'||hit.kind==='tip')) {
        impact=hit;magnus=data.magnus;contactTime=frame;hitCount++
        actualTouch=touches
        if (trial.grip) flightResult=unopposedFlight(hit,data.spin,side)
        const root=snapshot.entities[attacker+1]
        spacingAtImpact=(root.z-hit.center.z)*(side===0?1:-1)
        heightAboveHead=hit.at.y-root.y-volleyballBody.stature
      }
    }
    const receiving=(cpuTeammate?snapshot.activePlayer===1:snapshot.activePlayer%2===side)&&data.inPlay&&data.velocity.y<0
    if (receiving && receiver===-1 && ball.y<1.48) {beginReceive=frame;receiver=snapshot.activePlayer}
    if (touch===3 && !cpuTeammate && receiving && touches===1 && receiver!==snapshot.activePlayer && !set && ball.y<2.10 && frame>beginReceive+43) {
      game.act(snapshot.activePlayer,{kind:'set',power:.34,aim:0,spin:-.70});set=true
    }
    if (frame>=setAt+(early?17:cpuTeammate?50:23) && attacker<0 && snapshot.activePlayer%2===side &&
      (early || data.diagnostics[snapshot.activePlayer]?.role==='attack')) {
      game.drainVolleyballContacts!()
      attacker=snapshot.activePlayer;pressedAt=frame
      game.act(attacker,{kind:'jump',power:0,aim:0,spin:0})
    }
    const onset=(early?acceptedAt+63:cpuTeammate?pressedAt+57:setAt+77)+trial.timing
    if (attacker>=0) {
      const row=data.diagnostics[attacker], root=snapshot.entities[attacker+1]
      const arm=root.hands?.[trial.hand==='right'?0:1]
      gait.update(root,dt,!!root.airborne||(root.crouch??0)>.09)
      if (arm) {
        const shoulder=new Vector3().copy(arm.shoulder), elbow=new Vector3().copy(arm.elbow), wrist=new Vector3().copy(arm.wrist)
        limbError=Math.max(limbError,Math.abs(shoulder.distanceTo(elbow)-.365),Math.abs(elbow.distanceTo(wrist)-.335))
        if (frame<onset && shoulder.z-wrist.z>initialWristBehind) {
          initialHand={x:arm.center.x,y:arm.center.y,z:arm.center.z}
          initialWristBehind=shoulder.z-wrist.z
        }
        if (frame>contactTime && frame<contactTime+47 && arm.center.y<minimumHand) {
          minimumHand=arm.center.y;finishingHand={x:arm.center.x,y:arm.center.y,z:arm.center.z}
          finishingKneeHeight=solveTennisLegs(root,gait).legs[trial.hand==='right'?0:1].knee.y
        }
        if (frame===contactTime+53) settledHand={x:arm.center.x,y:arm.center.y,z:arm.center.z}
      }
      if (frame===onset) {
        playerAtSwing={x:root.x,y:root.y,z:root.z}
        spacingAtSwing=(root.z-ball.z)*(side===0?1:-1)
      }
      attempted ||= row.gesture?.input==='attack'&&row.gesture?.result==='accepted'
      jump ||= row.jump?.result==='accepted'&&row.jump?.kind==='attack'
      if (jump && !Number.isFinite(acceptedAt)) acceptedAt=frame
      jumpReason=row.jump?.result??jumpReason
      armed ||= row.attack?.activeAt!==undefined
      if(row.gesture?.reason) miss=row.gesture.reason
      pulses+=game.drainVolleyballContacts!().filter(p=>p.player===attacker).length
    }
    if (impact && (frame-contactTime)%8===0 && trajectory.length<20) trajectory.push({x:ball.x,y:ball.y,z:ball.z})
    if (snapshot.event?.kind==='score' && frame>setAt) {
      finalScore=snapshot.scores.map(s=>s.value)
      pointCall??=snapshot.status.en.split(' · ')[0]
      if (!impact || frame>=contactTime+57) break
    }
    const now=frame*1000/120
    if(frame%trial.frameStride===0) {
      const preparing=smooth((frame-pressedAt)/26)
      const release=trial.gentle ? smooth((frame-onset+31)/20) : smooth((frame-onset+6)/13)
      const rhythm=frame-onset
      const forward=trial.strength>0 && rhythm>=0&&rhythm<17 ? Math.sin(Math.PI*(rhythm+2)/20) : 0
      const {q,acceleration}=swingInput(trial,preparing,release,forward,rhythm,frame>=pressedAt)
      const pose=phone(q,now,acceleration)
      if(attacker>=0 && pose)game.track!(attacker,pose,now+9)
    }
    if(frame%2===0) for(let i=0;i<(cpuTeammate?2:4);i++){
      if (i===attacker) continue
      const push=i===receiver&&frame<beginReceive+15
      // Keep the delivery identical. The striker's own handedness is sent
      // as soon as the controlled set has been launched.
      const hand=frame>=setAt?trial.hand:'right'
      const q=flatPhone.clone().premultiply(face(set?.61:.50,0)).multiply(stringsToPhone(hand))
      const pose:MotionPose={q,omega:push?new Vector3(0,0,-8*.42):new Vector3(),acceleration:push?new Vector3(0,8,cpuTeammate?5:8):new Vector3(),
        epoch:0,time:now,hand}
      game.track!(i,pose,now+9)
    }
    game.step(dt,now)
  }
  const normalizedHeight=impact ? (impact.at.y-impact.center.y)/beachCourt.radius : undefined
  const band=normalizedHeight===undefined ? undefined : Math.max(1,Math.min(5,Math.ceil((1-normalizedHeight)*2.5)))
  return {...trial,side,actualTouch,flightResult,jumpReason,jumpDelay:Number.isFinite(acceptedAt) ? (acceptedAt-pressedAt)*dt : undefined,
    contact:!!impact,kind:impact?.kind,band,normalizedHeight,initialHand,finishingHand,settledHand,initialWristBehind,
    finishingKneeHeight,playerAtSwing,spacingAtSwing,spacingAtImpact,heightAboveHead,contactPoint:impact?.at,palmNormal:impact?.normal,impulse:impact?.impulse,outgoing:impact?.outgoing,
    measuredOutgoing:impact?.measuredOutgoing,
    spin:impact?.spinChange,magnus,trajectory,pulses,hitCount,limbError,
    jump,attempted,armed,finalScore,pointCall,
    failure:impact?undefined:!jump?'jump unavailable':!attempted?'gesture not accepted':!armed?'palm not armed':
      miss==='stale'?'sensor stream interrupted':'no upper contact during the active window'}
}

function swingInput(trial:Attempt,preparing:number,release:number,forward:number,rhythm:number,raised:boolean) {
  const across=trial.hand==='right'?-1:1
  const landscape=trial.grip==='landscape'
  const wind=landscape ? flatPhone.clone().slerp(face(-.12,0,1.05*across),preparing)
    : flatPhone.clone().premultiply(face(.44*preparing,0,trial.roll*.45*preparing))
  const flex=trial.brush ? .36*smooth((rhythm+1)/11) : 0
  const target=face(trial.pitch+flex,trial.yaw,landscape?across*(1.46+trial.roll*.15):trial.roll)
  const follow=trial.grip ? smooth((rhythm-15)/22) : 0
  const q=raised ? wind.slerp(target,trial.strength>0?release:0).slerp(face(.93,trial.yaw,across*1.65),follow) : flatPhone
  const acceleration=forward>0 ? new Vector3(trial.grip?trial.yaw*trial.strength*.22*forward:0,
    -trial.strength*(trial.brush?.40:.22)*forward,trial.strength*forward) : new Vector3()
  return {q,acceleration}
}

function unopposedFlight(hit:NonNullable<VolleyballFrame['impact']>,spin:Vec3,side:0|1) {
  const sign=side===0?1:-1, rate=volleyballTuning.ballSpeed
  const shot=physics.makeBall()
  shot.position.copy(hit.center)
  shot.velocity.copy(hit.outgoing).divideScalar(rate)
  shot.spin.copy(spin).divideScalar(rate)
  const from=new Vector3()
  let above=shot.position.y, overNet=false, atNet:number|undefined
  const floats=hit.kind==='jumpServe' && shot.spin.length()<3
  for(let n=0;n<380;n++){
    from.copy(shot.position)
    flyVolleyball(shot,dt,floats?(n+1)*dt:0)
    above=Math.max(above,shot.position.y)
    const net=volleyballNet(from,shot.position)
    if (net && net.t<=1) return {inside:false,result:net.kind,atNet:net.y,rise:above-hit.center.y}
    if (from.z*sign>0 && shot.position.z*sign<=0) {
      overNet=true
      atNet=from.y+(shot.position.y-from.y)*from.z/(from.z-shot.position.z)
    }
    if(shot.position.y<=beachCourt.radius && shot.velocity.y<0) {
      const t=(from.y-beachCourt.radius)/(from.y-shot.position.y)
      const x=from.x+(shot.position.x-from.x)*t, z=from.z+(shot.position.z-from.z)*t
      const inside=overNet&&Math.abs(x)<=beachCourt.width+beachCourt.radius*.3&&Math.abs(z)<=beachCourt.depth+beachCourt.radius*.3
      return {inside,result:inside?'in':overNet?'out':'short',atNet,rise:above-hit.center.y,x,z}
    }
  }
  return {inside:false,result:'timeout',atNet,rise:above-hit.center.y}
}

function trackedServe(trial:Attempt) {
  const game=createGame(config)
  const phone=simulatePhone(trial)
  for(let n=-120;n<0;n+=trial.frameStride) phone(flatPhone,n*1000/120,new Vector3())
  game.act(0,{kind:'jump',power:0,aim:0,spin:0})
  const onset=98+trial.timing
  for(let n=0;n<470;n++) {
    const rhythm=n-onset
    const move=rhythm>=0&&rhythm<17 ? Math.sin(Math.PI*(rhythm+2)/20) : 0
    const orientation=swingInput(trial,smooth(n/46),smooth((rhythm+7)/14),move,rhythm,true)
    const time=n*1000/120
    if(n%trial.frameStride===0) {
      const sample=phone(orientation.q,time,orientation.acceleration)
      if(sample) game.track!(0,sample,time+9)
    }
    game.step(dt,time)
    const data=game.frame().volleyball!
    if (data.impact?.kind==='jumpServe') return {contact:true,flightResult:unopposedFlight(data.impact,data.spin,0),
      normal:data.impact.normal, outgoing:data.impact.outgoing, band:(data.impact.at.y-data.impact.center.y)/beachCourt.radius,
      magnus:data.magnus.y,measuredOutgoing:data.impact.measuredOutgoing}
  }
  return {contact:false}
}

it('replays the photographed grip on the second and third touches and jump serves',()=>{
  const profiles:Attempt[]=spikeAttempts.filter((_,i)=>i%3===0).map((trial,i)=>({...trial,
    grip:i%4===0?'portrait':'landscape',brush:i%2===0, strength:i%3===1?17:24,
    yaw:[-.18,.02,.20][i%3], pitch:[-.16,-.02,.16][i%3]}))
  const play=profiles.map(trial=>attempt(trial,1,false,2))
  const withSetter=(trial:Attempt,i:number,early=false)=>{
    let seed=5+i
    const rng=vi.spyOn(Math,'random').mockImplementation(()=>(seed=Math.imul(seed,1664525)+1013904223>>>0)/4294967296)
    try { return attempt(trial,1,true,3,early) } finally { rng.mockRestore() }
  }
  const third=profiles.map((trial,i)=>withSetter(trial,i))
  const earlyThird=profiles.slice(0,24).map((trial,i)=>withSetter(trial,i,true))
  const serve=profiles.slice(0,30).map(trackedServe)
  const counts=(rows:(typeof play[number]|typeof serve[number])[])=>({
    tries:rows.length,contact:rows.filter(r=>r.contact).length,inside:rows.filter(r=>r.flightResult?.inside).length,
    rises:rows.filter(r=>(r.flightResult?.rise??0)>.015).length,
  })
  const summary={second:counts(play),third:counts(third),earlyThird:counts(earlyThird),serve:counts(serve)}
  console.log('Air attacks',JSON.stringify(summary))
  const path=process.env.MOTIONSPORT_AIR_REPORT
  if(path) {
    mkdirSync(dirname(path),{recursive:true})
    writeFileSync(path,JSON.stringify({summary,second:play,third,earlyThird,serve},null,2)+'\n')
  }
  for(const rows of [play,third,earlyThird]) {
    expect(counts(rows).contact/rows.length).toBeGreaterThanOrEqual(.95)
    expect(counts(rows).inside/rows.length).toBeGreaterThanOrEqual(.85)
    expect(rows.filter(r=>r.contact).every(r=>r.band!<=2 && r.outgoing!.y<0)).toBe(true)
  }
  expect(counts(serve).contact/serve.length).toBeGreaterThanOrEqual(.95)
  expect(counts(serve).inside/serve.length).toBeGreaterThanOrEqual(.85)
  expect(play.filter(r=>r.contact).every(r=>r.actualTouch===2)).toBe(true)
  expect(third.filter(r=>r.contact).every(r=>r.actualTouch===3)).toBe(true)
  expect(earlyThird.filter(r=>r.contact).every(r=>r.actualTouch===3)).toBe(true)
  for(const rows of [play,third]) {
    const effect=(brush:boolean)=>rows.filter(r=>r.brush===brush&&r.contact).map(r=>r.magnus!.y)
    const average=(values:number[])=>values.reduce((sum,y)=>sum+y,0)/values.length
    expect(average(effect(true))).toBeLessThan(average(effect(false))-.5)
  }
  for(const hit of [...play,...third,...earlyThird,...serve]) {
    if (!hit.outgoing || !hit.measuredOutgoing) continue
    const {x,z}=hit.outgoing, measured=hit.measuredOutgoing
    expect(x*measured.z-z*measured.x).toBeCloseTo(0,7)
  }
  for(const [rows,kind] of [[play,'spike'],[third,'spike'],[earlyThird,'spike'],[serve,'jumpServe']] as const) {
    for(const hit of rows) if(hit.outgoing) {
      expect(new Vector3().copy(hit.outgoing).length()).toBeLessThanOrEqual(volleyballPower[kind][1]*volleyballTuning.ballSpeed+1e-8)
    }
  }
},120_000)

it('leaves a badly aimed air attack free to hit the net or go out',()=>{
  const shot=physics.makeBall()
  shot.position.set(0,2.95,1.3)
  shot.velocity.set(12,-4.9,-6)
  shot.spin.set(-25,0,0)
  const before=shot.velocity.clone()
  guideAirAttack(shot,1,'spike',false,false)
  expect(shot.velocity).toEqual(before)
  const previous=new Vector3()
  let net:string|undefined
  for(let n=0;n<100;n++) {
    previous.copy(shot.position)
    flyVolleyball(shot,dt,0)
    net=volleyballNet(previous,shot.position)?.kind
    if(net||shot.position.y<=beachCourt.radius) break
  }
  expect(net).toBe('mesh')
})

it.each(['right','left'] as const)('uses the screen plane rather than the top edge of the %s phone',hand=>{
  const replay=(grip:Attempt['grip'],roll:number,sign=1)=>{
    const trial={...spikeAttempts[0],hand,grip,gyro:false}
    const phone=simulatePhone(trial,sign)
    for(let n=-120;n<0;n+=2) phone(flatPhone,n*1000/120,new Vector3())
    for(let n=0;n<40;n+=2) phone(face(.27,.20,roll),n*1000/120,new Vector3(1,-6,9))
    return phone(face(.27,.20,roll),40*1000/120,new Vector3(1,-6,9))!
  }
  const upright=replay('portrait',0), sideways=replay('landscape',hand==='right'?-Math.PI/2:Math.PI/2)
  expect(volleyballGesture(replay('portrait',0,-1))).toEqual(volleyballGesture(upright))
  for(const sample of [upright,sideways]) {
    expect(volleyballGesture(sample).airStrike).toBe(true)
    expect(volleyballGesture(sample).acceleration.z).toBeCloseTo(9,7)
  }
  expect(volleyballBlockGrip(upright).angleTo(volleyballBlockGrip(sideways))).toBeLessThan(1e-6)
})

const smooth=(t:number)=>{const a=Math.max(0,Math.min(1,t));return a*a*(3-2*a)}

function comparisonWithCpu() {
  let seed=5, last=-1
  const rng=vi.spyOn(Math,'random').mockImplementation(()=>(seed=Math.imul(seed,1664525)+1013904223>>>0)/4294967296)
  const cpu=createGame({...config,players:[]})
  const records=[]
  for(let n=0;n<26400;n++){
    cpu.step(dt)
    const snapshot=cpu.frame(), hit=snapshot.volleyball!.impact, event=snapshot.event
    if(snapshot.finished) break
    if(event?.kind!=='hit'||event.id===last||hit?.kind!=='spike'||hit.arm.jumpHeight<=.28) continue
    last=event.id
    const row=cpu.frame(true).volleyball!.diagnostics[hit.player]
    const root=snapshot.entities[hit.player+1]
    records.push({player:hit.player,spacingAtImpact:(root.z-hit.center.z)*(hit.player%2===0?1:-1),
      heightAboveHead:hit.at.y-root.y-volleyballBody.stature,trace:row.attack?.trace,activation:row.attack?.activeAt,impact:hit.at,
      normalizedHeight:(hit.at.y-hit.center.y)/beachCourt.radius,arm:hit.arm,
      face:hit.normal,outgoing:hit.outgoing,measuredOutgoing:hit.measuredOutgoing,impulse:hit.impulse,
      spinChange:hit.spinChange,magnus:snapshot.volleyball!.magnus,
      flight:unopposedFlight(hit,snapshot.volleyball!.spin,(hit.player%2) as 0|1)})
  }
  rng.mockRestore()
  return records
}

afterEach(()=>vi.restoreAllMocks())

it('meets the airborne spike acceptance rate with calibrated, sensor-driven players',()=>{
  const controls=[
    ...spikeAttempts.filter((_,i)=>i%24===0).map(row=>({...row,valid:false,strength:0})),
    ...spikeAttempts.filter((_,i)=>i%24===12).map(row=>({...row,valid:false,height:row.height+1.65})),
  ]
  const results=[...attempts,...controls].map(trial=>attempt(trial))
  const hits=results.filter(row=>row.valid&&row.contact)
  const cpu=comparisonWithCpu()
  const mirrored=angles.flatMap(([arrival])=>spikeAttempts
    .filter(trial=>trial.arrival===arrival && trial.height===heights[1] && trial.strength===energies[1])
    .map(trial=>attempt(trial,0)))
  const teammateSets=attempts.map((trial,i)=>{
    let seed=5+i
    const rng=vi.spyOn(Math,'random').mockImplementation(()=>(seed=Math.imul(seed,1664525)+1013904223>>>0)/4294967296)
    try { return attempt(trial,1,true) } finally { rng.mockRestore() }
  })
  const summary={valid:attempts.length,contacts:hits.length,rate:hits.length/attempts.length,
    upper:hits.filter(row=>row.band!<=2).length,descending:hits.filter(row=>row.outgoing!.y<0).length,
    points:hits.filter(row=>row.finalScore.join(':')==='0:1').length,controls:controls.length,
    tips:hits.filter(row=>row.kind==='tip').length,downwardMagnus:hits.filter(row=>row.magnus!.y<0).length,
    descendingSpikes:hits.filter(row=>row.kind==='spike'&&row.outgoing!.y<0).length,
    byArrival:angles.map(([arrival])=>({arrival,hits:hits.filter(row=>row.arrival===arrival).length})),
    failures:results.filter(row=>row.valid&&!row.contact).map(row=>({arrival:row.arrival,height:row.height,
      timing:row.timing,strength:row.strength,reason:row.failure,player:row.playerAtSwing}))}
  const path=process.env.MOTIONSPORT_SPIKE_REPORT
  if(path){
    mkdirSync(dirname(path),{recursive:true})
    writeFileSync(path,JSON.stringify({coordinates:{hands:'avatar local, m',ball:'court, m',trajectoryInterval:'1/15 s',
      cpuTrace:'court, m',spacing:'ball centre ahead of torso, m',heightAboveHead:'contact point relative to avatar crown, m',
      velocity:'m/s',spinChange:'rad/s',magnus:'m/s²',impulse:'N·s'},
      summary,attempts:results,cpuComparison:cpu,mirrored,teammateSets},null,2)+'\n')
  }
  console.log(JSON.stringify(summary))
  expect(summary.valid).toBeGreaterThanOrEqual(100)
  expect(summary.rate).toBeGreaterThanOrEqual(.95)
  expect(summary.upper).toBe(summary.contacts)
  expect(summary.descendingSpikes).toBe(summary.contacts-summary.tips)
  expect(summary.points).toBeLessThan(summary.contacts)
  expect(summary.tips).toBeGreaterThan(0)
  expect(results.filter(row=>row.gentle && row.contact).every(row=>row.kind==='tip')).toBe(true)
  expect(results.filter(row=>!row.valid&&row.contact)).toHaveLength(0)
  expect(hits.every(row=>row.pulses===1&&row.hitCount===1)).toBe(true)
  expect(hits.every(row=>row.initialWristBehind>.39 && Math.abs(row.finishingHand!.y-row.finishingKneeHeight!)<.20 &&
    row.settledHand!.y>row.finishingHand!.y &&
    row.limbError<1e-7)).toBe(true)
  expect(new Set(cpu.map(hit=>hit.player%2)).size).toBe(2)
  expect(cpu.every(hit=>hit.normalizedHeight>=.20&&hit.activation!==undefined&&hit.trace?.some(p=>!p.active))).toBe(true)
  const keptAhead=(row:typeof hits[number])=>row.spacingAtSwing!>=.25&&row.spacingAtImpact!>=.28
  expect(hits.filter(keptAhead)).toHaveLength(hits.length)
  expect(hits.filter(row=>row.height>=heights[1]).every(row=>row.heightAboveHead!>0)).toBe(true)
  expect(mirrored.filter(row=>row.contact&&keptAhead(row)&&row.band!<=2&&row.outgoing!.y<0&&row.heightAboveHead!>0))
    .toHaveLength(mirrored.length)
  const teammateHits=teammateSets.filter(row=>row.contact)
  expect(teammateHits.length/teammateSets.length).toBeGreaterThanOrEqual(.95)
  expect(teammateHits.every(row=>keptAhead(row)&&row.band!<=2)).toBe(true)
},120_000)

it('delivers the same volleyball impulse and spin with mirrored accelerometer conventions',()=>{
  for(const trial of spikeAttempts.slice(0,8)){
    const ref=attempt(trial)
    const other=attempt(trial,1,false,3,false,-1)
    expect(ref.contact).toBe(true)
    expect(other.outgoing).toEqual(ref.outgoing)
    expect(other.spin).toEqual(ref.spin)
    expect(other.impulse).toEqual(ref.impulse)
  }
})

it('accepts a progressive forward tip below the peak trigger on either sensor convention',()=>{
  const trial={...spikeAttempts[2],strength:2.35,gentle:true as const,timing:-8}
  const a=attempt(trial), b=attempt(trial,1,false,3,false,-1)
  expect(a).toMatchObject({contact:true,kind:'tip',hitCount:1,pulses:1})
  expect(b.outgoing).toEqual(a.outgoing)
  expect(b.spin).toEqual(a.spin)
})
