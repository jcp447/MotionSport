import { afterEach, expect, it, vi } from 'vitest'
import { Quaternion, Vector3 } from 'three'
import { createGame, volleyballSetWon, volleyballTouch } from '../src/games/volleyball'
import { beachCourt, volleyballSlot } from '../src/core/volleyball'
import type { GameConfig, GameEngine } from '../src/core/types'
import { makeBall } from '../src/games/ballPhysics'
import { bounceVolleyball, flyVolleyball, reboundVolleyballNet, sweepPlatform, volleyballNet, volleyLaunch } from '../src/games/volleyballPhysics'
import { volleyballGesture, volleyballHands } from '../src/motion/volleyballHands'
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
  game.act(0,{kind:'overhand',power:.96,aim:1,spin:.5})
  run(game,210)
  const frame=game.frame()
  expect(frame.volleyball?.out?.kind).toBe('out')
  expect(Math.abs(frame.volleyball!.out!.at.x)).toBeGreaterThan(beachCourt.width)
  expect(frame.scores.map(s=>s.value)).toEqual(['0','1'])
})

it('follows continuous measured wrist poses and needs effort to start a point',()=>{
  const game=createGame(config)
  const axis=new Vector3(1,0,0)
  const start=game.frame().entities[1].hands![0].wrist
  for(let i=0;i<42;i++){
    const q=new Quaternion().setFromAxisAngle(axis,i*.011)
    game.track!(0,{q,omega:{x:1,y:0,z:0},acceleration:{x:0,y:0,z:0},epoch:0,time:i*1000/60,hand:'left'},i*1000/60)
    game.step(1/60,i*1000/60)
  }
  expect(game.frame().entities[1].hands![0].wrist.y).not.toBeCloseTo(start.y,2)
  expect(game.frame().volleyball?.inPlay).toBe(false)
  for(let i=42;i<160;i++){
    const q=new Quaternion().setFromAxisAngle(axis,i<59 ? (59-i)*.025 : Math.min(.13,(i-59)*.009))
    const swing=i>59&&i<77
    game.track!(0,{q,omega:{x:swing?5:0,y:0,z:0},acceleration:{x:0,y:1,z:swing?5:0},epoch:0,time:i*1000/60,hand:'left'},i*1000/60)
    game.step(1/60,i*1000/60)
  }
  expect(game.frame().volleyball?.impact?.kind).toBe('underhand')
})

it('completes team receive–set–spike sequences, blocks and wins physically with AI',()=>{
  let seed=1
  vi.spyOn(Math,'random').mockImplementation(()=>(seed=Math.imul(seed,1664525)+1013904223>>>0)/4294967296)
  const game=createGame({...config,players:[]})
  const hits:string[]=[]
  let event=-1, firstReceive=-1, sequence=false
  for(let i=0;i<120*220;i++){
    game.step(1/120)
    const frame=game.frame(), hit=frame.volleyball!.impact
    if (frame.event?.id!==event && frame.event?.kind==='hit' && hit) {
      event=frame.event.id
      hits.push(hit.kind)
      if(hit.kind==='receive') firstReceive=hit.player
      if(hit.kind==='set'&&hits.at(-2)==='receive') expect(hit.player).toBe((firstReceive+2)%4)
      if(hit.kind==='spike'&&hits.slice(-3).join('/')==='receive/set/spike') sequence=true
      if(hit.kind==='block') expect(hit.at.y).toBeGreaterThan(beachCourt.net-.15)
    }
    if(frame.finished) break
  }
  expect(sequence).toBe(true)
  expect(hits).toContain('block')
  expect(game.frame().finished).toBe(true)
  const score=game.frame().scores.map(t=>+t.value)
  expect(Math.abs(score[0]-score[1])).toBeGreaterThanOrEqual(2)
  expect(game.drainCourtEvents!().at(-1)?.kind).toBe('result')
})

it('sweeps a moving hand capsule and identifies tape, mesh, antenna and an open net',()=>{
  const p={a:new Vector3(-.2,2.4,0),b:new Vector3(.2,2.4,0),radius:.13}
  expect(sweepPlatform(new Vector3(0,2.4,-1.2),new Vector3(0,2.4,1.2),p,p)?.t).toBeCloseTo(.4,2)
  expect(sweepPlatform(new Vector3(.8,2.4,-1.2),new Vector3(.8,2.4,1.2),p,p)).toBeUndefined()
  for(const [x,y,kind] of [[0,2,'mesh'],[0,2.28,'tape'],[4,2.68,'antenna'],[4.4,2.8,'outside']] as const)
    expect(volleyballNet({x,y,z:.6},{x,y,z:-.6})?.kind).toBe(kind)
  expect(volleyballNet({x:0,y:2.55,z:.6},{x:0,y:2.55,z:-.6})).toBeUndefined()
  const ball=makeBall()
  ball.position.set(0,2.03,.12);ball.velocity.set(2,0,-13)
  reboundVolleyballNet(ball,'mesh')
  expect(ball.velocity.z).toBeGreaterThan(0)
  ball.position.y=2.28;ball.velocity.set(2,-1,-13)
  reboundVolleyballNet(ball,'tape')
  expect(ball.velocity.z).toBeLessThan(0)
  expect(ball.velocity.y).toBeGreaterThan(0)
  ball.velocity.y=-8
  bounceVolleyball(ball)
  expect(ball.velocity.y).toBeCloseTo(8*.36)
})

it('differentiates attack from a set, a back set, spin and the unsteady float trajectory',()=>{
  const origin=new Vector3(0,2.83,1.4)
  const strike=(kind:Parameters<typeof volleyLaunch>[1]['kind'],tilt=0)=>{
    const ball=makeBall();ball.position.copy(origin)
    volleyLaunch(ball,{kind,tilt,aim:.22,power:.72,spin:.4,quality:.90},1,{x:.7,y:0,z:3})
    return ball
  }
  const q=new Quaternion().setFromAxisAngle(new Vector3(1,0,0),Math.PI/3)
  const gesture=volleyballGesture({q,omega:{x:4,y:0,z:0},acceleration:{x:0,y:5,z:0},epoch:0,time:0,hand:'right'})
  const spike=strike('spike'), set=strike('set'), back=strike('set',gesture.pitch)
  expect(spike.velocity.z).toBeLessThan(-5)
  expect(gesture.pitch).toBeGreaterThan(.53)
  expect(back.velocity.z).toBeGreaterThan(set.velocity.z+1)
  expect(set.velocity.y).toBeGreaterThan(spike.velocity.y)
  const float=strike('float'), plain=strike('float')
  for(let i=0;i<54;i++) {flyVolleyball(float,1/120,(i+1)/120);flyVolleyball(plain,1/120,0)}
  expect(float.position.distanceTo(plain.position)).toBeGreaterThan(.008)
  expect(float.spin.length()).toBeLessThan(strike('spike').spin.length())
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
