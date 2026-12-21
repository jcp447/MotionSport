import { solveArmReach } from '../motion/arm'
import { fuseArm } from '../motion/body'
import { Quaternion, Vector3 } from 'three'
import type { Action, Entity, GameConfig, GameEngine, GameFrame } from '../core/types'
import type { TennisEvent, TennisEffect, TennisNetRipple } from '../core/tennisEvents'
import { beachCourt, volleyballImpactPulse, volleyballSlot, volleyballTuning, type VolleyballArmDiagnostic, type VolleyballAttackDiagnostic, type VolleyballDiagnostic, type VolleyballDivePose, type VolleyballFrame, type VolleyballGesture, type VolleyballHit, type VolleyballJump, type VolleyballRole, type VolleyballSwingPhase } from '../core/volleyball'
import type { ArmPose, MotionPose } from '../motion/types'
import { stringsToPhone } from '../motion/grip'
import { PoseTimeline } from '../motion/timeline'
import { volleyballBlockGrip, volleyballBody, volleyballFingertip, volleyballGesture, volleyballHands, volleyballIntent, volleyballPlatform, type VolleyballArmSwing } from '../motion/volleyballHands'
import { smoothSpike, spikeArcTime, spikeShoulder, spikeTop, spikeWindow, spikeWristCorrection, upperSpikeTarget } from '../motion/volleyballSpike'
import { aimBall, makeBall, gravity, magnusAcceleration, xyz } from './ballPhysics'
import { guideAirAttack } from './volleyballAttack'
import { makeOpponentPicker } from './courtRoster'
import { avatar, clamp, Events, opposite, sideName, sideSign, sideWinner, skill, words, type Side, type Slot } from './sportTools'
import { beachBall, bounceVolleyball, flyVolleyball, isVolleyAttack, measuredVolleySurface, platformGap, reboundVolleyballNet, strikeVolleyball, sweepAttackPalm, sweepPlatform,
  virtualVolleySurface, volleyballNet, volleyballPower, type Platform, type VolleySurface } from './volleyballPhysics'

const {width,depth,net,radius,standOffset,standEnd}=beachCourt
const selectOpponents = makeOpponentPicker()
const dtFixed = 1/120
const serveRunUp = .30, jumpLoad = .145, earliestJumpServe = .57, jumpServeStrike = .89
const attackWindow=.215, extensionTime=.095
const contacts = ['underhand','overhand','float','jumpServe','receive','set','spike','tip','block'] as const
const jumpForHit = {spike:'attack', block:'block'} as const
const isServe = (kind: VolleyballHit) => contacts.indexOf(kind)<4
const label: Record<VolleyballHit,ReturnType<typeof words>> = {
  receive:words('Recepción','Receive'), set:words('Colocación','Set'), spike:words('Remate','Spike'),
  tip:words('Finta','Tip'), block:words('Bloqueo','Block'), underhand:words('Saque de abajo','Underhand serve'),
  overhand:words('Saque por arriba','Overhand serve'), float:words('Saque flotante','Float serve'),
  jumpServe:words('Saque en salto','Jump serve'),
}

export function volleyballSetWon(score: number, against: number, target = 25) {
  return score >= target && score-against >= 2
}

export function volleyballTouch(count: number, previous: number, player: number, block: boolean) {
  if (block) return {count:0,last:-1}
  if (count && previous===player) return {count,last:previous,fault:'doubleContact' as const}
  if (count>=3) return {count,last:previous,fault:'fourHits' as const}
  return {count:count+1,last:player}
}

type Gesture = ReturnType<typeof volleyballGesture>
const aerialStrike = (gesture:Gesture) => gesture.angular+gesture.linear*.25>6.1 ? 'spike' : 'tip'
type Plan = Pick<Action,'power'|'aim'|'spin'> & {
  kind:VolleyballHit; since:number; hitAt:number; until:number; motion:boolean; placement?:Vector3; pulse?:Gesture; input?:VolleyballGesture
  pitch?:number; forwardAt?:number; assisted?:boolean
}
const attackStart=(plan:Plan)=>plan.forwardAt??(plan.motion ? plan.since : Math.max(plan.since,plan.hitAt-extensionTime))
const shotWindow=(plan:Plan)=>plan.assisted?spikeWindow:attackWindow
type Intercept = { time:number; at:Vector3; vy:number }
type Recovery = Intercept & { dive:boolean; player:number; cost:number }
type Dive = { age:number; yaw:number; fromYaw:number; dx:number; dz:number; catchAt:number; spent:boolean; pose:VolleyballDivePose }
interface Athlete {
  x:number; z:number; y:number; vx:number; vz:number; vy:number; crouch:number; loading:number; landing:number
  inertial?:[ArmPose,ArmPose]; hands:[ArmPose,ArmPose]; plan?:Plan; previous?:Platform; previousKind?:VolleyballHit; previousNormal?:Vector3; expected:VolleyballHit|'ready'; footstep:number
  timeline:PoseTimeline; hand:'right'|'left'; lastSample:number; takeoff:number
  role:VolleyballRole; liftHeld:boolean; strokeHeld:boolean; quietSince?:number; usedStroke:boolean; repeatReported:boolean; attackJump?:boolean
  jumpIntent?:number; jumpKind?:VolleyballJump; jumpPress?:VolleyballDiagnostic['jump']; jumpPeak:number
  surface?:Platform; surfaceActive:boolean
  gesture?:VolleyballDiagnostic['gesture']; missedJumps:number; duplicates:number
  serveJumpAt?:number; offenseContact?:number; swingFinishedAt?:number; windup:boolean
  highReach?:number
  peakFingertip?:number
  attackReach?: { forward:number; lateral:number }
  spikeFinish?: {at:number;wrist:Vector3}
  spikeCrouch?:number
  spikeLean?:number
  dive?:Dive
  phoneReach?:Vector3; phoneVelocity:Vector3; strokeImpulse:Vector3
  attackLog?:VolleyballAttackDiagnostic & {sampleAt:number; preparationOverlap:boolean; blockedOverlap:boolean; since?:number}
}
function roster(config: GameConfig): Slot[] {
  const available = selectOpponents(config,4)
  const people = new Map(config.players.slice(0,4).map((player,human)=>[volleyballSlot(human,config.volleyballTogether),{player,human}]))
  return Array.from({length:4},(_,i)=>{
    const human = people.get(i), side = (i%2) as Side
    const color=side?'#c75452':'#3b8292'
    if (human) return {...human.player,human:human.human,side,color}
    return {...available.shift()!,id:'ai'+i,side,human:-1,color}
  })
}

export function createGame(config: GameConfig, ballSpeed:number = volleyballTuning.ballSpeed): GameEngine {
  const slots = roster(config), level = skill(config.difficulty), score = [0,0], events = new Events(), audio: TennisEvent[] = []
  const contactPulses: {player:number; pulse:number}[]=[]
  const players: Athlete[] = slots.map((slot,i)=>({x:i<2 ? -1.65 : 1.65,z:sideSign(slot.side)*(i<2 ? 5 : 2.5),
    y:0,vx:0,vz:0,vy:0,crouch:0,loading:0,landing:0,footstep:0,hands:volleyballHands('ready',0),
    expected:'ready',timeline:new PoseTimeline(),hand:'right',lastSample:-Infinity,takeoff:-Infinity,role:'waiting',liftHeld:false,strokeHeld:false,usedStroke:false,repeatReported:false,surfaceActive:false,missedJumps:0,jumpPeak:0,duplicates:0,
    windup:false,phoneVelocity:new Vector3(),strokeImpulse:new Vector3()}))
  const target = config.volleyballPoints ?? (config.mode==='training' ? 5 : 15)
  const ball = makeBall(), probe = makeBall(), from = new Vector3(), movement=new Vector3()
  const turn = new Quaternion(), up=new Vector3(0,1,0), forward=new Vector3(0,0,1)
  const flight=Array.from({length:112},()=>({at:new Vector3(),vy:0}))
  const probeFrom=new Vector3()
  let flightLength=0, attackPrediction:Intercept|undefined
  let netRipple:TennisNetRipple|undefined
  const near = config.players.findIndex(p=>p.id==='local')
  const home = slots[Math.max(0,volleyballSlot(Math.max(0,near),config.volleyballTogether))].side
  const serveOrder = [0,-1]
  const blockerFor=[2,3], blockX=[0,0]
  let phase: 'serve'|'toss'|'rally'|'point'|'finished' = 'serve'
  let clock=0, inputTime=0, remainder=0, started=0, served:Side=0, server=0, receiver=0, defending:Side=1
  let attacking:Side=0, last=-1, touches=0, lastTouch=-1, atContact=-Infinity, flutter=0, nextForecast=0
  let winner:Side|undefined, pointWinner:Side|undefined, out:VolleyballFrame['out'], impact:VolleyballFrame['impact']
  let prediction:Intercept|undefined, headingOut=false, pendingJumpServe=false, serveCrossed=false, fade=0
  let recovery:Recovery|undefined
  let notice=words('Saque','Serve')

  const effect = (kind:TennisEffect,speed:number,at=ball.position)=>audio.push({kind,speed,at:xyz(at),spin:ball.spin.length()})
  const say = (...clips:string[]) => audio.push({kind:'call',clips})
  const dominantArm=(p:Athlete)=>p.hands[p.hand==='right'?0:1]
  function finishSpike(p:Athlete) {
    p.spikeFinish={at:clock,wrist:new Vector3().copy(dominantArm(p).wrist)}
  }
  const courtPosition=(local:ArmPose['wrist'],p:Athlete,player:number) => {
    const yaw=p.dive?.pose.yaw
    const c=yaw===undefined ? -sideSign(slots[player].side) : Math.cos(yaw), s=yaw===undefined ? 0 : Math.sin(yaw)
    return {x:p.x+local.x*c+local.z*s,y:p.y+local.y,z:p.z+local.z*c-local.x*s}
  }
  function armDiagnostic(p:Athlete,player:number):VolleyballArmDiagnostic {
    const arm=dominantArm(p), fingers=volleyballFingertip(arm)
    return {shoulder:courtPosition(arm.shoulder,p,player),wrist:courtPosition(arm.wrist,p,player),
      palm:courtPosition(arm.center,p,player),fingertips:courtPosition(fingers,p,player),
      reach:fingers.distanceTo(arm.shoulder),
      horizontalReach:Math.hypot(fingers.x-arm.shoulder.x,fingers.z-arm.shoulder.z),
      heightAboveHead:fingers.y-volleyballBody.stature+p.crouch,jumpHeight:p.y}
  }

  function reset() {
    phase='serve'; started=clock; touches=0; lastTouch=last=-1; atContact=-Infinity
    flutter=0; prediction=undefined; recovery=undefined; headingOut=false; pendingJumpServe=false; serveCrossed=false
    out=undefined; pointWinner=undefined; defending=opposite(served)
    players.forEach((p,i)=>{
      Object.assign(p,{x:(i<2?-1:1)*1.75,z:sideSign(slots[i].side)*(i===server ? depth+.45 : i<2 ? depth*.63125 : depth*.34375),
        y:0,vx:0,vz:0,vy:0,loading:0,landing:0,crouch:0,expected:'ready',role:'waiting',plan:undefined,jumpIntent:undefined,attackJump:false,previous:undefined,previousKind:undefined,previousNormal:undefined,surface:undefined,surfaceActive:false,takeoff:-Infinity,
        serveJumpAt:undefined,jumpKind:undefined,offenseContact:undefined,swingFinishedAt:undefined,windup:false,highReach:0,peakFingertip:undefined,
        attackReach:undefined,attackLog:undefined,spikeFinish:undefined,spikeCrouch:0,spikeLean:0,dive:undefined})
    })
    const p=players[server], side=sideSign(served)
    ball.position.set(p.x+side*(p.hand==='right'?.18:-.18),1.05,p.z-side*.47)
    ball.velocity.setScalar(0); ball.spin.setScalar(0)
    notice=words('Saque','Serve')
  }
  function point(side:Side, reason:ReturnType<typeof words>, position?:Vector3) {
    if (phase==='point'||phase==='finished') return
    for (const p of players) p.serveJumpAt=undefined
    pointWinner=side; score[side]++; started=clock; phase='point'; prediction=undefined; attackPrediction=undefined; flutter=0
    out=position ? {kind:'out',at:{x:position.x,y:0,z:position.z}} : undefined
    notice=words(reason.es+' · '+sideName(slots,side),reason.en+' · '+sideName(slots,side))
    if (volleyballSetWon(score[side],score[opposite(side)],target)) winner=side
    else {
      if (served!==side) {
        served=side
        serveOrder[side]=(serveOrder[side]+1)%2
        server=side+2*serveOrder[side]
      }
      if (out) say('out')
      else if (reason.en==='Ace') say('ace')
      else if (reason.en==='Service fault') say('fault')
      else if (reason.en==='Four hits') say('fourHits')
      else if (reason.en==='Double contact') say('doubleContact')
      else if (reason.en==='Net fault') say('netFault')
      const a=score[served], b=score[opposite(served)]
      say('number-'+Math.min(100,a),a===b ? 'all' : 'versus',...(a===b ? [] : ['number-'+Math.min(100,b)]))
      if (Math.max(a,b)>=target-1 && Math.abs(a-b)>=1) say('matchPoint')
    }
    effect('rallyCrowd',Math.min(15,ball.velocity.length()))
    events.emit('score')
  }

  const ownTouches=()=>attacking===defending ? touches : 0
  function cue():VolleyballHit { return ownTouches()===0 ? 'receive' : ownTouches()===1 ? 'set' : 'spike' }
  function partner(i:number) { return i<2 ? i+2 : i-2 }
  function waitingForTeammateSet(i:number) {
    return phase==='rally' && touches===1 && lastTouch===i &&
      attacking===slots[i].side && slots[partner(i)].human<0
  }

  function forecast(kind:VolleyballHit, side:Side): Intercept|undefined {
    const sign=sideSign(side)
    const attackReach=volleyballBody.contactHeight+volleyballTuning.jumpHeight.attack
    const desired=kind==='receive' ? 1.06 : kind==='set' ? 1.86 : attackReach-.49
    let best:Intercept|undefined, error=Infinity
    for (let k=0;k<flightLength;k++) {
      const {at,vy}=flight[k], time=(k+1)/30
      if (at.z*sign<.14 || vy>1.3) continue
      if (at.y<.34 || at.y>(kind==='spike' ? attackReach+radius : kind==='set' ? 2.27 : 1.74)) continue
      const deviation=Math.abs(at.y-desired)+time*.080
      if (deviation<error) { error=deviation; best={time,at,vy} }
    }
    return best
  }

  function landingSide():Side {
    probe.position.copy(ball.position); probe.velocity.copy(ball.velocity); probe.spin.copy(ball.spin)
    flightLength=0
    for (let k=0;k<flight.length;k++) {
      probeFrom.copy(probe.position)
      flyVolleyball(probe,1/30,flutter ? flutter+(k+1)/30 : 0,false,ballSpeed)
      const p=probe.position, hit=volleyballNet(probeFrom,p)
      if (hit && !('surface' in hit)) break
      if (hit) {
        reboundVolleyballNet(probe,hit)
        p.set(hit.x,hit.y+hit.ny*.003,hit.z+hit.nz*.003)
      }
      if (p.y<radius || Math.abs(p.x)>width+4.4 || Math.abs(p.z)>depth+4.5) break
      const frame=flight[flightLength++]
      frame.at.copy(p); frame.vy=probe.velocity.y*ballSpeed
    }
    headingOut=Math.abs(probe.position.x)>width+.36 || Math.abs(probe.position.z)>depth+.48
    return probe.position.z>=0?0:1
  }

  function chooseReceive() {
    defending=landingSide()
    // A pass can be heading over the net and still be playable on this
    // side. Keep the next teammate on it while the ball is in reach.
    let nextTouch:Intercept|undefined
    if (defending!==attacking && touches>0 && touches<3 && ball.position.z*sideSign(attacking)>.14) {
      const teammate=players[partner(last)]
      const available=forecast(touches===1?'set':'spike',attacking)
      if (available && Math.hypot(available.at.x-teammate.x,available.at.z-teammate.z)<=available.time*6.7+.61) {
        defending=attacking
        nextTouch=available
      }
    }
    const kind=cue(), a=defending, b=defending+2
    prediction=nextTouch??forecast(kind,defending)
    attackPrediction=(defending===attacking && touches>0 || players[receiver]?.attackJump) ? (kind==='spike' ? prediction : forecast('spike',defending)) : undefined
    if (touches && attacking===defending && last>=0) receiver=partner(last)
    else if (prediction) {
      const at=prediction.at
      const cost=(i:number)=>Math.hypot(players[i].x-at.x,players[i].z-at.z-sideSign(defending)*.49)
        +(slots[i].human>=0 ? -.38 : 0)
        +(i===blockerFor[defending] && Math.abs(at.z)>depth*.42 ? .42 : 0)
      const other=receiver===a ? b : a
      if (receiver!==a && receiver!==b) receiver=cost(a)<=cost(b)?a:b
      else if (cost(other)+.35<cost(receiver) && prediction.time>.27) receiver=other
    } else receiver=a
    recovery=undefined
    const ownBall=defending===attacking && (touches>0 || impact?.kind==='block')
    const wide=prediction && (Math.abs(prediction.at.x)>width-.25 || Math.abs(prediction.at.z)>depth-.25)
    if ((!headingOut || ownBall) && (!ownBall || touches<3) && (wide || !prediction ||
      prediction.time<.44 && (ownBall || impact?.kind==='spike' || impact?.kind==='block'))) {
      const candidates=ownBall ? [receiver] : [a,b]
      for (const i of candidates) {
        const save=forecastRecovery(i)
        if (save && (!recovery || save.cost<recovery.cost)) recovery=save
      }
      if (recovery) { receiver=recovery.player; prediction=recovery }
    }
    for (const side of [0,1] as const) {
      const sign=sideSign(side)
      const opponent=attacking!==side && defending===attacking && touches>0 ? attackPrediction??prediction : undefined
      const netTime=clamp((sign*.22-ball.position.z)/(ball.velocity.z*ballSpeed||.00001),0,.46)
      blockX[side]=clamp(opponent ? opponent.at.x*.89 : ball.position.x+ball.velocity.x*netTime*ballSpeed,-width,width)
      const preferred=partner(side+2*Math.max(0,serveOrder[side])), reserve=partner(preferred)
      const eta=(i:number)=>{
        const p=players[i]
        const recoveryTime=p.dive ? 1-p.dive.age : p.landing
        return Math.hypot(p.x-blockX[side],p.z-sign*.52)/6.7+recoveryTime
      }
      const remaining=opponent ? opponent.time+.19 : netTime
      blockerFor[side]=players[preferred].plan?.kind==='block' ? preferred :
        players[reserve].plan?.kind==='block' ? reserve :
          eta(preferred)>remaining && eta(reserve)+.24<eta(preferred) ? reserve : preferred
    }
  }

  function forecastRecovery(i:number):Recovery|undefined {
    const p=players[i], sign=sideSign(slots[i].side)
    if (p.y>0 || p.loading>0 || p.attackJump || p.plan && p.plan.kind!=='receive') return
    let best:Recovery|undefined, standing=false
    const difficult=prediction && (Math.abs(prediction.at.x)>width-.25 || Math.abs(prediction.at.z)>depth-.25)
    for (let k=1;k<Math.min(23,flightLength);k++) {
      const {at,vy}=flight[k], time=(k+1)/30
      if (at.z*sign<.26 || vy>-.2 || at.y<radius+.035 || at.y>1.55 || Math.abs(at.x)>width+3.55 ||
        Math.abs(at.z)>depth+3.7) continue
      const dx=at.x-p.x, dz=at.z-p.z, distance=Math.hypot(dx,dz)
      const toward=(p.vx*dx+p.vz*dz)/Math.max(.01,distance)
      const accelerate=clamp((7.1-toward)/36,0,time)
      const run=Math.max(0,toward*accelerate+18*accelerate**2+7.1*(time-accelerate))
      const normalReach=at.y>.60 ? .60 : .31
      const dive=distance>run+normalReach
      standing ||= !dive
      if (dive && (at.y>.93 || distance>run+1.24 || time<.13)) continue
      if (!dive && !difficult && prediction) continue
      const cost=Math.abs(at.y-(dive?.60:.97))*.45+time*.27+(dive?.18:0)+distance*.035
      if (!best || cost<best.cost) best={at,vy,time,dive,player:i,cost}
    }
    return standing && !difficult && prediction ? undefined : best
  }

  function moveDive(p:Athlete,side:Side,dt:number) {
    const dive=p.dive!
    const before=dive.age
    dive.age+=dt
    const age=dive.age
    const load=smoothSpike(age/.12)
    const stretch=smoothSpike((age-.10)/.18)
    const rise=smoothSpike((age-.51)/.49)
    const extension=stretch*(1-rise)
    const court=side===0?Math.PI:0
    const yawDelta=(a:number,b:number)=>Math.atan2(Math.sin(a-b),Math.cos(a-b))
    const yaw=dive.fromYaw+yawDelta(dive.yaw,dive.fromYaw)*load+yawDelta(court,dive.yaw)*rise
    dive.pose={yaw,extension,lean:(.47*load*(1-stretch)+1.35*stretch)*(1-rise),
      lift:.14*Math.sin(Math.PI*clamp((age-.11)/.23)),sliding:age>=.34 && age<.60}
    p.crouch=(.18*load*(1-stretch)+.48*stretch)*(1-rise)
    const speed=(age<.12 ? 6.75 : age<.34 ? 7.1 : 7.1*Math.exp(-(age-.34)*7.5))*(1-rise)
    const acceleration=(age<.34?40:32)*dt
    p.vx+=clamp(dive.dx*speed-p.vx,-acceleration,acceleration)
    p.vz+=clamp(dive.dz*speed-p.vz,-acceleration,acceleration)
    const speedLimit=Math.max(1,Math.hypot(p.vx,p.vz)/7.1)
    p.vx/=speedLimit; p.vz/=speedLimit
    p.x=clamp(p.x+p.vx*dt,-width-3.8,width+3.8)
    const sign=sideSign(side)
    p.z=sign*clamp((p.z+p.vz*dt)*sign,.41,depth+4)
    p.role='receive'; p.expected='receive'
    if (before<.34 && age>=.34) effect('sandSlide',Math.hypot(p.vx,p.vz),movement.set(p.x,0,p.z))
    if (age>=1) p.dive=undefined
  }

  function jump(p:Athlete,kind:VolleyballJump) {
    if (p.y>0 || p.loading>0 || p.landing>0 || p.dive || clock-p.takeoff<.34) return false
    p.loading=jumpLoad; p.takeoff=clock; p.jumpKind=kind; p.jumpPeak=0
    p.peakFingertip=undefined
    p.attackJump=kind==='attack'
    p.windup=p.attackJump||kind==='serve'; p.offenseContact=undefined
    p.swingFinishedAt=undefined
    p.attackReach=undefined
    if (p.attackJump) {
      // The jump starts a new offensive action. A pass or a measured
      // ground stroke from before takeoff cannot arm a hand in the air.
      p.plan=undefined
      p.strokeHeld=false
      p.attackLog=undefined
      p.spikeFinish=undefined
    }
    return true
  }
  function plan(i:number,kind:VolleyballHit,power:number,aim:number,spin:number,lead:number,
    motion=false,placement?:Vector3,pitch?:number) {
    const p=players[i]
    if (p.plan && clock<p.plan.until) return
    if (slots[i].human<0 && (kind==='spike'||kind==='block')) jump(p,jumpForHit[kind])
    const assisted=kind==='jumpServe' || p.attackJump && (kind==='spike'||kind==='tip')
    const window=kind==='block'?.66:kind==='receive'?volleyballTuning.receptionWindow:
      assisted?spikeWindow:.15
    p.plan={ kind,power:clamp(power),aim:clamp(aim,-1,1),spin:clamp(spin,-1,1),
      since:clock,hitAt:clock+lead,until:clock+lead+(motion ? window : .24),motion,placement,pitch,assisted }
    if (isVolleyAttack(kind)) {
      p.offenseContact=undefined
      p.swingFinishedAt=undefined
      p.attackReach=undefined
      if (assisted) p.spikeFinish=undefined
    }
    if (kind!=='block') effect('swing',3+power*7,ball.position)
  }
  function toss(i:number,kind:VolleyballHit,action?:Action,motion=false) {
    const p=players[i], sign=sideSign(slots[i].side)
    const lead=kind==='underhand' ? .21 : kind==='jumpServe' ? jumpServeStrike : .39
    if (action) plan(i,kind,action.power,action.aim,action.spin,motion?.015:lead,motion)
    const hand=p.hand==='right'?-1:1
    ball.position.set(p.x-sign*hand*.18,kind==='jumpServe' ? 1.52 : kind==='underhand' ? 1.05 : 1.67,
      p.z-sign*(kind==='jumpServe'?.55:.47))
    ball.velocity.set(0,kind==='jumpServe' ? 6.90 : kind==='underhand' ? .72 : 2.12,kind==='jumpServe' ? -sign*1.03 : 0)
    ball.spin.setScalar(0); last=i; started=clock; phase='toss'
    pendingJumpServe=kind==='jumpServe'
    if (pendingJumpServe) {
      p.serveJumpAt=clock+serveRunUp; p.windup=true; p.offenseContact=undefined
      p.attackLog=undefined
    }
    audio.push({kind:'live'})
  }

  function contact(i:number, kind:VolleyballHit, surface:VolleySurface, pointAt:Vector3, centerAt:Vector3, assistance:number) {
    const side=slots[i].side, own=sideSign(side), blocking=kind==='block'
    if (phase==='rally') {
      if (blocking && (side===attacking || !impact || isServe(impact.kind) || Math.abs(centerAt.z)>.64 || centerAt.y<net-radius*.45)) return false
      if (!blocking && centerAt.z*own<-.015) return false
      if (impact&&isServe(impact.kind)&&side===attacking&&!serveCrossed) {
        point(opposite(side),words('Falta de saque','Service fault'))
        return true
      }
      const call=volleyballTouch(side===attacking?touches:0,lastTouch,i,blocking)
      if (call.fault) {
        point(opposite(side),call.fault==='doubleContact'?words('Doble toque','Double contact'):words('Cuatro toques','Four hits'))
        return true
      }
      touches=call.count
      lastTouch=call.last
    } else touches=0

    ball.position.copy(centerAt)
    const incoming=ball.velocity.clone(), incomingSpin=ball.spin.clone()
    const speed=incoming.length()
    const power=strikeVolleyball(ball,kind,surface)
    const strike=players[i].plan
    const launchesFloat=kind==='jumpServe' && ball.spin.length()<3
    const measuredOutgoing=strike?.assisted ? xyz(probeFrom.copy(ball.velocity).multiplyScalar(ballSpeed)) : undefined
    if(strike?.assisted)
      guideAirAttack(ball,own,kind,!!strike.pulse && strike.pulse.acceleration.z>=6.5,launchesFloat)
    if(kind==='set' && slots[i].human<0 && slots[partner(i)].human>=0 && centerAt.y>1.10)
      placeForHuman(partner(i),own)
    const impulse=ball.velocity.clone().sub(incoming).multiplyScalar(beachCourt.mass*ballSpeed)
    const normalImpulse=surface.radial.clone().multiplyScalar(impulse.dot(surface.radial))
    const pulse=volleyballImpactPulse(impulse.length())
    if (slots[i].human>=0) contactPulses.push({player:slots[i].human,pulse})
    if (players[i].dive) players[i].dive!.spent=true
    if (isVolleyAttack(kind)) {
      players[i].offenseContact=clock
      if (players[i].plan?.assisted) finishSpike(players[i])
    }
    flutter=kind==='float' || launchesFloat ? dtFixed : 0
    impact={kind,player:i,at:xyz(pointAt),center:xyz(centerAt),normal:xyz(surface.normal),measuredOutgoing,
      outgoing:xyz(probeFrom.copy(ball.velocity).multiplyScalar(ballSpeed)),
      rawSpeed:power.raw*ballSpeed,limitedSpeed:ball.velocity.length()*ballSpeed,
      normalImpulse:xyz(normalImpulse),tangentialImpulse:xyz(impulse.clone().sub(normalImpulse)),
      spinChange:xyz(incomingSpin.sub(ball.spin).multiplyScalar(-ballSpeed)),assistance,reach:players[i].highReach??0,
      impulse:impulse.length(),pulse:slots[i].human>=0?pulse:0,arm:armDiagnostic(players[i],i)}
    notice=label[kind]; phase='rally'; atContact=clock; pendingJumpServe=false
    attacking=side; last=i; nextForecast=0
    effect(kind==='receive' ? 'forearms' : kind==='set' ? 'fingertips' : blocking ? 'block' : 'volleyHit',
      Math.max(speed*.55,ball.velocity.length()),pointAt)
    events.emit('hit')
    return true
  }

  function placeForHuman(player:number, sign:number) {
    const mate=players[player], lead=.98
    const reach=volleyballBody.contactHeight+volleyballTuning.jumpHeight.attack
    const depth=clamp(mate.z*sign+mate.vz*sign*.18-.36-volleyballTuning.attackSetback,1.08,2.50)
    const aimX=clamp(mate.x+mate.vx*.22,-width+.78,width-.78)
    const shoulder=mate.hand==='right'?-1:1
    const target=new Vector3(aimX-sign*shoulder*volleyballBody.shoulderHalfWidth,reach-.45,sign*depth)
    aimBall(ball,beachBall,target,lead*ballSpeed)
    ball.velocity.clampLength(0,volleyballPower.set[1])
  }

  function cpu(i:number) {
    const p=players[i], side=slots[i].side
    if (p.plan || slots[i].human>=0) return
    if (phase==='serve' && server===i && clock-started>1.0) {
      const kind=level>.7&&(score[0]+score[1])%2===1 ? 'jumpServe' : (score[0]+score[1])%3===0 ? 'underhand':'float'
      toss(i,kind,{kind,power:.58,aim:(Math.random()-.5)*.51,spin:kind==='float' ? 0 : .12})
      return
    }
    if (phase!=='rally') return
    if (p.dive) {
      if (!p.dive.spent && p.dive.age<.36) {
        const mate=players[partner(i)]
        plan(i,'receive',.42,0,0,Math.max(.025,p.dive.catchAt-clock-.036),false,
          new Vector3(clamp((mate.x-ball.position.x)*.83,-4.7,4.7),5.3,clamp((mate.z-ball.position.z)*.83,-4.6,4.6)))
      }
      return
    }
    if (p.expected==='block') {
      if (p.y>0 || p.loading>0 || p.landing>0 || side===attacking) return
      // Wait until the attacker commits, not the previous pass that sets them up.
      const opponent=players[receiver]
      const preparation=attacking===defending && opponent.attackJump ? attackPrediction : undefined
      const t=preparation ? preparation.time+Math.abs(preparation.at.z)/16 :
        impact && !isServe(impact.kind) && ball.velocity.z*sideSign(side)>0
          ? (sideSign(side)*.28-ball.position.z)/(ball.velocity.z*ballSpeed) : -1
      if (t>.07 && t<.66 && (preparation || ball.position.y+ball.velocity.y*t*ballSpeed-gravity*(t*ballSpeed)**2*.5>net-.12-.18*(1-level)))
        plan(i,'block',0,clamp((opponent.x-p.x)*(-sideSign(side))*.14,-.27,.27),0,Math.max(.23,t),false,
          undefined,ball.position.y>net+.64 ? -.28 : .09)
      return
    }
    if (i!==receiver || !prediction || p.expected==='ready' || (headingOut && attacking!==side)) return
    if (recovery?.player===i) {
      if (prediction.time>.30 || recovery.dive) return
      const mate=players[partner(i)]
      const placement=new Vector3(clamp((mate.x-prediction.at.x)*.9,-4.7,4.7),
        4.7,clamp((mate.z-prediction.at.z)*.9,-4.6,4.6))
      plan(i,'receive',.42,0,0,Math.max(.025,prediction.time-.036),false,placement)
      return
    }
    let kind=cue()
    const lead=prediction.time, minimum=kind==='spike' ? .49 : .15
    if (lead>minimum+.13 || lead<.025) return
    if (kind==='spike' && (lead<.21 || (score[0]+score[1])%5===3)) kind='tip'
    const gap=players[opposite(side)].x+players[opposite(side)+2].x
    const error=(Math.random()-.5)*(1-level)
    const pressure = ball.velocity.length()*.005 + Math.abs(ball.position.x)*.011
    const late = Math.random() < (.055+pressure)*(1.55-level) ? .18+(1-level)*.14 : 0
    const attack = kind==='spike' || kind==='tip'
    const aiming = attack ? gap*.076*sideSign(side)+error*2.35 : error*.88
    const mate=players[partner(i)], sign=sideSign(side)
    const setDepth=kind==='set' ? 1.1 + (1-level)*1.3 : Math.max(1.7,Math.abs(mate.z)*.65)
    const time=kind==='set'?1.19:1.04
    const placement=attack ? undefined : new Vector3((mate.x*.77-prediction.at.x)/time+error*4,
      (kind==='set'?6.45:4.2)+error*3-late*.9,(sign*setDepth-prediction.at.z)/time+error*5)
    const pitch=kind==='spike'
      ? clamp((net+radius+.28-prediction.at.y)/Math.max(1.05,Math.abs(prediction.at.z))*.72-.065,-.36,.19)+error*.36
      : undefined
    // Swing a little earlier on a steep descent. The preferred interception
    // is below the approach to the upper palm, which has to travel forward.
    const anticipation=kind==='spike' ? clamp((-prediction.vy-2)*.018,0,.073) : 0
    plan(i,kind,kind==='spike' ? .60+level*.24 : .50+error*.2,clamp(aiming,-.97,.97),
      kind==='spike' ? .44+error*.49 : .04,Math.max(.035,lead+error*.16+late-anticipation),false,placement,pitch)
  }

  function move(i:number,dt:number) {
    const p=players[i], slot=slots[i], sign=sideSign(slot.side)
    if (p.dive) { moveDive(p,slot.side,dt); return }
    if (phase==='rally' && !p.y && !p.loading && !p.landing && recovery?.player===i && recovery.dive &&
      recovery.time<=.32) {
      const dx=recovery.at.x-p.x, dz=recovery.at.z-p.z, magnitude=Math.hypot(dx,dz)
      if (magnitude>.67) {
        const yaw=Math.atan2(dx,dz)
        const fromYaw=Math.hypot(p.vx,p.vz)>1 ? Math.atan2(p.vx,p.vz) : sign>0?Math.PI:0
        p.dive={age:0,yaw,fromYaw,dx:dx/magnitude,dz:dz/magnitude,catchAt:clock+recovery.time,spent:false,
          pose:{yaw,extension:0,lean:0,lift:0,sliding:false}}
        moveDive(p,slot.side,dt)
        return
      }
    }
    if (p.serveJumpAt!==undefined && clock>=p.serveJumpAt) {
      p.serveJumpAt=undefined
      jump(p,'serve')
    }
    const active=phase==='rally' && i===receiver && defending===slot.side
    const opponentApproach=defending!==slot.side && attacking===defending && touches>0 ? prediction : undefined
    const nearNet = impact && !isServe(impact.kind) && Math.abs(ball.position.z)<3.4 && ball.position.y>net-.14 && ball.velocity.z*sign>0
    const blocker=blockerFor[slot.side]
    const block=phase==='rally' && (p.plan?.kind==='block' ||
      i===blocker && i!==receiver && last>=0 && (opponentApproach || nearNet))
    let attackApproach=false
    let aerialApproach=false
    let x=(i<2?-1:1)*1.75,z=sign*(i<2?depth*.625:depth*.40)
    if (phase==='toss' || phase==='serve') {
      if (i===server) {
        x=p.x; z=p.z
        if (pendingJumpServe) {
          x=ball.position.x+sign*(p.hand==='right'?-1:1)*volleyballBody.shoulderHalfWidth
          z=sign*Math.max(depth+(p.y>0?-.44:.18),ball.position.z*sign+.58)
        }
      }
    } else if (phase==='point' || phase==='finished') {
      x=p.x; z=p.z
    } else if (active && prediction && !block) {
      const at=prediction.at
      const kind=recovery?.player===i ? 'receive' : p.plan?.kind ?? (p.attackJump?'spike':cue())
      attackApproach=p.attackJump||isVolleyAttack(kind)
      aerialApproach=p.attackJump || !p.plan&&(kind==='spike'||p.jumpIntent!==undefined&&!!attackPrediction)
      if (aerialApproach) {
        // Establish the takeoff lane before the swing. Following the live
        // wrist here pulls a human under the ball as they wind up.
        const scheduled=p.plan?.assisted ? attackStart(p.plan)+.10-clock : undefined
        const intercept=attackPrediction??prediction
        const when=scheduled??(p.attackJump
          ? p.loading>0 ? p.loading+.38 : clamp(p.vy/gravity-.10,.075,.42)
          : intercept.time)
        // Use the predicted ball position near this particular jump and
        // swing, instead of chasing its later descent to a fixed height.
        const offset=clamp(when+Math.max(0,clock-(nextForecast-.050)),.033,.60)
        const available=flight[Math.min(flightLength-1,Math.max(0,Math.round(offset*30)-1))]?.at??intercept.at
        const settle=when>=.18 && !p.attackJump ? intercept.at : available
        x=settle.x+sign*(p.hand==='right'?-1:1)*volleyballBody.shoulderHalfWidth
        const airTime=Math.max(0,when-p.loading)
        const attackHeight=volleyballTuning.jumpHeight.attack
        const jumpY=p.attackJump
          ? Math.max(0,p.y+(p.loading>0 ? Math.sqrt(2*gravity*attackHeight) : p.vy)*airTime-.5*gravity*airTime**2)
          : attackHeight
        // The back of the upper contact band sits nearer the wrist than
        // the centre of the ball. High sets leave less room to stand back.
        const wristY=settle.y-jumpY-volleyballBody.shoulderHeight+.04
        const armLength=volleyballBody.links[0]+volleyballBody.links[1]-.04
        const reach=Math.sqrt(Math.max(0,armLength**2-wristY**2))+(radius+.065)*.85
        const gap=Math.min(.36+volleyballTuning.attackSetback,Math.max(.49,reach))
        // Keep a moving set in front during takeoff, even if its projected
        // contact point is much farther down the court than the ball is now.
        const ballDepth=ball.position.z*sign
        const laneDepth=p.attackJump ? ballDepth+clamp(settle.z*sign-ballDepth,-.14,.14) : settle.z*sign
        z=sign*clamp(laneDepth+gap,.43,depth+4.0)
      } else if (attackApproach) {
        const horizon=clamp(.24-prediction.time,0,.085)
        const earlierEntry=clamp(-ball.velocity.z*sign*ballSpeed*Math.max(0,prediction.time-.10),0,.35)
        x=at.x+clamp(ball.velocity.x*ballSpeed*horizon,-.23,.23)
          +sign*(p.hand==='right'?-1:1)*volleyballBody.shoulderHalfWidth
        z=sign*clamp(at.z*sign+.48+earlierEntry+clamp(ball.velocity.z*sign*ballSpeed*horizon,-.17,.17),.43,depth+4.0)
      } else {
        const hands=volleyballPlatform(kind,p.hands,p.hand)
        const offset=hands.a.clone().lerp(hands.b,.5)
        const blend=kind==='receive' && slots[i].human>=0 ? .92 : .52
        x=at.x+sign*offset.x*blend
        z=sign*clamp(at.z*sign+Math.max(.25,offset.z),.43,depth+4.0)
      }
    } else if (block) {
      x=blockX[slot.side]; z=sign*.46
    } else if (phase==='rally' && defending!==slot.side) {
      // The server covers the back. The nominated blocker moves up to
      // read the set while their teammate holds a deeper passing lane.
      x=clamp(ball.position.x*(i===blocker?.46:.31),-width*.72,width*.72)
      z=sign*depth*(i===blocker?.27:.65)
    } else if (phase==='rally' && prediction && defending===slot.side) {
      x=clamp((prediction.at.x>0?-1:1)*1.25+prediction.at.x*.25,-3.3,3.3)
      z=sign*(ownTouches()===1 ? 1.8 : ownTouches()===2 ? 4.4 : 3.55)
    }
    if (phase==='rally' && i!==receiver && Math.hypot(x-players[partner(i)].x,z-players[partner(i)].z)<.98)
      x+=x>=players[partner(i)].x ? .75 : -.75
    p.expected=phase==='serve' && i===server ? 'underhand' : block ? 'block' : active ? recovery?.player===i?'receive':cue() : 'ready'
    p.role=(phase==='serve'||phase==='toss')&&i===server ? 'serve' : block ? 'block' : 'waiting'
    if (active && !block) {
      p.role=ownTouches()===0 ? 'receive' : 'set'
      const third=ownTouches()>=2
      const attackDepth=slots[i].human>=0 ? depth*.60 : third?4.1:3.2
      if (attackPrediction && attackPrediction.at.y>(third?1.98:2.22) && Math.abs(attackPrediction.at.z)<attackDepth)
        p.role='attack'
      if (recovery?.player===i) p.role='receive'
    }
    const response=dt*(aerialApproach ? p.y>0?42:60 : 36*(p.y>0?.36:1))
    const maxSpeed=7.1
    // Brake for the lower airborne acceleration while still loading the
    // jump, so lateral momentum does not carry the shoulder past its lane.
    const braking=attackApproach ? p.y>0||p.loading>0 ? 12 : 24 : 36
    const desired=(delta:number,stopping=36)=>Math.sign(delta)*Math.min(maxSpeed,Math.sqrt(2*stopping*Math.abs(delta)))
    if (aerialApproach) {
      // The jump cannot shed approach momentum instantly. Start settling
      // into the swing lane on the ground, using the set's drift in the air.
      const drift=p.y>0 ? .88*ballSpeed : 0
      const pace=(distance:number,velocity:number)=>clamp(distance*9+velocity*drift,-maxSpeed,maxSpeed)
      p.vx+=clamp(pace(clamp(x,-width-3.8,width+3.8)-p.x,ball.velocity.x)-p.vx,-response,response)
      p.vz+=clamp(pace(z-p.z,ball.velocity.z)-p.vz,-response,response)
    } else {
      p.vx+=clamp(desired(clamp(x,-width-3.8,width+3.8)-p.x,braking)-p.vx,-response,response)
      p.vz+=clamp(desired(z-p.z)-p.vz,-response,response)
    }
    p.x+=p.vx*dt
    p.z=sign*Math.max(.40,(p.z+p.vz*dt)*sign)
    if (p.loading>0) {
      p.loading=Math.max(0,p.loading-dt)
      p.crouch=.17*Math.sin((1-p.loading/jumpLoad)*Math.PI*.78)
      if (!p.loading) {
        p.vy=Math.sqrt(2*gravity*volleyballTuning.jumpHeight[p.jumpKind??'normal'])
        p.y=.001; effect('sandStep',3,new Vector3(p.x,0,p.z))
      }
    } else if (p.y>0) {
      p.y+=p.vy*dt-.5*gravity*dt*dt; p.vy-=gravity*dt
      p.jumpPeak=Math.max(p.jumpPeak,p.y)
      p.crouch*=Math.exp(-20*dt)
      if (p.y<=0) {
        p.y=0; p.landing=.22; p.attackJump=false; effect('sandStep',Math.abs(p.vy),new Vector3(p.x,0,p.z)); p.vy=0
      }
    } else {
      p.landing=Math.max(0,p.landing-dt)
      const duck=p.expected==='receive' ? .052+clamp(.77-(prediction?.at.y??1),0,.13) : 0
      p.crouch=duck+.15*Math.sin(Math.PI*p.landing/.22)
      p.footstep+=Math.hypot(p.vx,p.vz)*dt
      if (p.footstep>.88) { p.footstep=0; effect('sandStep',Math.hypot(p.vx,p.vz)*.34,new Vector3(p.x,0,p.z)) }
    }
  }

  function note(p:Athlete,input:VolleyballGesture,interpreted:VolleyballHit|undefined,
    result:NonNullable<VolleyballDiagnostic['gesture']>['result'],reason?:NonNullable<VolleyballDiagnostic['gesture']>['reason']) {
    p.gesture={input,interpreted,result,reason}
  }

  function measuredPlan(i:number,kind:VolleyballHit,input:VolleyballGesture,gesture:Gesture) {
    const p=players[i]
    plan(i,kind,0,0,0,0,true)
    if (p.plan && p.plan.since===clock) {
      p.plan.input=input; p.plan.pulse=gesture
      note(p,input,kind,'accepted')
    }
  }

  function tryJump(i:number) {
    const p=players[i]
    const intent=p.jumpIntent
    if (intent===undefined) return
    // A high return can be attacked directly. Keep the low reception route
    // until the human explicitly requests a jump, including on first touch.
    if(phase==='rally'&&i===receiver&&slots[i].human>=0&&p.role==='receive'&&!p.dive&&recovery?.player!==i){
      const high=forecast('spike',defending)
      if(high&&high.at.y>1.98&&Math.abs(high.at.z)<depth*.60){
        attackPrediction=high
        p.role='attack'
      }
    }
    const role=p.role
    const plannedSet=touches===2 && impact?.kind==='set' &&
      slots[impact.player].human<0 && partner(impact.player)===i && slots[i].human>=0
    const opportunity=phase==='rally' && (role==='block' ? Math.abs(p.z)<2.9 : role==='attack' && attackPrediction &&
      attackPrediction.time<=(plannedSet?.79:.88) && Math.abs(attackPrediction.at.x-p.x)<3.15 && Math.abs(attackPrediction.at.z-p.z)<4.0)
    const kind=opportunity && (role==='block'||role==='attack') ? role :
      phase==='rally' && role==='waiting' && intent<=clock ? 'normal' : undefined
    if (kind && jump(p,kind)) {
      if (role==='block') {
        p.plan=undefined
        plan(i,'block',0,0,0,.25,true)
      }
      p.jumpIntent=undefined
      if (p.jumpPress) p.jumpPress={...p.jumpPress,kind,result:'accepted'}
    } else if (intent<=clock || phase!=='rally' || (role==='receive'||role==='set') && !waitingForTeammateSet(i)) {
      p.jumpIntent=undefined; p.missedJumps++
      if (p.jumpPress) p.jumpPress={...p.jumpPress,result:'rejected'}
    }
  }

  function swingPhase(p:Athlete,i:number):VolleyballSwingPhase|undefined {
    if (p.serveJumpAt!==undefined) return 'toss'
    if (p.jumpKind!=='attack' && p.jumpKind!=='serve') return
    if (p.loading>0) return 'takeoff'
    if (p.landing>0) return 'landing'
    if (p.y<=0) return
    if (p.offenseContact!==undefined) return clock-p.offenseContact<.11?'contact':'followThrough'
    if (p.plan && isVolleyAttack(p.plan.kind) && clock>=attackStart(p.plan)) return 'forward'
    if (p.swingFinishedAt!==undefined) return 'followThrough'
    if (p.attackJump || pendingJumpServe && i===server) return 'preparation'
  }

  function pose(i:number,dt:number) {
    const p=players[i], sample=p.timeline.sample(inputTime,false)
    const side=sideSign(slots[i].side)
    const gesture=sample && volleyballGesture(sample)
    if (!sample && p.phoneReach) { p.phoneReach=undefined; p.phoneVelocity.setScalar(0); p.strokeImpulse.setScalar(0) }
    const jumpServe=phase==='toss' && pendingJumpServe && i===server
    const aerialSpike=phase==='rally'&&p.attackJump
    const airborneAttack=jumpServe || aerialSpike
    if (p.plan && (clock>p.plan.until || isVolleyAttack(p.plan.kind)&&clock>attackStart(p.plan)+shotWindow(p.plan)
      || p.plan.motion && p.plan.kind!=='block' && !sample)) {
      if (p.plan.assisted && clock>=attackStart(p.plan)) finishSpike(p)
      if (isVolleyAttack(p.plan.kind) && clock>=attackStart(p.plan)) p.swingFinishedAt=clock
      if (p.plan.input) note(p,p.plan.input,p.plan.kind,'rejected',sample?'noContact':'stale')
      p.plan=undefined
    }
    if (sample && gesture && sample.time>p.lastSample && slots[i].human>=0) {
      if (sample.displacement) {
        const reach=new Vector3().copy(sample.displacement)
        const elapsed=(sample.time-p.lastSample)/1000
        if (p.phoneReach && elapsed>0 && elapsed<.08)
          p.phoneVelocity.lerp(movement.subVectors(reach,p.phoneReach).divideScalar(elapsed),1-Math.exp(-45*elapsed))
        p.phoneReach=reach
      }
      // Signed integration rejects alternating noise. Only admit a sustained
      // stroke if the measured hand is also travelling into the palm plane.
      const interval=(sample.time-p.lastSample)*.001
      if (interval>.08) p.strokeImpulse.setScalar(0)
      else {
        const decay=Math.exp(-interval/.14)
        p.strokeImpulse.multiplyScalar(decay)
        if (gesture.linear>.55) p.strokeImpulse.addScaledVector(gesture.acceleration,.14*(1-decay))
      }
      const palm=gesture.normal
      const following=p.strokeImpulse.dot(palm)>.105 && p.phoneVelocity.dot(palm)>.023
        && gesture.acceleration.dot(palm)>.55 && !gesture.windup
      if (following) {
        gesture.push=true
        if (palm.y>.68 && p.strokeImpulse.y>.095) gesture.lift=true
        if (palm.z>.52 && p.strokeImpulse.z>.095 && p.phoneVelocity.z>.018) {
          gesture.airStrike=true
          if (palm.y<.5 && p.strokeImpulse.y<-.028) gesture.attack=true
        }
      }
      p.lastSample=sample.time; p.hand=sample.hand
      const play=phase==='rally', serving=phase==='serve'&&i===server
      const chooseStroke=()=>{
        const pose=config.body?.get(slots[i].human)
        const height=ball.position.y-p.y
        if(!pose&&gesture.lift&&!gesture.attack&&height<1.65)return 'receive' as const
        if(!pose||gesture.attack)return volleyballIntent(gesture,height)
        const weight=pose.weight*Math.min(pose.confidence.left,pose.confidence.right)
        const level=1.42+(pose.left.y+pose.right.y)*.5
        return volleyballIntent(gesture,height+(level-height)*weight*.68)
      }
      const liftEdge=gesture.lift && !p.liftHeld
      if (gesture.lift) p.liftHeld=true
      else if (gesture.acceleration.y<2.8) p.liftHeld=false
      if (gesture.linear<.75 && gesture.angular<1 && p.strokeImpulse.length()<.08) {
        p.quietSince??=clock
        if (clock-p.quietSince>=.040) { p.strokeHeld=false; p.usedStroke=false; p.repeatReported=false }
      } else p.quietSince=undefined

      const active=p.plan
      const advance=airborneAttack ? gesture.airStrike : gesture.forwardStrike
      const preparing=!advance && (gesture.windup || p.phoneVelocity.z<-.065)
      if (active?.motion && active.kind!=='block') {
        const effort=(input:Gesture)=>input.angular+input.linear*.25
        if (airborneAttack && !active.assisted && isVolleyAttack(active.kind) && preparing && p.phoneVelocity.z<-.10) {
          p.plan=undefined
          p.swingFinishedAt=clock
        }
        else if ((!airborneAttack || advance) && (!active.pulse || effort(gesture)>effort(active.pulse))) {
          active.pulse=gesture
          // A real swing gathers speed over multiple sensor packets. A soft
          // first packet must not commit an otherwise strong swing to a tip.
          if (airborneAttack && active.kind==='tip' && aerialStrike(gesture)==='spike') {
            active.kind='spike'
            note(p,'attack','spike','accepted','forward')
          }
        }
        if (play && !airborneAttack && gesture.attack && (active.kind==='receive'||active.kind==='set'||active.kind==='tip')) {
          const attack=volleyballIntent(gesture,ball.position.y-p.y)
          if (attack!==active.kind) {
            active.kind=attack; active.input='attack'; active.until=clock+.17
            active.forwardAt=clock+.025
            p.offenseContact=undefined; p.swingFinishedAt=undefined; p.attackReach=undefined
            note(p,'attack',attack,'accepted')
          }
        }
      }
      if (airborneAttack) {
        if (preparing && !p.plan) {
          p.windup=true
          if (!p.usedStroke && !p.spikeFinish) {
            p.strokeHeld=false
            note(p,'attack',jumpServe?'jumpServe':'spike','rejected','preparation')
          }
        } else if (advance && !p.plan && !p.strokeHeld && !p.usedStroke && p.offenseContact===undefined) {
          const kind=jumpServe ? 'jumpServe' : aerialStrike(gesture)
          if (p.y<(jumpServe?.47:.17) || jumpServe && clock-started<earliestJumpServe)
            note(p,'attack',kind,'rejected','early')
          else {
            p.windup=false; p.strokeHeld=true
            measuredPlan(i,kind,'attack',gesture)
            note(p,'attack',kind,'accepted','forward')
          }
        } else if (!p.plan && !p.usedStroke && gesture.push) {
          note(p,'attack',jumpServe?'jumpServe':'spike','rejected','notForward')
        }
      } else if (liftEdge && play && !p.usedStroke && p.role!=='block') {
        const kind=p.dive?'receive':chooseStroke()
        if (p.plan?.motion && p.role==='receive') {
          p.plan.kind=kind; p.plan.input='lift'; p.plan.until=p.plan.since+volleyballTuning.receptionWindow
          note(p,'lift',kind,'accepted')
        }
        else if (!p.strokeHeld && !p.plan && !p.dive?.spent &&
          (p.dive || i===receiver || ball.position.distanceTo(movement.set(p.x,1.5+p.y,p.z))<2.1))
          measuredPlan(i,kind,'lift',gesture)
        if (p.plan?.input==='lift') p.strokeHeld=true
      } else if (!p.strokeHeld && !p.usedStroke && !p.plan) {
        if (serving && gesture.forward && !gesture.lift && p.phoneVelocity.z>-.065) {
          p.strokeHeld=true
          toss(i,'underhand',{kind:'underhand',power:0,aim:0,spin:0},true)
          const strike=p.plan as Plan|undefined
          if (strike) {
            strike.input='forward'; strike.pulse=gesture
            note(p,'forward','underhand','accepted')
          }
        } else if (play && p.expected!=='block' && gesture.push && !gesture.lift) {
          p.strokeHeld=true
          const input=gesture.attack?'attack':'push'
          const kind=p.dive ? 'receive' : chooseStroke()
          if (!p.dive?.spent && (p.dive || i===receiver || ball.position.distanceTo(movement.set(p.x,1.5+p.y,p.z))<2.1))
            measuredPlan(i,kind,input,gesture)
          else note(p,input,kind,'rejected','outOfReach')
        }
      }
    }
    const strike=p.plan
    const followingServe=p.jumpKind==='serve' && (p.offenseContact!==undefined || p.spikeFinish) && p.y>0
    const finishing=p.spikeFinish && clock-p.spikeFinish.at<.46 ? p.spikeFinish : undefined
    let kind=strike?.kind ?? (jumpServe||followingServe?'jumpServe':p.attackJump||finishing?'spike':p.expected)
    if (!strike && gesture && kind!=='block' && phase==='rally' && i===receiver && !airborneAttack && !followingServe && !finishing && !p.dive)
      kind=gesture.normal.z>.63 && ball.position.y-p.y>1.47 ? 'spike' : ball.position.y-p.y>1.52 ? 'set' : 'receive'
    let swing=airborneAttack && p.windup && (!strike||strike.motion) ? -.43 : 0
    if (strike && !strike.motion) {
      const progress=(clock-strike.hitAt)/Math.max(.12,strike.hitAt-strike.since)
      swing=.18*Math.sin(clamp(progress+.73,0,1.6)*Math.PI)-.11*Math.max(0,-progress)
    }
    const ballAhead=ball.position.y+ball.velocity.y*ballSpeed*.036-p.y
    // Both players and CPU can extend before impact. A snap of the wrist
    // or a brief downward acceleration no longer controls maximum reach.
    const high=airborneAttack && isVolleyAttack(kind) ? clamp((p.y-.22)/.67) : 0
    p.highReach=high
    const reach=kind==='receive'?1.02:isVolleyAttack(kind)?volleyballBody.contactHeight:1.82
    let adjustment=prediction && i===receiver && kind!=='block'
      ? clamp((prediction.at.y-p.y-reach)*.43,isVolleyAttack(kind)?-.37:-.24,kind==='receive'?.22:.15) : 0
    if (high) {
      const shoulder=volleyballBody.shoulderHeight+high*volleyballBody.shoulderLift-p.crouch
      const palmOffset=.20-.20*Math.max(0,(gesture?.normal.y??0)-.04)
      const outside=ballAhead+palmOffset-shoulder-.52-high*.23
      const target=clamp(outside,-.41,.18)
      adjustment+=(target-adjustment)*high
    }
    const finishedAt=p.offenseContact??p.swingFinishedAt
    const follow=finishedAt!==undefined&&p.y>0 ? clamp((clock-finishedAt)/.22) : 0
    const directional=isVolleyAttack(kind)
    const swingAge=strike && directional ? clock-attackStart(strike) : -1
    const effort=strike?.pulse ? strike.pulse.angular+strike.pulse.linear*.25 : 12
    const arcTime=strike?.assisted ? spikeArcTime(effort) : extensionTime
    const progress=clamp(swingAge/arcTime)
    const extension=progress*progress*(3-2*progress)
    const reaching=directional && (airborneAttack||followingServe||finishing||strike||gesture?.attack)
    if (reaching && (finishedAt===undefined||!p.attackReach)) {
      p.attackReach={
        forward:clamp(-(ball.position.z+ball.velocity.z*ballSpeed*.065-p.z)*side-.12,.41,.58),
        lateral:clamp(-(ball.position.x+ball.velocity.x*ballSpeed*.065-p.x)*side
          -(p.hand==='right'?-1:1)*volleyballBody.shoulderHalfWidth,-.17,.17),
      }
    }
    const recovery=finishing ? smoothSpike((clock-finishing.at-.23)/.23) : 0
    const descending=finishing ? smoothSpike((clock-finishing.at)/.21) : 0
    p.spikeCrouch=.24*descending*(1-recovery)
    p.spikeLean=.68*descending*(1-recovery)
    const attack:VolleyballArmSwing|undefined=reaching && p.attackReach ? {
      extension:finishedAt!==undefined && p.y>0 ? 1 : extension,
      forwardReach:p.attackReach.forward,
      lateralReach:p.attackReach.lateral,
      windupDepth:airborneAttack||followingServe||finishing ? -.51 : -.46,
      windupHeight:aerialSpike||finishing ? .67 : airborneAttack||followingServe ? .71 : .46,
      finish:finishing ? {from:finishing.wrist,down:descending,recover:recovery,lean:p.spikeLean} : undefined,
    } : undefined
    // The CPU chooses a face angle, effort and wrist turn. Solve those as
    // athlete-space inputs and exchange the same impulse as a tracked spike.
    const cpuFace=slots[i].human<0 && strike?.kind==='spike'
      ? new Vector3(strike.aim*.70,strike.pitch??-.20,1).normalize() : undefined
    const cpuGrip=cpuFace ? {
      q:new Quaternion().setFromUnitVectors(forward,cpuFace).multiply(stringsToPhone(p.hand)),
      hand:p.hand,omega:{x:0,y:0,z:0},acceleration:{x:0,y:0,z:0},time:0,epoch:0,
    } : undefined
    // Let the extension reach across the upper surface before using the
    // bottom of the allowed band, especially if the set is arriving fast.
    const preferredHeight=swingAge<arcTime+.048 ? .46 : .22
    const upperTarget=strike?.assisted && airborneAttack && swingAge>=0 && p.y>.28 ? upperSpikeTarget(
      new Vector3((p.x-ball.position.x)*side,ball.position.y-p.y,(p.z-ball.position.z)*side),
      spikeShoulder(p.hand,p.crouch,high),gesture?.normal??cpuFace??new Vector3(strike.aim,jumpServe?.10:-.17,1).normalize(),
      preferredHeight) : undefined
    if (attack && upperTarget) attack.guide=upperTarget.wrist
    // Real motion drives the wrists between contact windows as well as during them.
    const wristResponse=sample||airborneAttack ? 48 : 31
    const blockGrip=kind==='block' ? volleyballBlockGrip(sample??undefined,strike?.pitch,strike?.aim) : undefined
    const dive=p.dive?.pose, courtYaw=side===1 ? Math.PI : 0
    const handSample=sample && dive ? {...sample,q:new Quaternion().copy(sample.q)
      .premultiply(new Quaternion().setFromAxisAngle(up,courtYaw-dive.yaw))} : sample
    const body=dive?undefined:config.body?.get(slots[i].human)
    const prior=p.inertial
    p.hands=volleyballHands(kind,p.crouch+p.spikeCrouch,handSample??cpuGrip,swing,adjustment,prior??p.hands,1-Math.exp(-wristResponse*dt),high,follow,attack,blockGrip,dive)
    p.inertial=body?p.hands:undefined
    if(body){
      // A late camera frame cannot pull the attacking palm off the upper contact guide.
      const blend=(arm:ArmPose)=>{
        const strong=arm.hand===p.hand
        let amount=strong ? .46 : .93
        if(kind==='ready'||kind==='block')amount=.90
        else if(strong&&attack?.guide)amount=0
        else if(strong&&attack?.finish)amount=.12
        else if(kind==='receive'||kind==='set')amount=.36
        return fuseArm(arm,body,amount,volleyballBody.links)
      }
      p.hands=[blend(p.hands[0]),blend(p.hands[1])]
      if(kind==='set'||kind==='receive'){
        const [a,b]=p.hands
        const dy=clamp((a.wrist.y-b.wrist.y)*.42,-.07,.07)
        for(const arm of p.hands){
          const reach=new Vector3().copy(arm.wrist).sub(arm.shoulder)
          reach.y+=arm===a?-dy:dy
          const solved=solveArmReach(new Vector3().copy(arm.shoulder),reach,Math.sign(arm.shoulder.x),volleyballBody.links)
          arm.center=new Vector3().copy(arm.center).sub(arm.wrist).add(solved.wrist)
          Object.assign(arm,solved)
        }
      }
    }
    if (p.y>0) p.peakFingertip=Math.max(p.peakFingertip??0,p.y+volleyballFingertip(dominantArm(p),movement).y)
    p.surfaceActive=false
    if (kind==='ready' || (!strike && slots[i].human<0 && !attack)) {
      p.previous=undefined; p.previousKind=undefined; p.previousNormal=undefined; p.surface=undefined
      return
    }
    movement.set(p.x,p.y,p.z)
    turn.setFromAxisAngle(up,courtYaw)
    const handTurn=dive ? new Quaternion().setFromAxisAngle(up,dive.yaw) : turn
    const local=volleyballPlatform(kind,p.hands,p.hand,high)
    const current={a:local.a.applyQuaternion(handTurn).add(movement),b:local.b.applyQuaternion(handTurn).add(movement),radius:local.radius,
      pivot:local.pivot?.applyQuaternion(handTurn).add(movement)}
    const sameSurface=p.previousKind===kind || p.previousKind==='tip' && kind==='spike'
    const previous=sameSurface ? p.previous : undefined
    let normal=(blockGrip ? forward.clone().applyQuaternion(blockGrip) : directional && cpuFace ? cpuFace.clone() :
      gesture?.normal.clone() ?? (directional ? new Vector3(strike?.aim??0,kind==='jumpServe'?.10:-.14,1).normalize() : undefined))
      ?.applyQuaternion(turn)
    const previousNormal=sameSurface ? p.previousNormal : undefined
    p.previous=current; p.previousKind=kind; p.previousNormal=normal; p.surface=current
    let attackLog:Athlete['attackLog']
    let traceSample:VolleyballAttackDiagnostic['trace'][number]|undefined
    if (attack && normal && (airborneAttack||followingServe||finishing||strike)) {
      attackLog=p.attackLog
      if (!attackLog || !airborneAttack && !followingServe && !finishing && strike?.since!==attackLog.since) {
        attackLog=p.attackLog={origin:courtPosition(dominantArm(p).center,p,i),trace:[],normal:xyz(normal),
          incoming:xyz(ball.velocity),sampleAt:-Infinity,preparationOverlap:false,blockedOverlap:false,since:strike?.since,
          ignoredPreparation:0,ignoredBackOrEdge:0,ignoredOverlap:0}
      }
      attackLog.normal=xyz(normal)
      if (p.offenseContact===undefined) {
        attackLog.incoming={x:ball.velocity.x*ballSpeed,y:ball.velocity.y*ballSpeed,z:ball.velocity.z*ballSpeed}
        attackLog.intercept=attackPrediction ? xyz(attackPrediction.at) : undefined
      }
      if (clock>=attackLog.sampleAt && attackLog.trace.length<64) {
        attackLog.sampleAt=clock+dtFixed*3
        traceSample={palm:courtPosition(dominantArm(p).center,p,i),active:false}
        attackLog.trace.push(traceSample)
      }
      if (p.offenseContact===undefined && (!strike||swingAge<0)) {
        const gap=platformGap(ball.position,current), overlapping=gap===0
        if (!attackLog.preparationOverlap && (overlapping ||
          previous && gap<.4 && sweepPlatform(from,ball.position,previous,current)))
          attackLog.ignoredPreparation++
        attackLog.preparationOverlap=overlapping
      }
    }
    if (!strike) {
      if (phase==='rally' && p.usedStroke && !p.repeatReported && gesture?.push && platformGap(ball.position,current)===0) {
        p.repeatReported=true; p.duplicates++
      }
      return
    }
    if (p.dive && (p.dive.spent || p.dive.age<.14 || p.dive.age>.58)) return
    if ((phase!=='rally' && (phase!=='toss' || i!==server)) || clock-atContact<.075) return
    if (kind==='block' && (p.y<.14 || p.loading>0)) return
    if (kind==='jumpServe' && (p.y<.47 || clock-started<earliestJumpServe)) return
    if (directional ? swingAge<=0 || swingAge>shotWindow(strike) : !strike.motion && clock<strike.hitAt-(kind==='block'?.095:.12)) return
    if (phase==='toss' && clock-started<(kind==='underhand'?.02:.17)) return
    if (phase==='rally' && kind==='block' && [current.a,current.b].some(hand=>Math.abs(hand.z)<.073 && Math.abs(hand.x)<width && hand.y>net-.15 && hand.y<net+.028)) {
      point(opposite(slots[i].side),words('Toque de red','Net fault'))
      return
    }
    if (phase==='rally' && kind!=='block' && ball.position.z*side<-.05) return
    p.surfaceActive=true
    if (attackLog) {
      attackLog.activeAt??=clock
      if (traceSample) traceSample.active=true
    }
    const allowance=high>.3 && previous ? .036*high : 0
    const palm=directional && normal ? sweepAttackPalm(from,ball.position,previous??current,current,
      previousNormal??normal,normal,-side,allowance) : undefined
    if (attackLog) {
      if (palm?.ignored==='backOrEdge') attackLog.ignoredBackOrEdge++
      const overlap=palm?.ignored==='overlap'
      if (overlap && !attackLog.blockedOverlap) attackLog.ignoredOverlap++
      attackLog.blockedOverlap=overlap
    }
    let hit=palm ? palm.hit : sweepPlatform(from,ball.position,previous??current,current) ??
      (allowance ? sweepPlatform(from,ball.position,previous??current,current,allowance) : undefined)
    if(body && kind==='block' && current.a.distanceTo(current.b)>.38){
      // A raised wrist and a low wrist must not create an invisible wall between them.
      const palmHit=(key:'a'|'b')=>{
        const start=(previous??current)[key],end=current[key],r=current.radius
        return sweepPlatform(from,ball.position,{a:start,b:start,radius:r},{a:end,b:end,radius:r},allowance)
      }
      const a=palmHit('a'),b=palmHit('b')
      hit=a&&b?(a.t<=b.t?a:b):a??b
    }
    if (strike.assisted) {
      if (hit && -hit.radial.y*radius<Math.max(spikeTop,radius*preferredHeight)) hit=undefined
      if (!airborneAttack || progress<.76 || p.y<=.28) return
      const correction=upperTarget?.wrist.distanceTo(dominantArm(p).wrist)??Infinity
      if (!hit && attack && upperTarget && correction<=spikeWristCorrection) {
        // Fit the joint-bounded hand to the upper pad at this tick. The ball
        // stays at its integrated position. Only the hand receives a correction.
        const radial=upperTarget.outward.clone().negate().applyQuaternion(turn)
        const point=ball.position.clone().addScaledVector(radial,-radius)
        const wristWorld=upperTarget.wrist.clone().applyQuaternion(turn).add(new Vector3(p.x,p.y,p.z))
        p.hands=volleyballHands(kind,p.crouch,sample??cpuGrip,swing,adjustment,p.hands,1,high,0,
          {...attack,extension:1,guide:upperTarget.wrist,exact:true})
        const carry=previous?.pivot ? wristWorld.clone().sub(previous.pivot) : new Vector3()
        hit={t:1,point,radial,lever:point.clone().sub(wristWorld),assistance:correction,carry}
      }
    }
    if (!hit) return
    if (!strike.assisted && hit.assistance>0 && movement.copy(hit.carry).sub(ball.position).add(from).dot(hit.radial)<=0) return
    const at=from.clone().lerp(ball.position,hit.t)
    if (p.dive && at.y<radius) return
    // The correction positions the hand and is never counted as stroke velocity.
    const velocity=strike.assisted && current.pivot && previous?.pivot
      ? current.pivot.clone().sub(previous.pivot).divideScalar(dt) : hit.carry.divideScalar(dt)
    if(body && p.inertial && previous && prior){
      // Remove camera-only displacement from the contact velocity, including reacquisition.
      const raw=volleyballPlatform(kind,p.inertial,p.hand,high)
      const old=volleyballPlatform(kind,prior,p.hand,high)
      const fraction=clamp(new Vector3().subVectors(hit.point,current.a).dot(new Vector3().subVectors(current.b,current.a))/Math.max(.0001,current.a.distanceToSquared(current.b)))
      const delta=raw.a.lerp(raw.b,fraction).sub(old.a.lerp(old.b,fraction)).applyQuaternion(handTurn)
      velocity.copy(delta).divideScalar(dt).add(new Vector3(p.vx,p.vy,p.vz))
    }
    if (high && strike.motion) velocity.lerp(p.phoneVelocity.clone().applyQuaternion(turn),.48)
    if (palm?.face) normal=palm.face
    else if (strike.motion && gesture && normal && previousNormal) normal.lerp(previousNormal,1-hit.t).normalize()
    const pulse=strike.pulse
    const pulseWindow=strike.kind==='receive' ? volleyballTuning.receptionWindow : .17
    const retained=pulse && gesture ? directional
      ? clamp((shotWindow(strike)-swingAge)/.070)*.82 : clamp(1-(clock-strike.since)/pulseWindow)*.72 : 0
    if (kind==='block' && normal && (hit.radial.dot(normal)<.12 || movement.copy(ball.velocity).sub(velocity).dot(normal)>=-.15)) return
    const surface=kind==='block' && normal
      ? measuredVolleySurface(kind,normal,movement.setScalar(0),movement,velocity,hit.radial)
      : strike.motion && gesture && normal
      ? measuredVolleySurface(strike.kind,normal,gesture.acceleration.lerp(pulse?.acceleration??gesture.acceleration,retained).applyQuaternion(turn),
        gesture.omega.lerp(pulse?.omega??gesture.omega,retained).applyQuaternion(turn),velocity,hit.radial,hit.lever)
      : cpuFace
        ? measuredVolleySurface(strike.kind,cpuFace.clone().applyQuaternion(turn),
          cpuFace.clone().multiplyScalar(21+strike.power*15).applyQuaternion(turn),
          new Vector3().crossVectors(up,cpuFace).multiplyScalar(strike.spin*25).applyQuaternion(turn),
          velocity,hit.radial,hit.lever)
        : virtualVolleySurface(strike.kind,strike.power,strike.aim,strike.spin,side,hit.radial,velocity,strike.placement,strike.pitch)
    if (contact(i,strike.kind,surface,hit.point,at,hit.assistance)) {
      if (strike.motion && strike.kind!=='block') p.usedStroke=true
      p.plan=undefined; p.surfaceActive=false
    }
  }

  function advance(dt:number) {
    clock+=dt; fade=Math.max(0,fade-dt*2.7)
    if (phase==='finished') return
    if (netRipple) {
      netRipple.age+=dt
      if (netRipple.age>.60) netRipple=undefined
    }
    if (phase==='rally') {
      if (clock>=nextForecast) { chooseReceive(); nextForecast=clock+.050 }
    }
    from.copy(ball.position)
    if (phase!=='serve') {
      if (flutter) flutter+=dt
      flyVolleyball(ball,dt,flutter,true,ballSpeed)
      if (Math.abs(ball.position.x)>standOffset-radius && Math.abs(ball.position.z)<standEnd && ball.position.y<5 && ball.velocity.x*ball.position.x>0) {
        effect('stands',Math.abs(ball.velocity.x))
        ball.position.x=Math.sign(ball.position.x)*(standOffset-radius)
        ball.velocity.x*=-.39
      }
    }
    if (phase==='rally') {
      const hit=volleyballNet(from,ball.position)
      const sign=sideSign(attacking)
      if (!hit && from.z*sign>0 && ball.position.z*sign<=0) serveCrossed=true
      if (hit) {
        if (hit.kind==='outside'||hit.kind==='antenna'||hit.kind==='under')
          point(opposite(attacking),hit.kind==='antenna'?words('Antena','Antenna'):words('Fuera del espacio de paso','Outside crossing space'),new Vector3(hit.x,0,hit.z))
        else if ('surface' in hit) {
          const direction=Math.sign(ball.velocity.z)
          ball.position.set(hit.x,hit.y,hit.z)
          const speed=reboundVolleyballNet(ball,hit)
          ball.position.y+=hit.ny*.003
          ball.position.z+=hit.nz*.003
          netRipple={x:hit.x,y:hit.y,age:0,strength:clamp(speed/13,.15,1),direction}
          effect(hit.kind,speed)
          nextForecast=0
        }
      }
    }
    players.forEach((_,i)=>move(i,dt))
    if (phase==='rally') {
      for (const side of [0,1] as const) {
        const first=players[side], second=players[side+2]
        const dx=second.x-first.x, dz=second.z-first.z
        const distance=Math.hypot(dx,dz)
        if (distance<.74 && !first.dive && !second.dive) {
          const support=receiver===side ? second : first
          support.x=clamp(support.x+(support===second ? 1 : -1)*Math.sign(dx||1)*Math.min(.74-distance,2.1*dt),-width-3.8,width+3.8)
        }
      }
    }
    players.forEach((_,i)=>{ tryJump(i); cpu(i); pose(i,dt) })
    if (ball.position.y<=radius && ball.velocity.y<0 && phase!=='serve') {
      if (phase==='rally'||phase==='toss') {
        const grounded=ball.position.clone().lerp(from,
          clamp((radius-ball.position.y)/Math.max(.000001,from.y-ball.position.y)))
        const inside=Math.abs(grounded.x)<=width+radius*.3&&Math.abs(grounded.z)<=depth+radius*.3
        if (phase==='toss' || inside&&impact&&isServe(impact.kind)&&grounded.z*sideSign(attacking)>=0)
          point(opposite(served),words('Falta de saque','Service fault'))
        else if (!inside) point(opposite(attacking),words('OUT','OUT'),grounded)
        else point(grounded.z>=0?1:0,impact&&isServe(impact.kind)&&grounded.z*sideSign(attacking)<0 ? words('Saque directo','Ace') : words('Balón al suelo','Ball down'))
      }
      if (Math.abs(ball.velocity.y)>.48) { effect('sandBall',Math.abs(ball.velocity.y)); bounceVolleyball(ball) }
      else { ball.position.y=radius; ball.velocity.y=0; ball.velocity.multiplyScalar(1-dt*8*ballSpeed) }
    }
    if (phase==='point' && clock-started>=2) {
      if (winner!==undefined) {phase='finished';out=undefined;audio.push({kind:'result',clip:winner===home?'win':'lose'});events.emit('win')}
      else {reset();fade=1}
    }
  }

  reset(); say('start')
  return {
    step(dt,nowMs) {
      if(config.body&&nowMs!==undefined)config.players.forEach((_,index)=>{
        if(config.body!.takeJump(index,nowMs))this.act(index,{kind:'jump',power:0,aim:0,spin:0})
      })
      if (!Number.isFinite(dt) || dt<=0) return
      remainder+=Math.min(.125,dt)
      const end=nowMs ?? (clock+remainder)*1000
      while (remainder+1e-10>=dtFixed) {
        remainder-=dtFixed
        inputTime=end-remainder*1000
        advance(dtFixed)
      }
    },
    track(index, sample:MotionPose|null,receivedMs) {
      const i=volleyballSlot(index,config.volleyballTogether), p=players[i]
      if (!p) return
      if (!sample) p.timeline.clear()
      if (!sample || p.timeline.push(sample,receivedMs)==='reset') {
        if (p.plan?.input) note(p,p.plan.input,p.plan.kind,'rejected','stale')
        p.previous=undefined; p.previousNormal=undefined; p.lastSample=-Infinity
        // A transport gap invalidates the sweep and pending input, not a held gesture.
        // Only a new quiet sample can rearm a stroke.
        p.quietSince=undefined; p.phoneReach=undefined; p.phoneVelocity.setScalar(0); p.strokeImpulse.setScalar(0)
        if (p.plan?.motion && p.plan.kind!=='block') {
          if (p.plan.assisted && clock>=attackStart(p.plan)) finishSpike(p)
          if (isVolleyAttack(p.plan.kind) && clock>=attackStart(p.plan)) p.swingFinishedAt=clock
          p.plan=undefined
        }
      }
    },
    act(index,a) {
      const i=volleyballSlot(index,config.volleyballTogether)
      const p=players[i]
      if (!p || slots[i].human!==index || phase==='point' || phase==='finished') return
      if (a.kind==='jump') {
        if (clock-p.takeoff<.65 || p.jumpIntent!==undefined || p.serveJumpAt!==undefined || p.loading>0 || p.y>0) return
        const pressedAt=Math.round(clock*1000)
        if (phase==='serve' && i===server && p.landing===0) {
          p.jumpPress={pressedAt,kind:'serve',result:'accepted'}
          toss(i,'jumpServe',undefined,true)
        } else if (phase==='rally') {
          p.jumpPress={pressedAt,result:'buffered'}
          p.jumpIntent=clock+(waitingForTeammateSet(i) ? .78 : volleyballTuning.jumpBuffer)
          tryJump(i)
        } else {
          p.jumpPress={pressedAt,result:'rejected'}
          p.missedJumps++
        }
        return
      }
      if (phase==='serve' && i===server) {
        const kind=contacts.find(k=>k===a.kind && k!=='jumpServe' && isServe(k)) ?? (Math.abs(a.spin)>.42?'overhand':'underhand')
        toss(i,kind,a)
      } else if (phase==='toss' && pendingJumpServe && i===server && a.kind==='spike') {
        plan(i,'jumpServe',a.power,a.aim,a.spin,Math.max(0,jumpServeStrike-(clock-started)))
      } else if (phase==='rally' && i===receiver && a.kind!=='block') {
        const kind=contacts.find(k=>k===a.kind&&!isServe(k)) ?? cue()
        plan(i,kind,a.power,a.aim,a.spin,.12)
      }
    },
    drainCourtEvents() { return audio.splice(0) },
    drainVolleyballContacts() { return contactPulses.splice(0) },
    frame(diagnostics=false): GameFrame {
      const current=phase==='serve'||phase==='toss'?server:receiver
      const entities=players.map((p,i):Entity=>({
        ...avatar('p'+i,slots[i],p.x,p.z,p.plan?.kind || (phase==='toss'&&pendingJumpServe&&i===server?'jumpServe':p.expected)),
        y:p.y,crouch:p.crouch+(p.spikeCrouch??0),airborne:p.y>0,
        volleyballFollowThrough:p.spikeLean,
        volleyballDive:p.dive?.pose,
        avatar:slots[i].avatar,faceKey:slots[i].name,hands:p.hands,body:config.body?.get(slots[i].human),
        expression:winner!==undefined?(slots[i].side===winner?'celebrate':'defeat')
          : pointWinner!==undefined ? (slots[i].side===pointWinner?'happy':'frustrated') : phase==='rally'?'focus':'ready',
      }))
      const ballEntity:Entity={id:'ball',kind:'ball',...xyz(ball.position),rotation:{x:ball.rotation.x,y:ball.rotation.y,z:ball.rotation.z,w:ball.rotation.w}}
      const status=phase==='finished'||phase==='point'?notice:
        phase==='serve'||phase==='toss'?words('Saque · '+slots[server].name,'Serve · '+slots[server].name) :
          words(slots[current].name+' · '+ownTouches()+' / 3 toques',slots[current].name+' · '+ownTouches()+' / 3 touches')
      return {entities:[ballEntity,...entities],scores:([0,1] as Side[]).map(side=>({label:sideName(slots,side),value:String(score[side])})),
        status,hint:phase==='serve'?words('Balancea hacia delante para sacar de abajo o pulsa SALTAR para iniciar un saque en salto.','Swing forward for an underhand serve or press JUMP to start a jump serve.'):
          phase==='rally'?words('Orienta las manos y elige tu golpe. Máximo tres toques.','Angle your hands and choose your shot. Three touches maximum.') : notice,
        activePlayer:slots[current].human,finished:phase==='finished',winner:phase==='finished'&&winner!==undefined?sideWinner(slots,winner):undefined,event:events.current,
        volleyball:{inPlay:phase==='rally'||phase==='toss',server,touches:ownTouches(),target,winner:phase==='finished'?winner:undefined,
          out,fade,netRipple:netRipple&&{...netRipple},expected:phase==='rally'?cue():undefined,impact,
          velocity:xyz(probeFrom.copy(ball.velocity).multiplyScalar(ballSpeed)),spin:xyz(probeFrom.copy(ball.spin).multiplyScalar(ballSpeed)),
          magnus:xyz(magnusAcceleration(ball,beachBall,probeFrom).multiplyScalar(ballSpeed**2)),
          trajectory:diagnostics && phase==='rally' ? flight.slice(0,flightLength).filter((_,i)=>i%3===0).map(f=>xyz(f.at)) : [],
          diagnostics:players.flatMap((p,player)=>slots[player].human<0&&!diagnostics?[]:[{
            player,human:slots[player].human>=0,role:p.role,state:p.dive ?
              p.dive.age<.34?'diving':p.dive.pose.sliding?'sliding':'rising' : p.loading>0?'loading':p.y>0?'airborne':p.landing>0?'landing':'ground',
            gesture:p.gesture,jump:p.jumpPress,jumpPeak:p.jumpPeak,
            handAboveNet:p.y+Math.max(p.hands[0].center.y,p.hands[1].center.y)-net,
            swingPhase:swingPhase(p,player),phoneSpeed:p.phoneVelocity.length(),
            shoulders:diagnostics ? p.hands.map(hand=>courtPosition(hand.shoulder,p,player)) as VolleyballDiagnostic['shoulders'] : undefined,
            handsRelativeToBall:diagnostics ? p.hands.map(hand=>xyz(new Vector3().copy(courtPosition(hand.center,p,player))
              .sub(ball.position))) as VolleyballDiagnostic['handsRelativeToBall'] : undefined,
            arm:diagnostics ? armDiagnostic(p,player) : undefined,peakFingertip:p.peakFingertip,maxHandReach:volleyballBody.maxPalmReach,
            attack:diagnostics && p.attackLog ? {...p.attackLog,trace:p.attackLog.trace.slice()} : undefined,
            missedJumps:p.missedJumps,duplicates:p.duplicates,
            surface:p.surface&&{a:xyz(p.surface.a),b:xyz(p.surface.b),radius:p.surface.radius,gap:platformGap(ball.position,p.surface),active:p.surfaceActive,
              allowance:(p.highReach??0)>.3 ? .036*(p.highReach??0) : 0},
          }])},
      }
    },
  }
}
