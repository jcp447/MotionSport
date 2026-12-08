import { Quaternion, Vector3 } from 'three'
import type { Action, Entity, GameConfig, GameEngine, GameFrame } from '../core/types'
import type { TennisEvent, TennisEffect } from '../core/tennisEvents'
import { beachCourt, volleyballSlot, type VolleyballFrame, type VolleyballHit } from '../core/volleyball'
import type { ArmPose, MotionPose } from '../motion/types'
import { PoseTimeline } from '../motion/timeline'
import { volleyballGesture, volleyballHands, volleyballPlatform } from '../motion/volleyballHands'
import { makeBall, gravity, xyz } from './ballPhysics'
import { makeOpponentPicker } from './courtRoster'
import { reboundInStadium } from './tennisCourt'
import { avatar, clamp, Events, opposite, sideName, sideSign, sideWinner, skill, words, type Side, type Slot } from './sportTools'
import { bounceVolleyball, flyVolleyball, reboundVolleyballNet, sweepPlatform, volleyballNet, volleyLaunch,
  type Platform, type VolleyStroke } from './volleyballPhysics'

const {width,depth,net,radius}=beachCourt
const selectOpponents = makeOpponentPicker()
const dtFixed = 1/120
const contacts = ['underhand','overhand','float','jumpServe','receive','set','spike','tip','block'] as const
const jumping = (kind: VolleyballHit) => kind==='spike' || kind==='block' || kind==='jumpServe'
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

type Plan = VolleyStroke & { since: number; hitAt: number; until: number; motion: boolean }
type Intercept = { time:number; at:Vector3 }
interface Athlete {
  x:number; z:number; y:number; vx:number; vz:number; vy:number; crouch:number; loading:number; landing:number
  hands:[ArmPose,ArmPose]; plan?:Plan; previous?:Platform; expected:VolleyballHit|'ready'; footstep:number
  timeline:PoseTimeline; hand:'right'|'left'; lastSample:number; lastGesture:number
}
function roster(config: GameConfig): Slot[] {
  const available = selectOpponents(config,4)
  const people = new Map(config.players.slice(0,4).map((player,human)=>[volleyballSlot(human,config.volleyballTogether),{player,human}]))
  return Array.from({length:4},(_,i)=>{
    const human = people.get(i), side = (i%2) as Side
    if (human) return {...human.player,human:human.human,side}
    const {name,avatar}=available.shift()!
    return {id:'ai'+i,name,side,human:-1,color:side?'#f47767':'#439da7',avatar}
  })
}

export function createGame(config: GameConfig): GameEngine {
  const slots = roster(config), level = skill(config.difficulty), score = [0,0], events = new Events(), audio: TennisEvent[] = []
  const players: Athlete[] = slots.map((slot,i)=>({x:i<2 ? -1.65 : 1.65,z:sideSign(slot.side)*(i<2 ? 5 : 2.5),
    y:0,vx:0,vz:0,vy:0,crouch:0,loading:0,landing:0,footstep:0,hands:volleyballHands('ready',0),
    expected:'ready',timeline:new PoseTimeline(),hand:'right',lastSample:-Infinity,lastGesture:-Infinity}))
  const target = config.volleyballPoints ?? (config.mode==='training' ? 5 : 15)
  const ball = makeBall(), probe = makeBall(), from = new Vector3(), movement=new Vector3()
  const turn = new Quaternion()
  const near = config.players.findIndex(p=>p.id==='local')
  const home = slots[Math.max(0,volleyballSlot(Math.max(0,near),config.volleyballTogether))].side
  const serveOrder = [0,-1]
  let phase: 'serve'|'toss'|'rally'|'point'|'finished' = 'serve'
  let clock=0, inputTime=0, remainder=0, started=0, served:Side=0, server=0, receiver=0, defending:Side=1
  let attacking:Side=0, last=-1, touches=0, lastTouch=-1, atContact=-Infinity, flutter=0, nextForecast=0
  let winner:Side|undefined, pointWinner:Side|undefined, out:VolleyballFrame['out'], impact:VolleyballFrame['impact']
  let prediction:Intercept|undefined, headingOut=false, servingKind:VolleyballHit='underhand', fade=0
  let notice=words('Saque','Serve')

  const effect = (kind:TennisEffect,speed:number,at=ball.position)=>audio.push({kind,speed,at:xyz(at),spin:ball.spin.length()})
  const say = (...clips:string[]) => audio.push({kind:'call',clips})

  function reset() {
    phase='serve'; started=clock; touches=0; lastTouch=last=-1; atContact=-Infinity
    flutter=0; prediction=undefined; headingOut=false; out=undefined; pointWinner=undefined; defending=opposite(served)
    players.forEach((p,i)=>{
      Object.assign(p,{x:(i<2?-1:1)*1.75,z:sideSign(slots[i].side)*(i===server ? depth+.45 : i<2 ? 5.05 : 2.75),
        y:0,vx:0,vz:0,vy:0,loading:0,landing:0,crouch:0,expected:'ready',plan:undefined,previous:undefined})
    })
    ball.position.set(players[server].x,1.10,players[server].z-sideSign(served)*.42)
    ball.velocity.setScalar(0); ball.spin.setScalar(0)
    notice=words('Saque','Serve')
  }
  function point(side:Side, reason:ReturnType<typeof words>, position?:Vector3) {
    if (phase==='point'||phase==='finished') return
    pointWinner=side; score[side]++; started=clock; phase='point'; prediction=undefined; flutter=0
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

  function forecast(kind:VolleyballHit, side:Side): Intercept|undefined {
    probe.position.copy(ball.position); probe.velocity.copy(ball.velocity); probe.spin.copy(ball.spin)
    headingOut=false
    const sign=sideSign(side)
    const desired=kind==='receive' ? .92 : kind==='set' ? 1.76 : 2.78
    let best:Intercept|undefined, error=Infinity
    for (let k=1;k<=86;k++) {
      const t=k/30
      flyVolleyball(probe,1/30,flutter ? flutter+t : 0,false)
      const p=probe.position
      if (p.y<radius || Math.abs(p.x)>width+2.25 || Math.abs(p.z)>depth+2.2) {
        headingOut=Math.abs(p.x)>width+.36 || Math.abs(p.z)>depth+.48
        break
      }
      if (p.z*sign<.14 || probe.velocity.y>1.3) continue
      const deviation=Math.abs(p.y-desired)+t*.045
      if (p.y<.34 || p.y>(kind==='spike' ? 3.43 : kind==='set' ? 2.27 : 1.69) || deviation>=error) continue
      error=deviation
      best={time:t,at:p.clone()}
    }
    return best
  }

  function chooseReceive() {
    const kind=cue(), a=defending, b=defending+2
    prediction=forecast(kind,defending)
    if (touches && attacking===defending && last>=0) receiver=partner(last)
    else if (prediction) {
      const at=prediction.at
      const cost=(i:number)=>Math.hypot(players[i].x-at.x,players[i].z-at.z-sideSign(defending)*.49)
        +(slots[i].human>=0 ? -.38 : 0)
      const other=receiver===a ? b : a
      if (receiver!==a && receiver!==b) receiver=cost(a)<=cost(b)?a:b
      else if (cost(other)+.35<cost(receiver) && prediction.time>.27) receiver=other
    } else receiver=a
  }

  function jump(p:Athlete) {
    if (p.y>0 || p.loading>0 || p.landing>0) return
    p.loading=.15
  }
  function plan(i:number,kind:VolleyballHit,power:number,aim:number,spin:number,tilt:number,
    lead:number,motion=false,quality=1) {
    const p=players[i]
    if (p.plan && clock<p.plan.until && (p.plan.kind===kind || p.expected!==kind)) return
    p.plan={ kind,power:clamp(power),aim:clamp(aim,-1,1),spin:clamp(spin,-1,1),tilt,quality,
      since:clock,hitAt:clock+lead,until:clock+lead+(motion ? .23 : .28),motion }
    if (jumping(kind)) jump(p)
    effect('swing',3+power*7,ball.position)
  }
  function toss(i:number,kind:VolleyballHit,action:Action,tilt:number,motion=false) {
    servingKind=kind
    const p=players[i], sign=sideSign(slots[i].side)
    const lead=kind==='underhand' ? .21 : kind==='jumpServe' ? .52 : .39
    plan(i,kind,action.power,action.aim,action.spin,tilt,lead,motion)
    const h=volleyballPlatform(kind,volleyballHands(kind,0,p.timeline.sample(inputTime,false)??undefined),p.hand)
    ball.position.set(p.x-sign*h.a.x,h.a.y, p.z-sign*Math.max(.28,h.a.z))
    ball.velocity.set(0,kind==='jumpServe' ? 4.65 : kind==='underhand' ? 1.12 : 2.06,0)
    ball.spin.setScalar(0); last=i; started=clock; phase='toss'
    audio.push({kind:'live'})
  }

  function contact(i:number, shot:VolleyStroke, pointAt:Vector3, centerAt:Vector3) {
    const side=slots[i].side, own=sideSign(side), blocking=shot.kind==='block'
    if (phase==='rally') {
      if (blocking && (side===attacking || Math.abs(centerAt.z)>.97 || centerAt.y<net-.10)) return false
      if (!blocking && side!==defending) return false
      const call=volleyballTouch(side===attacking?touches:0,lastTouch,i,blocking)
      if (call.fault) {
        point(opposite(side),call.fault==='doubleContact'?words('Doble toque','Double contact'):words('Cuatro toques','Four hits'))
        return true
      }
      touches=call.count
      lastTouch=call.last
    } else touches=0
    const keep=shot.kind==='receive'||shot.kind==='set'
    defending=keep ? side : opposite(side)

    ball.position.copy(centerAt)
    const teamMate=players[partner(i)]
    const speed=ball.velocity.length()
    volleyLaunch(ball,shot,own,{x:teamMate.x,y:teamMate.y,z:teamMate.z})
    flutter=shot.kind==='float' ? dtFixed : 0
    impact={kind:shot.kind,player:i,at:xyz(pointAt)}
    notice=label[shot.kind]; phase='rally'; atContact=clock
    attacking=side; last=i; nextForecast=0
    effect(shot.kind==='receive' ? 'forearms' : shot.kind==='set' ? 'fingertips' : shot.kind==='block' ? 'block' : 'volleyHit',
      Math.max(speed*.55,ball.velocity.length()),pointAt)
    events.emit('hit')
    return true
  }

  function cpu(i:number) {
    const p=players[i], side=slots[i].side
    if (p.plan || slots[i].human>=0) return
    if (phase==='serve' && server===i && clock-started>1.0) {
      const kind=level>.7&&(score[0]+score[1])%2===1 ? 'jumpServe' : (score[0]+score[1])%3===0 ? 'underhand':'float'
      toss(i,kind,{kind,power:.65,aim:(Math.random()-.5)*.81,spin:kind==='float' ? 0 : .18},.11)
      return
    }
    if (phase!=='rally') return
    if (p.expected==='block') {
      const preparation = attacking===defending && touches===2 && side!==attacking ? prediction : undefined
      const t=preparation ? preparation.time+.15 : (sideSign(side)*.28-ball.position.z)/(ball.velocity.z||.00001)
      if (t>.07 && t<.66 && (preparation || ball.position.y+ball.velocity.y*t-gravity*t*t*.5>net-.12-.18*(1-level)))
        plan(i,'block',.42+level*.18,.24,0,.03,Math.max(.23,t),false,.79+level*.19)
      return
    }
    if (i!==receiver || !prediction || p.expected==='ready' || (headingOut && attacking!==side)) return
    let kind=cue()
    const lead=prediction.time, minimum=kind==='spike' ? .44 : .15
    if (lead>minimum+.13 || lead<.025) return
    if (kind==='spike' && (lead<.21 || (score[0]+score[1])%5===3)) kind='tip'
    const gap=players[opposite(side)].x+players[opposite(side)+2].x
    const error=(Math.random()-.5)*(1-level)
    const pressure = ball.velocity.length()*.005 + Math.abs(ball.position.x)*.011
    const late = Math.random() < (.055+pressure)*(1.55-level) ? .18+(1-level)*.14 : 0
    const attack = kind==='spike' || kind==='tip'
    const aiming = attack ? gap*.076*sideSign(side)+error*2.35 : error*.88
    plan(i,kind,kind==='spike' ? .66+level*.25 : .49+error*.2,clamp(aiming,-.97,.97),
      kind==='spike' ? .40+error*.23 : .04,kind==='receive' ? .10+error*.19 : error*.48,
      Math.max(.035,lead+error*.16+late),false,.74+level*.23-Math.min(.20,late))
  }

  function move(i:number,dt:number) {
    const p=players[i], slot=slots[i], sign=sideSign(slot.side)
    const active=phase==='rally' && i===receiver && defending===slot.side
    const opponentApproach=defending!==slot.side && attacking===defending && touches===2 ? prediction : undefined
    const nearNet = Math.abs(ball.position.z)<3.4 && ball.position.y>net-.14 && ball.velocity.z*sign>0
    const netTime = clamp((sign*.22-ball.position.z)/(ball.velocity.z||.00001),0,.22)
    const blockAim=opponentApproach ? opponentApproach.at.x*.89 : ball.position.x+ball.velocity.x*netTime
    const blocker = players[slot.side].z*sign-.16*Math.abs(players[slot.side].x-blockAim) <
      players[slot.side+2].z*sign-.16*Math.abs(players[slot.side+2].x-blockAim) ? slot.side : slot.side+2
    const block=phase==='rally' && i===blocker && i!==receiver && last>=0 && (opponentApproach || nearNet)
    let x=(i<2?-1:1)*1.75,z=sign*(i<2?5:3.2)
    if (phase==='toss' || phase==='serve') {
      if (i===server) { x=p.x; z=p.z }
    } else if (phase==='point' || phase==='finished') {
      x=p.x; z=p.z
    } else if (active && prediction) {
      const at=prediction.at
      const kind=cue(), hands=volleyballPlatform(kind,p.hands,p.hand)
      const offset=hands.a.clone().lerp(hands.b,.5)
      const blend=kind==='spike'? .67 : .52
      x=at.x + sign*offset.x*blend
      z=sign*clamp(at.z*sign+Math.max(.25,offset.z),.43,depth+1.20)
    } else if (block) {
      x=clamp(blockAim,-width,width); z=sign*.46
    } else if (phase==='rally' && prediction && defending===slot.side) {
      x=clamp((prediction.at.x>0?-1:1)*1.25+prediction.at.x*.25,-3.3,3.3)
      z=sign*(ownTouches()===1 ? 1.8 : ownTouches()===2 ? 4.4 : 3.55)
    }
    if (phase==='rally' && i!==receiver && Math.hypot(x-players[partner(i)].x,z-players[partner(i)].z)<.98)
      x+=x>=players[partner(i)].x ? .75 : -.75
    p.expected=phase==='serve' && i===server ? 'underhand' : block ? 'block' : active ? cue() : 'ready'
    const response=36*dt*(p.y>0?.36:1)
    const maxSpeed=7.1
    const desired=(delta:number)=>Math.sign(delta)*Math.min(maxSpeed, Math.sqrt(2*36*Math.abs(delta)))
    p.vx+=clamp(desired(clamp(x,-width-1.42,width+1.42)-p.x)-p.vx,-response,response)
    p.vz+=clamp(desired(z-p.z)-p.vz,-response,response)
    p.x+=p.vx*dt
    p.z=sign*Math.max(.40,(p.z+p.vz*dt)*sign)
    if (p.loading>0) {
      p.loading=Math.max(0,p.loading-dt)
      p.crouch=.17*Math.sin((1-p.loading/.15)*Math.PI*.78)
      if (!p.loading) { p.vy=4.55; p.y=.001; effect('sandStep',3,ball.position) }
    } else if (p.y>0) {
      p.y+=p.vy*dt-.5*gravity*dt*dt; p.vy-=gravity*dt
      p.crouch*=Math.exp(-20*dt)
      if (p.y<=0) {
        p.y=0; p.landing=.22; effect('sandStep',Math.abs(p.vy),new Vector3(p.x,0,p.z)); p.vy=0
      }
    } else {
      p.landing=Math.max(0,p.landing-dt)
      const duck=p.expected==='receive' ? .052+clamp(.77-(prediction?.at.y??1),0,.13) : 0
      p.crouch=duck+.15*Math.sin(Math.PI*p.landing/.22)
      p.footstep+=Math.hypot(p.vx,p.vz)*dt
      if (p.footstep>.88) { p.footstep=0; effect('sandStep',Math.hypot(p.vx,p.vz)*.34,new Vector3(p.x,0,p.z)) }
    }
  }

  function pose(i:number,dt:number) {
    const p=players[i], sample=p.timeline.sample(inputTime,false)
    if (p.plan && clock>p.plan.until) p.plan=undefined
    if (sample && sample.time>p.lastSample) {
      p.lastSample=sample.time; p.hand=sample.hand
      const g=volleyballGesture(sample)
      if (clock-p.lastGesture>.22 && (g.angular>2.65 || g.linear>4.4) && slots[i].human>=0) {
        p.lastGesture=clock
        if (phase==='serve' && i===server) {
          const kind=g.lift>7.5 && g.pitch>.18 ? 'jumpServe' : g.pitch>.15 ? (Math.abs(g.spin)<.18?'float':'overhand') : 'underhand'
          toss(i,kind,{kind,power:g.power,aim:g.aim,spin:g.spin},-g.pitch*.28,true)
        } else if (phase==='toss' && i===server && p.plan) {
          Object.assign(p.plan,{power:g.power,spin:g.spin,aim:g.aim,tilt:-g.pitch*.32})
        } else if (phase==='rally' && (i===receiver || p.expected==='block')) {
          let kind:VolleyballHit=p.expected==='block' ? 'block' : cue()
          if (kind==='spike' && g.power<.34) kind='tip'
          else if (kind==='receive' && ball.position.y>1.55 && g.lift>6 && Math.abs(g.pitch)>.20) kind='set'
          else if (kind==='set' && ball.position.y<1.32 && g.lift<3.6) kind='receive'
          if (g.lift>6 && (kind==='spike'||kind==='block')) jump(p)
          const tilt=kind==='set' ? g.pitch : g.pitch*.45
          plan(i,kind,g.power,g.aim,g.spin,tilt,kind==='spike' ? .30 : kind==='block' ? .22 : .055,true,.88)
        }
      }
    }
    const strike=p.plan, kind=strike?.kind ?? p.expected
    let swing=0
    if (strike && !strike.motion) {
      const progress=(clock-strike.hitAt)/Math.max(.12,strike.hitAt-strike.since)
      swing=.18*Math.sin(clamp(progress+.73,0,1.6)*Math.PI)-.11*Math.max(0,-progress)
    }
    const adjustment=prediction && i===receiver && !sample
      ? clamp((prediction.at.y-(p.y+(kind==='receive'?.91:1.75)))*.32,-.17,.13) : 0
    p.hands=volleyballHands(kind,p.crouch,sample??undefined,swing,adjustment)
    if (!strike) { p.previous=undefined; return }
    const local=volleyballPlatform(strike.kind,p.hands,p.hand)
    turn.setFromAxisAngle(new Vector3(0,1,0),slots[i].side===0?Math.PI:0)
    movement.set(p.x,p.y,p.z)
    const current={a:local.a.applyQuaternion(turn).add(movement),b:local.b.applyQuaternion(turn).add(movement),radius:local.radius}
    const previous=p.previous
    p.previous=current
    if (phase==='rally' && strike.kind==='block' && strike.motion && p.y>0 &&
      [current.a,current.b].some(hand=>Math.abs(hand.z)<.074 && Math.abs(hand.x)<width && hand.y>net-.18 && hand.y<net+.018)) {
      point(opposite(slots[i].side),words('Toque de red','Net fault'))
      return
    }
    if ((phase!=='rally' && (phase!=='toss' || i!==server)) || clock-atContact<(strike.kind==='block' ? .054 : .20) || !previous) return
    if ((!strike.motion||jumping(strike.kind)||phase==='toss') && clock<strike.hitAt-(strike.kind==='block'?.095:.12)) return
    if (phase==='toss' && clock-started<.13) return
    if (phase==='rally' && strike.kind!=='block' && (ball.position.z*sideSign(slots[i].side)<.03 || ball.velocity.y>1.5)) return
    if (strike.kind==='block' && Math.abs(p.z)<.60 && ball.position.z*sideSign(slots[i].side)<-.46) return
    const hit=sweepPlatform(from,ball.position,previous,current)
    if (!hit) return
    const at=from.clone().lerp(ball.position,hit.t)
    const travel=hit.carry.length()/dt
    const gap=hit.point.distanceTo(at)
    const impulse=beachCourt.mass*Math.abs(ball.velocity.y)
    const effort=(travel-2.0)*.023+(strike.kind==='receive' ? impulse*.023 : 0)
    const shot={...strike,power:clamp(strike.power+effort),
      aim:clamp(strike.aim+hit.carry.x/dt*.046,-1,1),quality:clamp(strike.quality-gap*.36,.50,1)}
    if (contact(i,shot,hit.point,at)) { p.plan=undefined; p.previous=undefined }
  }

  function advance(dt:number) {
    clock+=dt; fade=Math.max(0,fade-dt*2.7)
    if (phase==='finished') return
    if (phase==='rally') {
      if (clock>=nextForecast) { chooseReceive(); nextForecast=clock+.050 }
    }
    from.copy(ball.position)
    if (phase!=='serve') {
      if (flutter) flutter+=dt
      flyVolleyball(ball,dt,flutter)
      reboundInStadium(ball.position,ball.velocity,radius,(material,speed)=>effect(material,speed))
    }
    if (phase==='rally') {
      const hit=volleyballNet(from,ball.position)
      if (hit && clock-atContact>.045) {
        if (hit.kind==='outside'||hit.kind==='antenna'||hit.kind==='under')
          point(opposite(attacking),hit.kind==='antenna'?words('Antena','Antenna'):words('Fuera del espacio de paso','Outside crossing space'),ball.position)
        else {
          const speed=Math.abs(ball.velocity.z)
          ball.position.lerpVectors(from,ball.position,hit.t)
          reboundVolleyballNet(ball,hit.kind)
          if (ball.velocity.z*from.z>=0) defending=ball.position.z>=0?0:1
          // Release the sphere from the tape after an impact on its top edge.
          ball.position.z+=Math.sign(ball.velocity.z)*.025
          if (hit.kind==='tape' && ball.velocity.y>0) ball.position.y=Math.max(ball.position.y,net+radius+.008)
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
        if (distance<.74) {
          const support=receiver===side ? second : first
          support.x=clamp(support.x+(support===second ? 1 : -1)*Math.sign(dx||1)*Math.min(.74-distance,2.1*dt),-width-1.42,width+1.42)
        }
      }
    }
    players.forEach((_,i)=>{ cpu(i); pose(i,dt) })
    if (ball.position.y<=radius && ball.velocity.y<0 && phase!=='serve') {
      if (phase==='rally'||phase==='toss') {
        const grounded=ball.position.clone().lerp(from,
          clamp((radius-ball.position.y)/Math.max(.000001,from.y-ball.position.y)))
        const inside=Math.abs(grounded.x)<=width+radius*.3&&Math.abs(grounded.z)<=depth+radius*.3
        if (phase==='toss') point(opposite(served),words('Falta de saque','Service fault'))
        else if (!inside) point(opposite(attacking),words('OUT','OUT'),grounded)
        else point(grounded.z>=0?1:0,impact&&isServe(impact.kind)&&grounded.z*sideSign(attacking)<0 ? words('Saque directo','Ace') : words('Balón al suelo','Ball down'))
      }
      if (Math.abs(ball.velocity.y)>.48) { effect('sandBall',Math.abs(ball.velocity.y)); bounceVolleyball(ball) }
      else { ball.position.y=radius; ball.velocity.y=0; ball.velocity.multiplyScalar(1-dt*8) }
    }
    if (phase==='point' && clock-started>=2) {
      if (winner!==undefined) {phase='finished';out=undefined;audio.push({kind:'result',clip:winner===home?'win':'lose'});events.emit('win')}
      else {reset();fade=1}
    }
  }

  reset(); say('start')
  return {
    step(dt,nowMs) {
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
      if (!sample) { p.timeline.clear(); p.previous=undefined; p.lastSample=-Infinity; if (p.plan?.motion) p.plan=undefined }
      else if (p.timeline.push(sample,receivedMs)==='reset') { p.previous=undefined; p.lastSample=-Infinity; if (p.plan?.motion) p.plan=undefined }
    },
    act(index,a) {
      const i=volleyballSlot(index,config.volleyballTogether)
      if (!players[i] || phase==='point' || phase==='finished') return
      if (phase==='serve' && i===server) {
        const kind=contacts.find(k=>k===a.kind && isServe(k)) ?? (Math.abs(a.spin)>.42?'overhand':a.power>.82?'jumpServe':'underhand')
        toss(i,kind,a,0)
      } else if (phase==='rally' && (i===receiver || a.kind==='block' && defending===slots[i].side)) {
        const kind=contacts.find(k=>k===a.kind&&!isServe(k)) ?? cue()
        plan(i,kind,a.power,a.aim,a.spin,kind==='set' ? a.spin*.94 : 0,jumping(kind) ? .31 : .12)
      }
    },
    drainCourtEvents() { return audio.splice(0) },
    frame(): GameFrame {
      const current=phase==='serve'||phase==='toss'?server:receiver
      const entities=players.map((p,i):Entity=>({
        ...avatar('p'+i,slots[i],p.x,p.z,p.plan?.kind || (phase==='toss'?servingKind:p.expected)),
        y:p.y,crouch:p.crouch,airborne:p.y>0,
        avatar:slots[i].avatar,faceKey:slots[i].name,hands:p.hands,
        expression:winner!==undefined?(slots[i].side===winner?'celebrate':'defeat')
          : pointWinner!==undefined ? (slots[i].side===pointWinner?'happy':'frustrated') : phase==='rally'?'focus':'ready',
      }))
      const ballEntity:Entity={id:'ball',kind:'ball',...xyz(ball.position),rotation:{x:ball.rotation.x,y:ball.rotation.y,z:ball.rotation.z,w:ball.rotation.w}}
      const status=phase==='finished'||phase==='point'?notice:
        phase==='serve'||phase==='toss'?words('Saque · '+slots[server].name,'Serve · '+slots[server].name) :
          words(label[cue()].es+' · '+slots[current].name,label[cue()].en+' · '+slots[current].name)
      return {entities:[ballEntity,...entities],scores:([0,1] as Side[]).map(side=>({label:sideName(slots,side),value:String(score[side])})),
        status,hint:phase==='serve'?words('Eleva el móvil para sacar por arriba o realiza un balanceo bajo.','Raise the phone for an overhand serve or swing low.'):
          phase==='rally'?words('Recibe, coloca y remata. Máximo tres toques.','Receive, set and spike. Three touches maximum.') : notice,
        activePlayer:slots[current].human,finished:phase==='finished',winner:phase==='finished'&&winner!==undefined?sideWinner(slots,winner):undefined,event:events.current,
        volleyball:{inPlay:phase==='rally'||phase==='toss',server,touches:ownTouches(),target,winner:phase==='finished'?winner:undefined,
          out,fade,expected:phase==='rally'?cue():undefined,impact,velocity:xyz(ball.velocity),spin:xyz(ball.spin)},
      }
    },
  }
}
