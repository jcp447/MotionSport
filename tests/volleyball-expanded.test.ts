import { afterEach, expect, it, vi } from 'vitest'
import { Quaternion, Vector3 } from 'three'
import { beachCourt, volleyballTuning } from '../src/core/volleyball'
import type { GameConfig } from '../src/core/types'
import type { MotionPose } from '../src/motion/types'
import { createGame } from '../src/games/volleyball'
import * as physics from '../src/games/ballPhysics'
import { flyVolleyball, strikeVolleyball, volleyballNet, volleyballPower } from '../src/games/volleyballPhysics'
import { flatPhone, stringsToPhone } from '../src/motion/grip'
import { volleyballBlockGrip, volleyballHands } from '../src/motion/volleyballHands'
import { beachNetLines } from '../src/render/arenas'
import { calfLength, solveTennisLegs, TennisLocomotion, thighLength } from '../src/render/tennisLocomotion'

const dt=1/120
const people=Array.from({length:4},(_,i)=>({id:'h'+i,name:'Human '+i,color:'#aad351'}))
const config:GameConfig={sport:'volleyball',difficulty:'normal',mode:'quick',doubles:false,volleyballPoints:5,players:people}
const xAxis=new Vector3(1,0,0), yAxis=new Vector3(0,1,0), forward=new Vector3(0,0,1)
const phone=(face:Quaternion,time:number,lift=0,drive=0):MotionPose=>({q:face.clone().multiply(stringsToPhone('right')),
  omega:new Vector3(),acceleration:new Vector3(0,lift,drive),epoch:0,time,hand:'right'})
afterEach(()=>vi.restoreAllMocks())

function chase(cpu:boolean,press:boolean,span:number,height:number,drift:number) {
  const match=physics.makeBall()
  const spy=vi.spyOn(physics,'makeBall').mockReturnValueOnce(match)
  const game=createGame(cpu ? {...config,players:people.slice(0,2)} : config)
  spy.mockRestore()
  game.act(0,{kind:'overhand',power:.6,aim:0,spin:0})
  let first=-1, target=-1, altered=false, diveAt=-1, contact=-1, low=0, pulses=0, limit=0, lastX=NaN,lastZ=NaN, reached=false
  let angles=0, limbError=0, outside=false, outgoingY=0
  let event=-1
  const locomotion=new TennisLocomotion()
  const states=new Set<string>()
  for(let n=0;n<570;n++) {
    const frame=game.frame(true), data=frame.volleyball!, ball=frame.entities[0]
    if (!altered && first<0 && frame.activePlayer===1 && data.inPlay && ball.z<0 && ball.y<1.46 && data.velocity.y<0) first=n
    if (frame.event?.id!==event){
      event=frame.event?.id??-1
      if(frame.event?.kind==='hit' && data.impact?.kind==='receive' && data.impact.player===1 && !altered) {
        altered=true;target=3
        const teammate=frame.entities[target+1]
        match.position.set(teammate.x+span,height,teammate.z-.10)
        match.velocity.set(drift,-1.7,-.3)
        match.spin.setScalar(0)
        game.drainVolleyballContacts!()
      } else if (frame.event?.kind==='hit' && data.impact?.kind==='receive' && data.impact.player===target) {
        if (diveAt>=0) contact=n
        low=data.impact.center.y
        outside=Math.abs(data.impact.center.x)>beachCourt.width
        outgoingY=data.impact.outgoing.y
      }
    }
    if (target>=0) {
      const actor=frame.entities[target+1], posture=actor.volleyballDive
      locomotion.update(actor,dt,!!posture)
      if (posture && diveAt<0) diveAt=n
      if (diveAt>=0 && !reached) {
        reached=!posture
        states.add(data.diagnostics[target].state)
        if(posture) {
          angles=Math.max(angles,posture.lean)
          if(Number.isFinite(lastX)) limit=Math.max(limit,Math.hypot(actor.x-lastX,actor.z-lastZ)/dt)
          for(const leg of solveTennisLegs(actor,locomotion).legs)
            limbError=Math.max(limbError,Math.abs(leg.hip.distanceTo(leg.knee)-thighLength),
              Math.abs(leg.knee.distanceTo(leg.ankle)-calfLength))
        }
      }
      lastX=actor.x;lastZ=actor.z
      pulses+=game.drainVolleyballContacts!().filter(p=>p.player===target).length
    }
    const t=n*1000/120
    if(n%2===0) {
      game.track!(1,phone(flatPhone.clone().premultiply(new Quaternion().setFromAxisAngle(xAxis,.46)),t,
        first>=0&&n<first+14?8:0,first>=0&&n<first+14?5:0),t)
      if(!cpu) game.track!(3,phone(flatPhone,t,press&&diveAt>=0&&n>diveAt+13&&n<diveAt+32?10:0),t)
    }
    game.step(dt,t)
  }
  return {diveAt,contact,low,pulses,angle:angles,limit,states:[...states],limbError,outside,outgoingY}
}

it('launches a low human save automatically and requires a real touch to lift the ball',()=>{
  const saved=chase(false,true,1.85,.93,.4), held=chase(false,false,1.85,.93,.4)
  expect(saved.diveAt).toBeGreaterThan(0)
  expect(saved.contact).toBeGreaterThan(saved.diveAt)
  expect(saved.low).toBeGreaterThanOrEqual(beachCourt.radius)
  expect(saved.low).toBeLessThan(.54)
  expect(saved.outgoingY).toBeGreaterThan(0)
  expect(saved.pulses).toBe(1)
  expect(saved.states).toEqual(['diving','sliding','rising','ground'])
  expect(saved.angle).toBeGreaterThan(1.2)
  expect(saved.limit).toBeLessThanOrEqual(7.11)
  expect(saved.limbError).toBeLessThan(1e-7)
  expect(held.diveAt).toBe(saved.diveAt)
  expect(held.contact).toBe(-1)
  expect(held.pulses).toBe(0)
})

it('allows the CPU to save a teammate’s deflected pass beyond the sideline',()=>{
  const saved=chase(true,true,4,2.4,.8)
  expect(saved.outside).toBe(true)
  expect(saved.contact).toBeGreaterThan(saved.diveAt)
  expect(saved.diveAt).toBeGreaterThan(0)
  expect(saved.low).toBeLessThan(.80)
  expect(saved.outgoingY).toBeGreaterThan(0)
})

it('sends the CPU after loose balls and absorbs attacks into playable blocks',()=>{
  let seed=5
  vi.spyOn(Math,'random').mockImplementation(()=>(seed=Math.imul(seed,1664525)+1013904223>>>0)/4294967296)
  const game=createGame({...config,volleyballPoints:15,players:[]})
  let last=-1, lastBlock=false, blocks=0, blockPoints=0, lowDives=0, diveStarts=0
  let dives=new Set<string>()
  for(let n=0;n<120*520;n++) {
    game.step(dt)
    const frame=game.frame(), event=frame.event, impact=frame.volleyball!.impact
    const current=new Set(frame.entities.filter(e=>e.volleyballDive).map(e=>e.id))
    for (const id of current) if (!dives.has(id)) diveStarts++
    dives=current
    if (!event || event.id===last) continue
    last=event.id
    if (event.kind==='hit' && impact) {
      lastBlock=impact.kind==='block'
      if(lastBlock) blocks++
      if(current.has('p'+impact.player) && impact.kind==='receive' && impact.center.y<.85) lowDives++
    } else if (event.kind==='score' && lastBlock && frame.status.en.startsWith('Ball down')) blockPoints++
    if(frame.finished) break
  }
  expect(diveStarts).toBeGreaterThan(1)
  expect(lowDives).toBeGreaterThan(0)
  expect(blocks).toBeGreaterThan(0)
  expect(blockPoints).toBeGreaterThan(0)
})

it.each([-1,1])('redirects and absorbs an incoming attack according to both palms from side %i',side=>{
  const bounce=(pitch:number,yaw:number)=>{
    const q=new Quaternion().setFromAxisAngle(xAxis,pitch).premultiply(new Quaternion().setFromAxisAngle(yAxis,yaw))
    const sample=phone(q,1), hands=volleyballHands('block',0,sample)
    const surface=forward.clone().applyQuaternion(volleyballBlockGrip(sample))
    for(const hand of hands) expect(forward.clone().applyQuaternion(new Quaternion().copy(hand.rotation)).dot(surface)).toBeCloseTo(1,8)
    const normal=surface.applyAxisAngle(yAxis,side>0?Math.PI:0)
    const ball=physics.makeBall()
    ball.position.set(0,3.10,side*.37)
    ball.velocity.set(0,-.8,side*16)
    ball.spin.set(-side*24,0,0)
    strikeVolleyball(ball,'block',{normal,radial:new Vector3(0,0,-side),velocity:new Vector3(),angular:new Vector3()})
    expect(ball.velocity.z*side).toBeLessThan(0)
    expect(ball.velocity.length()).toBeLessThan(7)
    return ball
  }
  const down=bounce(.30,0), up=bounce(-.41,0), lateral=bounce(.14,.43)
  expect(down.velocity.y).toBeLessThan(-1)
  expect(up.velocity.y).toBeGreaterThan(0)
  expect(Math.abs(lateral.velocity.x)).toBeGreaterThan(1)
  for(let i=0;i<240 && down.position.y>beachCourt.radius;i++) flyVolleyball(down,dt,0,false)
  expect(down.position.z*side).toBeLessThan(0)
  expect(Math.abs(down.position.z)).toBeLessThan(beachCourt.depth)
  lateral.position.x=Math.sign(lateral.velocity.x)*(beachCourt.width-.30)
  for(let i=0;i<240 && lateral.position.y>beachCourt.radius;i++) flyVolleyball(lateral,dt,0,false)
  expect(Math.abs(lateral.position.x)).toBeGreaterThan(beachCourt.width)
})

it('shares the expanded court between the net drawing and crossing rules',()=>{
  expect(beachCourt.width*2).toBeCloseTo(8.8)
  expect(beachCourt.depth*2).toBeCloseTo(17.6)
  expect(beachCourt.net).toBe(2.24)
  expect(beachCourt.radius).toBe(.223)
  const edges:number[]=[]
  beachNetLines((a,b)=>{edges.push(a[0],b[0])})
  expect(Math.max(...edges)).toBeCloseTo(beachCourt.width,8)
  expect(volleyballNet({x:4.08,y:4,z:1},{x:4.08,y:4,z:-1})).toBeUndefined()
  expect(volleyballNet({x:4.6,y:4,z:1},{x:4.6,y:4,z:-1})?.kind).toBe('outside')
})

it('keeps the previous speed knees and sets the new per-hit ceilings',()=>{
  expect(volleyballTuning.ballSpeed).toBe(.9)
  const old=[24,26.4,25,26.4,23,21,26.4,14,24]
  Object.values(volleyballPower).forEach(([knee,limit],i)=>{
    expect(knee).toBeLessThan(limit)
    expect(limit/old[i]).toBeCloseTo(.82,8)
  })
})

function linkedBlock(pitch:number) {
  const match=physics.makeBall()
  const spy=vi.spyOn(physics,'makeBall').mockReturnValueOnce(match)
  const game=createGame({...config,volleyballTogether:true,players:people.slice(0,2)})
  spy.mockRestore()
  game.act(0,{kind:'overhand',power:.6,aim:0,spin:0})
  const face=new Quaternion().setFromAxisAngle(xAxis,pitch)
  let button=false, fed=false, event=0
  let tookOff=-1
  for(let n=0;n<890;n++) {
    const frame=game.frame(true), data=frame.volleyball!, blocker=frame.entities[3], row=data.diagnostics[2]
    if (!button && row.role==='block' && blocker.z<1.55 && data.impact?.kind!=='overhand') {
      game.act(1,{kind:'jump',power:0,aim:0,spin:0})
      button=true
    }
    if(button && row.jump?.result==='accepted' && row.jump.kind==='block' && tookOff===-1) tookOff=n
    if(tookOff>=0 && blocker.y>.61 && !fed && blocker.z<.66 && data.inPlay && row.surface) {
      const pos=row.surface.a
      match.position.set((pos.x+row.surface.b.x)*.5,pos.y+.13,-.25)
      match.velocity.set(0,-.8,16)
      match.spin.set(-25,0,0)
      fed=true
    }
    if(frame.event?.id!==event){
      event=frame.event?.id??0
      if(frame.event?.kind==='hit'&&data.impact?.kind==='block') return {hit:data.impact,tookOff,fed}
    }
    const time=n*1000/120
    if(n%2===0) game.track!(1,phone(face,time),time)
    game.step(dt,time)
  }
  return {tookOff,fed}
}

it('takes the net for the server’s teammate and respects live phone pitch at block contact',()=>{
  const simulate=(pitch:number)=>{
    let seed=5
    const random=vi.spyOn(Math,'random').mockImplementation(()=>(seed=Math.imul(seed,1664525)+1013904223>>>0)/4294967296)
    try { return linkedBlock(pitch) } finally { random.mockRestore() }
  }
  const down=simulate(.40), up=simulate(-.47)
  for(const block of [down,up]) {
    expect(block.tookOff).toBeGreaterThan(0)
    expect(block.hit?.player).toBe(2)
    expect(block.hit?.outgoing.z).toBeLessThan(0)
  }
  expect(down.hit!.outgoing.y).toBeLessThan(up.hit!.outgoing.y-1)
})
