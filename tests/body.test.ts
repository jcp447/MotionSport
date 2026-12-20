import {expect,it} from 'vitest'
import {Vector3} from 'three'
import {BodyFusion,fuseArm,type Detection} from '../src/motion/body'
import {solveArm} from '../src/motion/arm'
import type {MotionPose} from '../src/motion/types'
import {loadGame} from '../src/core/loadGame'
import {volleyballHands} from '../src/motion/volleyballHands'

function person(x:number,up='right'):Detection{
  const image=Array.from({length:33},()=>({x,y:.5,z:0,visibility:.99}))
  const world=image.map(p=>({...p,x:0,y:0}))
  for(const s of [0,1]){
    const sign=s?-1:1,dy=(s?'right':'left')===up?-.52:.52
    for(const [j,l,y] of [[11,.18,-.5],[13,.29,-.5+dy/2],[15,.39,-.5+dy],[23,.11,0],[25,.11,.4],[27,.11,.8]]){
      world[j+s]={x:sign*l,y,z:0,visibility:.99}
      image[j+s]={x:x+sign*l*.4,y:.56+y*.4,z:0,visibility:.99}
    }
  }
  return {image,world}
}
function phone(time:number,hand:MotionPose['hand']='right'):MotionPose{
  return {time,hand,epoch:1,q:{x:0,y:0,z:0,w:1},acceleration:{x:0,y:0,z:0},omega:{x:0,y:0,z:0}}
}
function calibrated(){
  const b=new BodyFusion(1)
  for(let t=0;t<=650;t+=50){
    b.ingest([person(.5)],t)
    b.step(t)
  }
  return b
}
it('binds by hand and slot, ignores bystanders and suspends contested assignments',()=>{
  const b=new BodyFusion(2)
  b.phone(0,phone(0,'left'),0)
  b.phone(1,phone(0),0)
  for(let t=0;t<1000;t+=50){
    const people=[person(.35,'left'),person(.65,t<500?'none':'right'),person(.91,'none')]
    b.ingest(t%100?people:people.reverse(),t)
    b.step(t)
  }
  expect(b.next).toBe(-1)
  expect(b.get(0)?.hand).toBe('left')
  expect(b.get(1)?.hand).toBe('right')
  expect(b.tracks.get(0)?.center.x).toBeCloseTo(.35)
  b.ingest([person(.43),person(.57)],1000)
  expect(b.ingest([person(.49),person(.51)],1050).size).toBe(0)
  expect(b.next).toBe(0)
  for(let t=1100;t<1700;t+=50)b.step(t)
  expect(b.get(0)).toBeUndefined()
  expect(b.get(1)).toBeUndefined()
})
it('recovers short gaps, ignores late detections and decays low-confidence hands independently',()=>{
  const b=calibrated()
  b.ingest([],1000)
  expect(b.losses).toBe(1)
  const d=person(.49)
  d.world[15].visibility=.1
  b.ingest([d],1050)
  b.ingest([person(.9)],1010)
  expect(b.recoveries).toBe(1)
  for(let t=1050;t<1300;t+=25)b.step(t)
  expect(b.get(0)?.confidence.left).toBeLessThan(.05)
  expect(b.get(0)?.confidence.right).toBe(1)
  b.clear()
  expect(b.get(0)).toBeUndefined()
})
it('respects wrist orientation, arm lengths, fast phone priority and independent blocking',()=>{
  const b=calibrated(),pose=phone(650)
  const arm=solveArm(pose),fused=()=>fuseArm(arm,b.get(0),.5,[.338,.306])
  const a=fused()
  expect(a.rotation).toEqual(arm.rotation)
  expect(new Vector3().copy(a.wrist).distanceTo(a.elbow)).toBeCloseTo(.306)
  const dist=()=>new Vector3().copy(fused().wrist).distanceTo(arm.wrist)
  const base=dist()
  b.phone(0,{...pose,omega:{x:11,y:0,z:0}},660)
  b.step(670)
  expect(dist()).toBeLessThan(base)
  const [r,l]=volleyballHands('block',0)
  expect(fuseArm(r,b.get(0),.9,[.365,.335]).wrist.y).toBeGreaterThan(fuseArm(l,b.get(0),.9,[.365,.335]).wrist.y+.6)
})
it.each(['tennis','bowling','volleyball','baseball'] as const)('drives the %s engine with and without camera input',async sport=>{
  const body=calibrated()
  const config={sport,mode:'quick' as const,difficulty:'normal' as const,doubles:false,players:[{id:'p',color:'#abcdef',name:'P'}]}
  const on=await loadGame({...config,body}),off=await loadGame(config)
  try{
    for(let t=660;t<940;t+=10){
      body.phone(0,phone(t),t)
      if(t%50===0)body.ingest([person(.5)],t)
      body.step(t)
      for(const game of [on,off]){
        game.track!(0,phone(t),t)
        game.step(.01,t)
      }
    }
    const a=on.frame(),b=off.frame()
    const player=a.entities.find(e=>e.body)!
    expect(player).toBeDefined()
    const vanilla=b.entities.find(e=>e.id===player.id)!
    expect(vanilla.body).toBeUndefined()
    const wrist=player.arm??player.hands!.find(h=>h.hand==='right')!
    const original=vanilla.arm??vanilla.hands!.find(h=>h.hand==='right')!
    expect(wrist.rotation).toEqual(original.rotation)
    expect(new Vector3().copy(wrist.wrist).distanceTo(original.wrist)).toBeGreaterThan(.005)
    expect(a.scores.map(s=>s.value)).toEqual(b.scores.map(s=>s.value))
    body.clear()
    on.step(.02,950)
    expect(on.frame().entities.some(e=>e.body)).toBe(false)
  }finally{on.dispose?.();off.dispose?.()}
})
it('maps a squat, weight transfer and torso twist without requiring a physical jump',()=>{
  const b=calibrated()
  const d=person(.5)
  d.world[11].z=.24
  d.world[12].z=-.24
  for(const i of [25,26]){d.world[i].z=-.36;d.world[i+2].x-=.11}
  b.ingest([d],690)
  for(let t=690;t<=890;t+=20)b.step(t)
  expect(b.get(0)?.crouch).toBeGreaterThan(.18)
  expect(b.get(0)?.turn).toBeGreaterThan(.5)
  expect(b.get(0)?.shift).toBeGreaterThan(.08)
})
