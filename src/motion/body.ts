import {PoseContinuity} from './poseContinuity'
import {Vector3} from 'three/src/math/Vector3.js'
import {solveArmReach} from './arm'
import type {ArmPose,MotionPose,Vec3} from './types'

export type Joint=Vec3 & {visibility:number}
export interface Detection { image:Joint[]; world:Joint[] }
type Hand=MotionPose['hand']
const hands=['left','right'] as const
const clamp=(v:number,lo=0,hi=1)=>Math.min(hi,Math.max(lo,v))
const vec=(v:Vec3)=>new Vector3(v.x,v.y,v.z)
const strength=(v:number)=>clamp((v-.38)/.42)
const midpoint=(a:Vec3,b:Vec3)=>vec(a).lerp(b,.5)
function torso(d:Detection){
  const p=d.image
  const neck=midpoint(p[11],p[12]),hips=midpoint(p[23],p[24])
  const h=Math.hypot(neck.x-hips.x,neck.y-hips.y)
  return {x:(neck.x+hips.x)/2,y:(neck.y+hips.y)/2,h}
}
function valid(d:Detection,threshold=.5){
  return [d.image,d.world].every(a=>a?.length===33 && a.every(p=>[p.x,p.y,p.z,p.visibility].every(Number.isFinite))) &&
    [11,12,23,24].every(i=>d.image[i].visibility>threshold) && torso(d).h>.062
}
function raised(d:Detection,hand:Hand){
  const p=d.image,i=hand==='left'?11:12
  return p[i+4].visibility>.68 && p[i+4].y<p[i].y-.36*torso(d).h
}
function yaw(p:Joint[],i:number){
  return Math.atan2(p[i].z-p[i+1].z,p[i].x-p[i+1].x)
}
const wrap=(angle:number)=>Math.atan2(Math.sin(angle),Math.cos(angle))
function calibration(d:Detection,hand:Hand){
  const p=d.world,neck=midpoint(p[11],p[12]),hip=midpoint(p[23],p[24])
  const arm=(i:number)=>clamp(vec(p[i]).distanceTo(p[i+2])+vec(p[i+2]).distanceTo(p[i+4]),.36,.88)
  const height=neck.distanceTo(hip)*1.45+[23,24].reduce((s,i)=>s+(vec(p[i]).distanceTo(p[i+2])+vec(p[i+2]).distanceTo(p[i+4]))/2,0)
  return {hand,hipY:(d.image[23].y+d.image[24].y)/2,origin:torso(d),height,shoulders:yaw(p,11),hips:yaw(p,23),lean:hip.z-neck.z,
    left:arm(11),right:arm(12)}
}
type Calibration=ReturnType<typeof calibration>
export interface BodyPose {
  left:Vector3; right:Vector3; confidence:Record<Hand,number>
  head:number; pitch:number; roll:number; legs:number; shift:number; turn:number; hipTurn:number; lean:number; tilt:number; crouch:number; weight:number
  hand:Hand; rapid:number; range:number
}
function reconstruct(d:Detection,c:Calibration,old?:BodyPose):BodyPose {
  const p=d.world,neck=midpoint(p[11],p[12]),hip=midpoint(p[23],p[24])
  // Unmirrored front camera. Avatar +X is anatomical left, +Z faces the console.
  function reach(i:number,length:number){
    const v=vec(p[i+4]).sub(p[i])
    return v.set(v.x,-v.y,-v.z).multiplyScalar(.65/length).clampLength(0,.69)
  }
  const follow=(i:number,zero:number,last:number)=>{
    const diff=wrap(yaw(p,i)-zero-last)
    const span=Math.hypot(p[i].x-p[i+1].x,p[i].z-p[i+1].z)
    if(span<.10||Math.min(p[i].visibility,p[i+1].visibility,d.image[i].visibility,d.image[i+1].visibility)<.55||Math.abs(diff)>1.65)return last
    return last+diff
  }
  const hips=follow(23,c.hips,old?.hipTurn??0)
  const shoulders=follow(11,c.shoulders,old?.turn??0)
  const turn=hips+clamp(wrap(shoulders-hips),-.95,.95)
  // Rotate spine into the player's frame before separating forward and lateral bends.
  const spine=neck.clone().sub(hip)
  const depth=hip.z-neck.z-c.lean
  const forward=spine.x*Math.sin(turn)+depth*Math.cos(turn)
  const lateral=spine.x*Math.cos(turn)-depth*Math.sin(turn)
  const face=vec(p[0]).sub(midpoint(p[7],p[8]))
  const visible=Math.min(p[0].visibility,p[7].visibility,p[8].visibility)>.6&&face.length()>.035
  const head=visible?clamp(wrap(Math.atan2(face.x,-face.z)-turn),-.98,.98):0
  const pitch=visible?clamp(Math.atan2(face.y,Math.hypot(face.x,face.z)),-.5,.5):0
  const roll=visible?clamp(Math.atan2(p[8].y-p[7].y,vec(p[7]).distanceTo(p[8])),-.38,.38):0
  const seen=(i:number)=>d.image[i].y<.99&&Math.min(p[i].visibility,d.image[i].visibility)>.54
  const bends:number[]=[]
  const drop=clamp(((d.image[23].y+d.image[24].y)/2-c.hipY)/c.origin.h*.53,0,.29)
  for(const i of [23,24]){
    if(!seen(i+2))continue
    const a=vec(p[i]).sub(p[i+2]),b=vec(p[i+2]).sub(p[i+4])
    if(seen(i+4))bends.push(.29*clamp((Math.PI-a.angleTo(b)-.16)/1.35))
    else bends.push(.65*drop+.35*.29*clamp((a.angleTo(new Vector3(0,-1,0))-.12)/1.1))
  }
  const crouch=bends.length?bends.reduce((a,b)=>a+b)/bends.length:old?.crouch??0
  return {hand:c.hand,rapid:0,weight:1,range:c.origin.h/torso(d).h,
    left:reach(11,c.left),right:reach(12,c.right),
    confidence:{left:strength(p[15].visibility),right:strength(p[16].visibility)},
    shift:clamp(hip.x-(p[27].x+p[28].x)*.5,-.13,.13)*strength(Math.min(p[27].visibility,p[28].visibility)),
    turn,hipTurn:hips,head,pitch,roll,legs:bends.length/2,
    lean:clamp(Math.atan2(forward,-spine.y),-.35,.72),tilt:clamp(Math.atan2(-lateral,-spine.y),-.48,.48),crouch}
}
interface Track {
  confirmedAt?:number
  continuity:PoseContinuity
  points:Joint[]; world:Joint[]
  jumpAt?:number; loaded?:number; rise?:number; reason?:string
  at:number; center:ReturnType<typeof torso>; vx:number; calibration:Calibration
  target:BodyPose; value:BodyPose; lost:boolean; locked:boolean
}
// Render-rate correction. Ignore tiny residuals; traverse a large change
// immediately, without buffering a second sample behind the phone.
function gain(delta:number,noise:number,dt:number){
  const excess=Math.abs(delta)/noise-1
  if(excess<=0)return 0
  const fast=clamp(excess/8)
  return (1-Math.exp(-dt*(1/85+fast/13)))*Math.min(1,excess)
}
const bands={head:.032,pitch:.028,roll:.025,legs:.005,shift:.009,turn:.028,hipTurn:.032,
  lean:.023,tilt:.017,crouch:.009,range:.012}
const axes=Object.keys(bands) as Array<keyof typeof bands>
export class BodyFusion {
  gameHz=0
  renderAge=0
  private fused=-Infinity
  private frames=0
  private since=0
  tracks=new Map<number,Track>()
  phones=new Map<number,{pose:MotionPose;at:number}>()
  lowerHands=false
  losses=0
  recoveries=0
  private pending=new Map<number,{at:number;last:number;x:number;hand:Hand;samples:number}>()
  private last=0
  private capture=-Infinity
  constructor(readonly count:number){}
  phone(id:number,pose:MotionPose|null,at:number){
    if(pose)this.phones.set(id,{pose,at})
    else this.phones.delete(id)
  }
  clear(){
    this.previous=undefined
    this.stableSince=undefined
    this.calibrated=false
    this.tracks.clear()
    this.consumed.clear()
    this.capture=this.fused=-Infinity
    this.renderAge=0
    this.frames=this.since=this.gameHz=0
    this.pending.clear()
    this.lowerHands=false
    this.losses=this.recoveries=0
  }
  // Session-only neutral pose. Never cache images, joint history or IMU calibration.
  private previous?:Calibration
  calibrated=false
  remember(now:number){
    const t=this.tracks.get(0)
    if(this.count===1&&this.calibrated&&t&&!t.locked&&!t.lost&&t.continuity.freshForCalibration(now))
      return t.calibration
  }
  reuse(previous?:Calibration){this.previous=previous}
  private attach(id:number,d:Detection,c:Calibration,at:number,received:number){
    const continuity=new PoseContinuity()
    const target=reconstruct(continuity.update(d,at,received),c)
    this.tracks.set(id,{continuity,points:d.image,world:d.world,at,center:torso(d),vx:0,calibration:c,target,
      value:{...target,left:target.left.clone(),right:target.right.clone(),confidence:{...target.confidence},weight:0},
      lost:false,locked:false})
  }
  private stableSince?:number
  updateCalibration(now:number){
    const tracks=[...this.tracks.values()]
    const fresh=this.next===-1&&tracks.every(t=>!t.lost&&t.continuity.freshForCalibration(now))
    if(this.calibrated){
      // A missed inference is not a request to stop the match.
      if(fresh||tracks.length===this.count&&tracks.every(t=>now-(t.confirmedAt??t.at)<1450))return true
      this.calibrated=false
      this.stableSince=undefined
    }
    if(!fresh||tracks.some(t=>Math.abs(t.vx)>=.00025||Math.abs(t.center.y-t.calibration.origin.y)>.06||
        Math.abs(t.center.x-t.calibration.origin.x)>.09)){
      this.stableSince=undefined
      return false
    }
    this.stableSince??=now
    return this.calibrated=now-this.stableSince>=450
  }
  get next(){
    for(let i=0;i<this.count;i++)if(!this.tracks.has(i)||this.tracks.get(i)?.locked)return i
    return -1
  }
  // Match by short-term motion only. Never assign a contested detection by array order.
  preview(now:number,people:Detection[],ids:Map<Detection,number>){
    const visible=new Map<Detection,number>()
    for(const [id,t] of this.tracks){
      if(t.locked)continue
      const image=t.continuity.preview(now)
      if(image)visible.set({image,world:t.world},id)
    }
    return {people:[...visible.keys(),...people.filter(d=>!ids.has(d))],ids:visible}
  }
  // An overloaded worker can still confirm identity. Never feed an expired
  // position to the rig, extend its display time or generate a gesture.
  confirmStationary(people:Detection[],at:number){
    if(at<=this.capture||people.length!==this.count||this.tracks.size!==this.count)return
    const tracks=[...this.tracks.values()]
    const matched=new Set<Detection>()
    for(const t of tracks){
      if(t.locked||t.lost||at-(t.confirmedAt??t.at)>850||Math.abs(t.vx)>.00018)return
      const matches=people.filter(d=>{
        if(!valid(d))return false
        const c=torso(d)
        return Math.hypot(c.x-t.center.x,c.y-t.center.y)<.045&&Math.abs(Math.log(c.h/t.center.h))<.17
      })
      if(matches.length!==1||matched.has(matches[0]))return
      matched.add(matches[0])
    }
    for(const t of tracks)t.confirmedAt=at
  }
  ingest(people:Detection[],at:number,received=at){
    const ids=new Map<Detection,number>()
    if(!Number.isFinite(at)||at<=this.capture)return ids
    // With slow inference a single dropped frame can span two capture periods.
    const maxSignalGap=Math.min(740,Math.max(420,2*(received-at)+80))
    if(at-this.capture>maxSignalGap)this.pending.clear()
    this.capture=at
    const candidates=people.filter(d=>valid(d,.41))
    // With several players the screen positions alone cannot establish identity.
    // Always require named linking again in that case.
    if(this.previous&&candidates.length){
      const c=this.previous,d=candidates[0],p=torso(d)
      this.previous=undefined
      if(this.count===1&&candidates.length===1&&valid(d)&&!this.tracks.size&&
         Math.hypot(p.x-c.origin.x,p.y-c.origin.y)<.055&&Math.abs(p.h/c.origin.h-1)<.14&&
         Math.abs(wrap(yaw(d.world,11)-c.shoulders))<.32&&!raised(d,c.hand==='right'?'left':'right')){
        this.attach(0,d,c,at,received)
        ids.set(d,0)
        return ids
      }
    }
    const claims=new Map<Detection,number[]>()
    const ambiguous=new Set<Detection>()
    for(const [id,t] of this.tracks){
      // Coast through a brief occlusion only while there is reliable motion
      // evidence. A long or stationary overlap requires a new hand signal.
      if(t.locked&&(at-t.at>260||Math.abs(t.vx)<.00025))continue
      const elapsed=at-t.at
      if(at-(t.confirmedAt??t.at)>850){t.locked=true;continue}
      const predicted=t.center.x+t.vx*Math.min(180,elapsed)
      const close=candidates.filter(d=>{
        const {x,y,h}=torso(d)
        return Math.abs(Math.log(h/t.center.h))<.64 &&
          Math.hypot(x-predicted,(y-t.center.y)*.65)<clamp(t.center.h*.49,.075,.19)
      })
      if(close.length>1){
        const error=(d:Detection)=>Math.abs(torso(d).x-predicted)
        close.sort((a,b)=>error(a)-error(b))
        if(error(close[1])-error(close[0])>.055)close.length=1
      }
      if(close.length>1){
        t.locked=true
        close.forEach(d=>ambiguous.add(d))
      } else if(close.length)claims.set(close[0],[...claims.get(close[0])??[],id])
    }
    for(const [d,players] of claims){
      if(players.length>1||ambiguous.has(d)){
        for(const i of players)this.tracks.get(i)!.locked=true
        ambiguous.add(d)
        continue
      }
      const id=players[0],t=this.tracks.get(id)!,center=torso(d)
      t.vx=.45*t.vx+.55*(center.x-t.center.x)/Math.max(16,at-t.at)
      const gap=at-t.at
      const origin=t.calibration.origin
      const rise=(origin.y-center.y)/origin.h
      const velocity=(rise-(t.rise??rise))*1000/Math.max(1,gap)
      t.rise=rise
      if(gap>220||Math.abs(center.h/origin.h-1)>.25)t.loaded=undefined
      else if(t.target.crouch>.075&&rise<-.05&&t.target.legs)t.loaded=at
      const hipRise=(t.calibration.hipY-(d.image[23].y+d.image[24].y)/2)/origin.h
      if(t.loaded!==undefined && at-t.loaded<650 && velocity>.85 && Math.min(hipRise,rise)>.12 && at-(t.jumpAt??-Infinity)>1000){
        t.jumpAt=at
        t.loaded=undefined
      }
      t.reason=at-(t.jumpAt??-Infinity)<400?'jump':!t.target.legs?'knees hidden':
        at-(t.loaded??-Infinity)<650?'loading':'grounded'
      t.confirmedAt=at
      t.points=d.image
      t.world=d.world
      t.center=center
      t.at=at
      t.target=reconstruct(t.continuity.update(d,at,received),t.calibration,t.target)
      if(t.lost)this.recoveries++
      t.locked=t.lost=false
      ids.set(d,id)
    }
    for(const [id,t] of this.tracks)if(!t.lost&&(t.locked||at-t.at>240)){
      if(t.locked)this.lowerHands=true
      t.lost=true
      this.losses++
    }
    const slots=Array.from({length:this.count},(_,i)=>i).filter(i=>!this.tracks.has(i)||this.tracks.get(i)?.locked)
    if(!slots.length){this.lowerHands=false;return ids}
    if(this.lowerHands){
      this.pending.clear()
      if(candidates.length&&!ambiguous.size&&candidates.every(d=>ids.has(d)||(!raised(d,'left')&&!raised(d,'right'))))this.lowerHands=false
      return ids
    }
    // When everyone signals together use the advertised order in the mirrored
    // preview, never MediaPipe's detection order. One signal links by name.
    const signals=candidates.filter(d=>valid(d)&&!ids.has(d)&&!ambiguous.has(d)&&raised(d,'left')!==raised(d,'right'))
      .sort((a,b)=>torso(b).x-torso(a).x)
    // After an unresolved crossing the players may have exchanged sides.
    // Ask by name, never silently reassign by their new screen order.
    if(signals.length>1&&slots.some(id=>this.tracks.has(id)))return ids
    if(ambiguous.size||!signals.length||signals.length!==1&&signals.length!==slots.length||
      signals.some((d,k)=>k>0&&torso(signals[k-1]).x-torso(d).x<.08))return ids
    const links=signals.map((d,k)=>{
      const id=slots[k],hand=this.phones.get(id)?.pose.hand
      const dominant:Hand=raised(d,'right')?'right':'left'
      return {id,d,dominant,center:torso(d),wrong:hand&&hand!==dominant}
    })
    if(links.some(link=>link.wrong)){this.pending.clear();return ids}
    for(const {id,dominant,center} of links){
      const prev=this.pending.get(id)
      if(!prev||at-prev.last>maxSignalGap||prev.hand!==dominant||Math.abs(center.x-prev.x)>.055){
        this.pending.set(id,{at,last:at,x:center.x,hand:dominant,samples:1})
      }else{prev.last=at;prev.samples++}
    }
    if(links.some(({id})=>{
      const p=this.pending.get(id)!
      return at-p.at<240||p.samples<3
    }))return ids
    for(const {id,d,dominant} of links){
      if(this.tracks.has(id))this.recoveries++
      this.attach(id,d,calibration(d,dominant),at,received)
      this.pending.delete(id)
      ids.set(d,id)
    }
    return ids
  }
  // Both sources use the console monotonic clock. Never delay a phone sample to wait for video.
  step(now:number){
    if(this.capture>this.fused&&now>=this.capture){
      this.fused=this.capture
      this.renderAge=now-this.capture
    }
    if(!this.since)this.since=now
    this.frames++
    if(now-this.since>=650){
      this.gameHz=this.frames*1000/(now-this.since)
      this.frames=0
      this.since=now
    }
    const dt=clamp(now-this.last,1,50)
    this.last=now
    const a=1-Math.exp(-dt/58)
    for(const [id,t] of this.tracks){
      const v=t.value,goal=t.target
      v.weight+=((t.locked?0:t.continuity.weight(now))-v.weight)*a
      const sample=this.phones.get(id)
      const phone=sample&&now-sample.at<220?sample.pose:undefined
      if(phone)v.hand=phone.hand
      const effort=phone?clamp(Math.max(vec(phone.omega).length()/9,vec(phone.acceleration).length()/15)):0
      // Fast takeover, slower release prevents alternating weights at packet boundaries.
      const speed=clamp((effort-.08)/.92)
      v.rapid+=(speed-v.rapid)*(speed>v.rapid?1:1-Math.exp(-dt/72))
      for(const h of hands){
        const confidence=goal.confidence[h]
        const target=confidence>.84?1:confidence<.20?0:confidence
        if(Math.abs(target-v.confidence[h])>.06||target===0||target===1)
          v.confidence[h]+=(target-v.confidence[h])*a
        if(target===0)continue
        for(const key of ['x','y','z'] as const){
          const delta=goal[h][key]-v[h][key]
          v[h][key]+=delta*gain(delta,key==='z'?.021:.012,dt)*Math.min(target,v.confidence[h])
        }
      }
      for(const k of axes){
        const delta=goal[k]-v[k]
        v[k]+=delta*gain(delta,bands[k],dt)
      }
    }
  }
  discardGestures(){
    for(const t of this.tracks.values()){
      t.loaded=t.jumpAt=undefined
    }
  }
  takeJump(id:number,now:number){
    const t=this.tracks.get(id)
    if(!t||t.locked||t.lost||t.jumpAt===undefined||Math.max(now,this.last)-t.jumpAt>340)return false
    if(this.consumed.get(id)===t.jumpAt)return false
    this.consumed.set(id,t.jumpAt)
    return true
  }
  private consumed=new Map<number,number>()
  get(id:number){
    const pose=this.tracks.get(id)?.value
    return pose && pose.weight>.01?pose:undefined
  }
}

// Translate the accessory with its wrist. Keep the IMU quaternion and the sport's link lengths.
export function fuseArm<T extends ArmPose>(arm:T,body:BodyPose|undefined,amount:number,links:readonly[number,number],mirror=false):T {
  if(!body)return arm
  const hand=arm.hand
  const influence=body.weight*body.confidence[hand]*amount*(hand===body.hand?1-.84*body.rapid:1)
  if(influence<.001)return arm
  const shoulder=vec(arm.shoulder),reach=vec(arm.wrist).sub(shoulder)
  const measured=body[hand].clone()
  if(mirror)measured.x*=-1
  const delta=measured.sub(reach).multiplyScalar(influence).clampLength(0,amount>.6?1.4:.24)
  reach.add(delta)
  if(reach.lengthSq()<1e-6)reach.set(0,-.16,0)
  const {wrist,elbow}=solveArmReach(shoulder,reach,Math.sign(shoulder.x),links)
  const center=vec(arm.center).sub(arm.wrist).add(wrist)
  return {...arm,wrist,elbow,center}
}
