import { afterEach, expect, it, vi } from 'vitest'
import { Quaternion, Vector3 } from 'three'
import { beachCourt, type VolleyballFrame } from '../src/core/volleyball'
import type { GameConfig } from '../src/core/types'
import { createGame } from '../src/games/volleyball'
import * as physics from '../src/games/ballPhysics'
import { flyVolleyball, sweepAttackPalm } from '../src/games/volleyballPhysics'
import { flatPhone, stringsToPhone } from '../src/motion/grip'

const config:GameConfig={sport:'volleyball',difficulty:'normal',mode:'quick',doubles:false,volleyballPoints:5,
  players:Array.from({length:4},(_,i)=>({id:'h'+i,name:'Human '+i,color:'#aad351'}))}
const timeStep=1/120
const press={kind:'jump',power:0,aim:0,spin:0}
const pitchAxis=new Vector3(1,0,0), yawAxis=new Vector3(0,1,0)
const directions=[
  ['front',0,-2.8],['back',0,2.8],['left',2.8,0],['right',-2.8,0],
  ['front-left diagonal',2.0,-2.0],['back-right diagonal',-2.0,2.0],
] as const

afterEach(()=>vi.restoreAllMocks())

function approachingSet(ball:physics.CourtBall,dx:number,dz:number) {
  // The rally engine is real. Only the delivered set is controlled so the
  // same attacker can meet it at the same elevation from different sides.
  const path=physics.makeBall()
  path.velocity.set(dx,5.6,dz)
  for(let n=0;n<102;n++) flyVolleyball(path,timeStep,0,false)
  ball.position.set(-1.54-path.position.x,3.35-path.position.y,-2.57-path.position.z)
  ball.velocity.set(dx,5.6,dz)
  ball.spin.setScalar(0)
}

function face(pitch:number,yaw:number) {
  return new Quaternion().setFromAxisAngle(pitchAxis,pitch).premultiply(new Quaternion().setFromAxisAngle(yawAxis,yaw))
}

function rally(dx:number,dz:number,aim:number,hold=false) {
  const matchBall=physics.makeBall()
  vi.spyOn(physics,'makeBall').mockReturnValueOnce(matchBall)
  const game=createGame(config)
  game.act(0,{kind:'overhand',power:.6,aim:0,spin:0})
  const undisturbed=hold ? physics.makeBall() : undefined
  let event=0, receive=-1, beginReceive=Infinity, touchCount=0, set=false, setAt=Infinity, attacker=-1
  let swing=Infinity, jumped=false, impact:VolleyballFrame['impact'], magnus=0, incoming=new Vector3(), maximumBack=0
  let preparation=0, pulseBefore=0, pulses=0, activity=false, after=false, inserted=false
  for(let frame=0;frame<800;frame++){
    const snapshot=game.frame(true), data=snapshot.volleyball!, ball=snapshot.entities[0]
    if(frame>setAt && snapshot.event?.kind==='score') break
    if (snapshot.event?.kind==='hit' && snapshot.event.id!==event) {
      event=snapshot.event.id
      const hit=data.impact!
      if (hit.player%2===1) touchCount++
      if (hit.kind==='set') {setAt=frame;approachingSet(matchBall,dx,dz)}
      if (hit.kind==='spike' || hit.kind==='tip') {
        impact=hit;magnus=data.magnus.y
        incoming.copy(data.diagnostics[hit.player].attack!.incoming)
      }
    }
    const receiving=snapshot.activePlayer%2===1&&data.inPlay&&data.velocity.y<0
    if (receiving && receive===-1 && ball.y<1.48) {beginReceive=frame;receive=snapshot.activePlayer}
    if (receiving && touchCount===1 && receive!==snapshot.activePlayer && !set && ball.y<2.10 && frame>beginReceive+43) {
      game.act(snapshot.activePlayer,{kind:'set',power:.34,aim:0,spin:-.70});set=true
    }
    if (frame>=setAt+23 && !jumped && snapshot.activePlayer%2===1 && data.diagnostics[snapshot.activePlayer]?.role==='attack') {
      game.drainVolleyballContacts!()
      attacker=snapshot.activePlayer;jumped=true
      if (hold) game.act(attacker,{kind:'set',power:.4,aim:0,spin:0})
      game.act(attacker,press)
    }
    if (attacker>=0) {
      const row=data.diagnostics[attacker], height=snapshot.entities[attacker+1].y
      if (row.arm && height>.10) {
        maximumBack=Math.max(maximumBack,row.arm.shoulder.z-row.arm.wrist.z)
        preparation=Math.max(preparation,row.attack?.ignoredPreparation??0)
        if (undisturbed && !inserted && height>.80) {
          // Approach from behind while the character is still winding up.
          inserted=true
          matchBall.position.copy(row.arm.palm).add(new Vector3(0,.15,-.43))
          matchBall.velocity.set(0,0,6)
          matchBall.spin.setScalar(0)
          undisturbed.position.copy(matchBall.position)
          undisturbed.velocity.copy(matchBall.velocity)
        }
      }
      if (!hold && !impact && height>1.16 && frame>=setAt+75 && data.velocity.y<.5) swing=Math.min(swing,frame)
      activity ||= row.attack?.activeAt!==undefined
      after ||= !!impact && row.surface?.active===false
      const received=game.drainVolleyballContacts!().filter(p=>p.player===attacker).length
      if (impact) pulses+=received
      else pulseBefore+=received
    }
    const time=frame*1000/120
    if(frame%2===0) for(let i=0;i<4;i++){
      const attacking=i===attacker, drive=attacking&&frame>=swing&&frame<swing+15, push=i===receive&&frame<beginReceive+15
      const q=attacking&&frame>=swing-8 ? face(.20,aim) :
        attacking ? flatPhone.clone().premultiply(face(.53,0)) : flatPhone.clone().premultiply(face(set?.61:.46,0))
      const acceleration=drive?new Vector3(0,-6,25):push?new Vector3(0,8,5):new Vector3()
      const omega=drive?new Vector3(0,0,-12):push?new Vector3(0,0,-8*.42):new Vector3()
      game.track!(i,{q:q.multiply(stringsToPhone('right')),omega,acceleration,epoch:0,time,hand:'right'},time)
    }
    game.step(timeStep,time)
    if(undisturbed && inserted){
      flyVolleyball(undisturbed,timeStep,0,false)
      expect(matchBall.position.distanceTo(undisturbed.position)).toBeLessThan(1e-8)
      expect(matchBall.velocity.distanceTo(undisturbed.velocity)).toBeLessThan(1e-8)
    }
    if (hold&&inserted&&preparation>0&&frame>setAt+70) break
  }
  return {game,impact,magnus,incoming,touchCount,maximumBack,preparation,pulseBefore,pulses,activity,after,inserted}
}

it.each(directions)('contacts a set arriving from %s with parallel and diagonal phone aims',(side,x,z)=>{
  const parallel=rally(x,z,0), diagonal=rally(x,z,.28)
  for (const data of [parallel,diagonal]) {
    const strike=data.impact!
    expect(strike?.kind,side).toBe('spike')
    expect(strike.at.y-strike.center.y,side).toBeGreaterThan(.055)
    expect(strike.at.y,side).toBeGreaterThan(beachCourt.net+.85)
    expect(strike.outgoing.y,side).toBeLessThan(-2.5)
    expect(strike.outgoing.z,side).toBeGreaterThan(13)
    expect(data.magnus,side).toBeLessThan(-.8)
    expect(data.incoming.x,side).toBeCloseTo(x*.83,1)
    expect(data.incoming.z,side).toBeCloseTo(z*.83,1)
    expect(data.maximumBack,side).toBeGreaterThan(.29)
    expect(data.touchCount,side).toBe(3)
    expect(data.pulseBefore,side).toBe(0)
    expect(data.pulses,side).toBe(1)
    expect(data.activity && data.after,side).toBe(true)
    expect(data.game.frame().scores.map(score=>score.value),side).toEqual(['0','1'])
  }
  const heading=(trial:typeof parallel)=>Math.atan2(trial.impact!.outgoing.x,trial.impact!.outgoing.z)
  expect(Math.abs(heading(parallel)),side).toBeLessThan(.11)
  expect(heading(diagonal)-heading(parallel),side).toBeGreaterThan(.17)
})

it('clears a queued ground touch on takeoff and lets the ball pass during preparation',()=>{
  const data=rally(0,2.8,0,true)
  expect(data.inserted).toBe(true)
  expect(data.maximumBack).toBeGreaterThan(.22)
  expect(data.preparation).toBeGreaterThan(0)
  expect(data.impact).toBeUndefined()
  expect(data.pulseBefore).toBe(0)
  expect(data.activity).toBe(false)
})

it('rejects a rear or side entry and a ball already inside, then accepts a fresh sweep against the palm',()=>{
  const capsule=(z:number)=>({a:new Vector3(0,0,z),b:new Vector3(0,.20,z),radius:.11})
  const first=capsule(0), last=capsule(.10), normal=new Vector3(0,0,1)
  const sweep=(from:Vector3,to:Vector3)=>sweepAttackPalm(from,to,first,last,normal,normal,1,.028)
  expect(sweep(new Vector3(0,.1,-.8),new Vector3(0,.1,.05)).ignored).toBe('backOrEdge')
  expect(sweep(new Vector3(.8,.1,.05),new Vector3(0,.1,.06)).ignored).toBe('backOrEdge')
  expect(sweep(new Vector3(0,.1,.19),new Vector3(0,.1,.06)).ignored).toBe('overlap')
  const clean=sweep(new Vector3(0,.16,.54),new Vector3(0,.16,.24))
  expect(clean.hit?.t).toBeGreaterThan(0)
  expect(clean.hit!.point.z).toBeLessThan(.30)
})
