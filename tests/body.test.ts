import {CameraBudget} from '../src/motion/cameraBudget'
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
it.each(['tennis','bowling','volleyball','baseball','pingpong'] as const)('drives the %s engine with and without camera input',async sport=>{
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

it('unwraps profile, back and full rotation, holds a low confidence turn',()=>{
  const b=calibrated()
  for(let n=1;n<=40;n++){
    const d=person(.5),angle=n*Math.PI/20
    for(const p of d.world){
      p.z=p.x*Math.sin(angle)
      p.x*=Math.cos(angle)
    }
    d.world[0].x=.12*Math.sin(angle)
    d.world[0].z=-.12*Math.cos(angle)
    const at=650+80*n
    b.ingest([d],at)
    b.step(at)
    expect(b.tracks.get(0)!.target.turn).toBeCloseTo(angle)
    expect(b.get(0)!.head).toBeCloseTo(0)
  }
  const bad=person(.5)
  bad.image[11].visibility=.1
  b.ingest([bad],3900)
  expect(b.tracks.get(0)!.target.turn).toBeCloseTo(2*Math.PI)
})
it('uses visible thighs and pelvis for a partial squat and consumes only a real rise once',()=>{
  const b=calibrated()
  for(const [t,dy] of [[700,.04],[750,.06],[800,.02],[850,0],[900,-.04]]){
    const d=person(.5)
    for(const v of d.image)v.y+=dy
    for(const i of [27,28])d.image[i].visibility=0
    b.ingest([d],t)
    b.step(t)
    if(t===750)expect(b.tracks.get(0)!.target.crouch).toBeGreaterThan(.09)
    if(t<900)expect(b.takeJump(0,t)).toBe(false)
  }
  expect(b.takeJump(0,900)).toBe(true)
  expect(b.takeJump(0,901)).toBe(false)
})
it('rejects wrist-only motion and weak drift, keeps handedness and intermediate pitch speeds',async()=>{
  const players=['batter','pitcher'].map(id=>({id,name:id,color:'#abcdef'}))
  for(const hand of ['right','left'] as const){
    const speeds=[]
    for(const strength of [2.4,4,6,8,11,15]){
      const game=await loadGame({sport:'baseball',mode:'quick',difficulty:'normal',doubles:false,players})
      for(let t=0;t<=200;t+=10){
        const pose=phone(t,hand)
        pose.acceleration.y=-1.4
        pose.omega.z=10
        game.track!(1,pose,t)
        game.step(.01,t)
      }
      const frame=game.frame()
      expect(frame.baseball!.phase).toBe('ready')
      const arm=frame.entities.find(e=>e.id==='pitcher')!.hands!.find(a=>a.hand===hand)!
      expect(Math.sign(arm.shoulder.x)).toBe(hand==='right'?-1:1)
      for(let t=210;t<=270;t+=10){
        const pose=phone(t,hand)
        pose.acceleration.y=-strength
        game.track!(1,pose,t)
      }
      expect(game.frame().baseball!.phase).toBe('pitch')
      speeds.push(game.frame(true).baseball!.diagnostics!.pitch!.power)
    }
    expect(new Set(speeds).size).toBe(6)
    expect(speeds).toEqual([...speeds].sort((a,b)=>a-b))
  }
})

it('wraps the grip behind the trunk and follows observed bowling knee bend',async()=>{
  const body=calibrated()
  const config={mode:'quick' as const,difficulty:'normal' as const,doubles:false,players:[{id:'p',color:'#abcdef',name:'P'}],body}
  const pose=body.get(0)!
  pose.right.set(-.25,.25,-.42)
  const game=await loadGame({...config,sport:'baseball'})
  for(let t=660;t<1100;t+=10){game.track!(0,phone(t),t);game.step(.01,t)}
  expect(game.frame().entities.find(e=>e.id==='batter')!.baseballBat!.position.z).toBeLessThan(0)
  const bowling=await loadGame({...config,sport:'bowling'})
  const bend=()=>bowling.frame().entities.find(e=>e.body)!.crouch!
  pose.crouch=0
  const standing=bend()
  pose.crouch=.24
  expect(bend()).toBeGreaterThan(standing+.15)
})

it('routes a camera jump and a simultaneous phone press to a single jump serve',async()=>{
  const body=calibrated()
  const game=await loadGame({sport:'volleyball',mode:'quick',difficulty:'normal',doubles:false,players:[{id:'p',color:'#abcdef',name:'P'}],body})
  body.tracks.get(0)!.jumpAt=660
  game.step(.01,660)
  const jump=()=>game.frame(true).volleyball!.diagnostics[0].jump
  expect(jump()).toMatchObject({kind:'serve',result:'accepted'})
  const first=jump()
  game.act(0,{kind:'jump',power:0,aim:0,spin:0})
  game.step(.01,670)
  expect(jump()).toEqual(first)
  expect(body.takeJump(0,670)).toBe(false)
})

it('measures wrist jitter and step response at 30 Hz inference and 60 Hz render',()=>{
  const b=calibrated()
  const rest=b.get(0)!.right.x
  const offsets:number[]=[]
  let response=Infinity,slow=0
  for(let i=0;i<240;i++){
    const t=700+i*1000/60
    if(i%2===0){
      const d=person(.5)
      d.world[16].x+=i<120?.009*Math.sin(i*1.72):i<180?(i-120)*.001:.31
      b.ingest([d],t)
    }
    b.step(t)
    const x=b.get(0)!.right.x-rest
    if(i<120)offsets.push(x)
    if(i===179)slow=x
    if(i>=180&&x>.28)response=Math.min(response,(i-180)*1000/60)
  }
  const rms=1000*Math.sqrt(offsets.reduce((sum,x)=>sum+x*x,0)/offsets.length)
  console.info({rms,response,slow})
  expect(slow).toBeGreaterThan(.04)
  expect(rms).toBeLessThan(.75)
  expect(response).toBeLessThan(40)
})

it('limits inference to one active image, drops busy frames and restores resolution after recovery',()=>{
  const budget=new CameraBudget()
  for(let i=0;i<24;i++){
    expect(budget.begin(i*100)).toBe(true)
    expect(budget.begin(i*100+33)).toBe(false)
    expect(budget.begin(i*100+66)).toBe(false)
    budget.finish(i*100+85,60)
  }
  expect(budget.dropped).toBe(48)
  expect(budget.width).toBe(320)
  for(let i=0;i<400;i++){
    const t=2500+i*1000/30
    if(budget.begin(t))budget.finish(t+12,60)
  }
  expect(budget.width).toBe(640)
  for(let i=0;i<30;i++){
    const t=16000+i*1000/30
    expect(budget.begin(t)).toBe(true)
    budget.finish(t+15,60)
  }
})

it('ignores a cold start once but downscales on persistent stale results',()=>{
  const budget=new CameraBudget()
  for(let i=0;i<7;i++){
    expect(budget.begin(i*500)).toBe(true)
    budget.finish(i*500+350,60)
    expect(budget.width).toBe(i===6?512:640)
  }
})

it.each(['boxing','golf','sword'] as const)('combines camera posture with the phone in %s without striking from rest',async sport=>{
  const body=calibrated()
  const config={sport,mode:'quick' as const,difficulty:'normal' as const,doubles:false,players:[{id:'p',color:'#abcdef',name:'P'}]}
  const on=await loadGame({...config,body}),off=await loadGame(config)
  const d=person(.5)
  d.world[11].z=.24
  d.world[12].z=-.24
  for(let t=660;t<940;t+=10){
    body.phone(0,phone(t),t)
    if(t%50===0)body.ingest([d],t)
    body.step(t)
    for(const g of [on,off]){
      g.track!(0,phone(t),t)
      g.step(.01,t)
    }
  }
  const athlete=on.frame().entities.find(e=>e.id==='p0')!
  const original=off.frame().entities.find(e=>e.id==='p0')!
  expect(athlete.body!.turn).toBeGreaterThan(.5)
  if(sport==='sword'){
    // The test pose crouches while lifting its right hand. Measure elevation relative to the shoulder.
    const height=(e:typeof athlete)=>e.gloves![0].y-e.boxing!.arms[0].shoulder.y
    expect(height(athlete)).toBeGreaterThan(height(original)+.25)
    expect(athlete.sword!.rotation).toEqual(original.sword!.rotation)
    expect(on.frame().ringside![1].hp).toBe(100)
  }else if(sport==='boxing'){
    expect(athlete.gloves![0].y).toBeGreaterThan(original.gloves![0].y+.1)
    expect(on.frame().ringside![1].hp).toBe(100)
  }else{
    expect(Math.abs(athlete.clubAngle!)).toBeGreaterThan(Math.abs(original.clubAngle!)+.05)
    expect(on.frame().scores[0].value).toBe('0')
  }
  body.clear()
  on.step(.02,960)
  expect(on.frame().entities.some(e=>e.body)).toBe(false)
})

it('links simultaneous controllers by mirrored preview order and survives a short moving crossing',()=>{
  const b=new BodyFusion(2)
  for(let t=0;t<=300;t+=50){
    const pair=[person(.75),person(.25)]
    b.ingest(t%100?pair:pair.reverse(),t)
  }
  expect(b.next).toBe(-1)
  expect(b.tracks.get(0)?.center.x).toBe(.75)
  for(let n=1;n<=4;n++)b.ingest([person(.75-n*.055),person(.25+n*.055)],300+n*50)
  expect(b.ingest([person(.5)],550).size).toBe(0)
  const left=person(.42),right=person(.58)
  const ids=b.ingest([right,left],600)
  expect(ids.get(left)).toBe(0)
  expect(ids.get(right)).toBe(1)
})
it('uses distinct slots for four people, keeps useful input detail and never queues a frame',()=>{
  const b=new BodyFusion(4),budget=new CameraBudget(4)
  for(let i=0;i<30;i++){
    expect(budget.begin(i*100)).toBe(true)
    expect(budget.begin(i*100+60)).toBe(false)
    budget.finish(i*100+90,50)
    b.ingest([.35,.15,.85,.65].map(x=>person(x)),i*100)
  }
  expect([...b.tracks.values()].map(t=>t.center.x)).toEqual([.85,.65,.35,.15])
  expect(budget.width).toBeGreaterThanOrEqual(512)
})
it('requires a named relink after prolonged ambiguity, even if both hands rise together',()=>{
  const b=new BodyFusion(2)
  for(let t=0;t<=300;t+=50)b.ingest([person(.41),person(.59)],t)
  expect(b.next).toBe(-1)
  b.ingest([person(.5)],350)
  b.ingest([person(.3,'none'),person(.7,'none')],1200)
  for(let t=1300;t<=1800;t+=50)b.ingest([person(.3),person(.7)],t)
  expect(b.next).toBe(0)
  for(let t=1900;t<=2400;t+=50)b.ingest([person(.3),person(.7,'none')],t)
  expect(b.next).toBe(1)
  expect(b.tracks.get(0)?.center.x).toBeCloseTo(.3)
})

it.each([180,300])('keeps linked poses steady at %i ms inference without altering capture time',delay=>{
  const b=new BodyFusion(2)
  const period=delay+20
  for(let t=0;t<5000;t+=10){
    if(t%period===0)b.ingest([person(.27),person(.73)],t-delay,t)
    b.step(t)
    if(t<1600)continue
    expect(b.preview(t,[],new Map()).ids.size).toBe(2)
    for(const i of [0,1])expect(b.get(i)!.weight).toBeGreaterThan(.99)
    expect(b.renderAge).toBe(delay)
  }
  for(let t=5000;t<6400;t+=20)b.step(t)
  expect(b.preview(6400,[],new Map()).ids.size).toBe(0)
  expect(b.get(0)).toBeUndefined()
})
it('bridges isolated missed detections and marginal joints without adopting an invalid wrist',()=>{
  const b=calibrated()
  const before=b.get(0)!.right.clone()
  for(let t=700;t<=1100;t+=50){
    const d=person(.5)
    d.image[11].visibility=.47
    d.world[16].visibility=t===950?.08:.58
    if(t===950)d.world[16].x=4
    b.ingest(t===800?[]:[d],t)
    b.step(t)
    expect(b.get(0)!.right.distanceTo(before)).toBeLessThan(.001)
    expect(b.preview(t,[],new Map()).people).toHaveLength(1)
  }
  expect(b.losses).toBe(0)
  for(let t=1150;t<=1700;t+=50){
    const d=person(.5)
    d.image[16].visibility=.1
    b.ingest([d],t)
    b.step(t)
  }
  expect(b.preview(1700,[],new Map()).people[0].image[16].visibility).toBe(0)
  expect(b.get(0)!.confidence.right).toBeLessThan(.05)
  expect(b.get(0)!.confidence.left).toBe(1)
})
it('leaves time for rendering when WASM has to share the main thread',()=>{
  const budget=new CameraBudget()
  budget.shared=true
  expect(budget.begin(0)).toBe(true)
  budget.finish(100,30)
  expect(budget.begin(110)).toBe(false)
  expect(budget.begin(170)).toBe(true)
})
it('calibrates across skipped CPU frames but stops the countdown on a frozen stream',()=>{
  const b=new BodyFusion(2)
  for(const t of [0,580,1160])b.ingest([person(.27),person(.73)],t,t+290)
  expect(b.next).toBe(-1)
  for(const tr of b.tracks.values()){
    expect(tr.continuity.freshForCalibration(2010)).toBe(false)
    expect(tr.continuity.freshForCalibration(1900)).toBe(true)
  }
})
it('preserves unambiguous slots through worker overload without replaying old poses',()=>{
  const b=new BodyFusion(2)
  for(let t=0;t<=300;t+=50)b.ingest([person(.27),person(.73)],t)
  for(const t of [700,1150,1590])b.confirmStationary([person(.73),person(.27)],t)
  expect(b.preview(1800,[],new Map()).ids.size).toBe(0)
  expect(b.tracks.get(0)?.at).toBe(300)
  const right=person(.73)
  expect(b.ingest([person(.27),right],1940).get(right)).toBe(0)
  b.confirmStationary([person(.5),person(.5)],2500)
  expect(b.ingest([person(.73),person(.27)],3000).size).toBe(0)
})

it('waits for every participant, tolerates brief loss and asks again after a real loss',()=>{
  const b=new BodyFusion(2)
  const feed=(time:number,both=true)=>{
    b.ingest(both?[person(.3),person(.7)]:[person(.7)],time)
    return b.updateCalibration(time)
  }
  for(let i=0;i<800;i+=50)expect(feed(i,false)).toBe(false)
  for(let i=800;i<1700;i+=50)feed(i)
  expect(b.calibrated).toBe(true)
  expect(feed(2050,false)).toBe(true)
  expect(feed(2150)).toBe(true)
  for(let i=2200;i<3900;i+=50)feed(i,false)
  expect(b.calibrated).toBe(false)
  for(let i=3900;i<5000;i+=50)feed(i)
  expect(b.calibrated).toBe(true)
  expect(b.remember(5000)).toBeUndefined()
})

it('only reuses a fresh neutral reference at a compatible position and never restores gestures',()=>{
  const b=calibrated()
  b.updateCalibration(650)
  for(let i=700;i<=1150;i+=50)b.ingest([person(.5,'none')],i)
  expect(b.updateCalibration(1150)).toBe(true)
  const neutral=b.remember(1150)
  expect(neutral).toBeDefined()
  expect(b.remember(3000)).toBeUndefined()
  for(const x of [.5,.8]){
    const next=new BodyFusion(1)
    next.reuse(neutral)
    for(let i=1300;i<=1900;i+=50){
      next.ingest([person(x,'none')],i)
      next.updateCalibration(i)
    }
    expect(next.calibrated).toBe(x===.5)
    expect(next.takeJump(0,1900)).toBe(false)
  }
})
