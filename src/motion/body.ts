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
function valid(d:Detection){
  return [d.image,d.world].every(a=>a?.length===33 && a.every(p=>[p.x,p.y,p.z,p.visibility].every(Number.isFinite))) &&
    [11,12,23,24].every(i=>d.image[i].visibility>.5) && torso(d).h>.062
}
function raised(d:Detection,hand:Hand){
  const p=d.image,i=hand==='left'?11:12
  return p[i+4].visibility>.68 && p[i+4].y<p[i].y-.36*torso(d).h
}
function yaw(p:Joint[],i:number){
  return Math.atan2(p[i].z-p[i+1].z,Math.max(.05,p[i].x-p[i+1].x))
}
function calibration(d:Detection,hand:Hand){
  const p=d.world,neck=midpoint(p[11],p[12]),hip=midpoint(p[23],p[24])
  const arm=(i:number)=>clamp(vec(p[i]).distanceTo(p[i+2])+vec(p[i+2]).distanceTo(p[i+4]),.36,.88)
  const height=neck.distanceTo(hip)*1.45+[23,24].reduce((s,i)=>s+(vec(p[i]).distanceTo(p[i+2])+vec(p[i+2]).distanceTo(p[i+4]))/2,0)
  return {hand,origin:torso(d),height,shoulders:yaw(p,11),hips:yaw(p,23),lean:hip.z-neck.z,
    left:arm(11),right:arm(12)}
}
type Calibration=ReturnType<typeof calibration>
export interface BodyPose {
  left:Vector3; right:Vector3; confidence:Record<Hand,number>
  shift:number; turn:number; hipTurn:number; lean:number; tilt:number; crouch:number; weight:number
  hand:Hand; rapid:number; range:number
}
function reconstruct(d:Detection,c:Calibration):BodyPose {
  const p=d.world,neck=midpoint(p[11],p[12]),hip=midpoint(p[23],p[24])
  // Unmirrored front camera. Avatar +X is anatomical left, +Z faces the console.
  function reach(i:number,length:number){
    const v=vec(p[i+4]).sub(p[i])
    return v.set(v.x,-v.y,-v.z).multiplyScalar(.65/length).clampLength(0,.69)
  }
  function knee(i:number){
    const a=vec(p[i]).sub(p[i+2]),b=vec(p[i+2]).sub(p[i+4])
    return strength(Math.min(p[i+2].visibility,p[i+4].visibility))*clamp((Math.PI-a.angleTo(b)-.16)/1.35)
  }
  return {hand:c.hand,rapid:0,weight:1,range:c.origin.h/torso(d).h,
    left:reach(11,c.left),right:reach(12,c.right),
    confidence:{left:strength(p[15].visibility),right:strength(p[16].visibility)},
    shift:clamp(hip.x-(p[27].x+p[28].x)*.5,-.13,.13)*strength(Math.min(p[27].visibility,p[28].visibility)),
    turn:clamp(yaw(p,11)-c.shoulders,-1,1),hipTurn:clamp(yaw(p,23)-c.hips,-.6,.6),
    lean:clamp((hip.z-neck.z-c.lean)*1.7,-.18,.52),tilt:clamp((hip.x-neck.x)*1.6,-.32,.32),
    crouch:.145*(knee(23)+knee(24))}
}
interface Track {
  points:Joint[]; world:Joint[]
  at:number; center:ReturnType<typeof torso>; vx:number; calibration:Calibration
  target:BodyPose; value:BodyPose; lost:boolean; locked:boolean
}
export class BodyFusion {
  tracks=new Map<number,Track>()
  phones=new Map<number,{pose:MotionPose;at:number}>()
  lowerHands=false
  losses=0
  recoveries=0
  private pending?:{at:number;x:number;id:number;hand:Hand}
  private last=0
  private capture=-Infinity
  constructor(readonly count:number){}
  phone(id:number,pose:MotionPose|null,at:number){
    if(pose)this.phones.set(id,{pose,at})
    else this.phones.delete(id)
  }
  clear(){
    this.tracks.clear()
    this.capture=-Infinity
    this.pending=undefined
    this.lowerHands=false
    this.losses=this.recoveries=0
  }
  get next(){
    for(let i=0;i<this.count;i++)if(!this.tracks.has(i)||this.tracks.get(i)?.locked)return i
    return -1
  }
  // Match by short-term motion only. Never assign a contested detection by array order.
  ingest(people:Detection[],at:number){
    const ids=new Map<Detection,number>()
    if(!Number.isFinite(at)||at<=this.capture)return ids
    if(at-this.capture>420)this.pending=undefined
    this.capture=at
    const candidates=people.filter(valid)
    const claims=new Map<Detection,number[]>()
    const ambiguous=new Set<Detection>()
    for(const [id,t] of this.tracks){
      if(t.locked)continue
      const elapsed=at-t.at
      if(elapsed>850){t.locked=true;continue}
      const predicted=t.center.x+t.vx*Math.min(180,elapsed)
      const close=candidates.filter(d=>{
        const {x,y,h}=torso(d)
        return Math.abs(Math.log(h/t.center.h))<.64 &&
          Math.hypot(x-predicted,(y-t.center.y)*.65)<clamp(t.center.h*.49,.075,.19)
      })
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
      t.points=d.image
      t.world=d.world
      t.center=center
      t.at=at
      t.target=reconstruct(d,t.calibration)
      if(t.lost)this.recoveries++
      t.lost=false
      ids.set(d,id)
    }
    for(const [id,t] of this.tracks)if(!t.lost&&(t.locked||at-t.at>240)){
      if(t.locked)this.lowerHands=true
      t.lost=true
      this.losses++
    }
    if(this.lowerHands){
      this.pending=undefined
      if(candidates.length&&!ambiguous.size&&candidates.every(d=>!raised(d,'left')&&!raised(d,'right')))this.lowerHands=false
      return ids
    }
    const id=this.next
    const hand=this.phones.get(id)?.pose.hand
    const signals=candidates.filter(d=>!ids.has(d)&&!ambiguous.has(d)&&
      raised(d,'left')!==raised(d,'right')&&(!hand||raised(d,hand)))
    if(id<0||signals.length!==1){this.pending=undefined;return ids}
    const d=signals[0],dominant=hand??(raised(d,'right')?'right':'left'),center=torso(d)
    const prev=this.pending
    if(!prev||prev.id!==id||prev.hand!==dominant||Math.abs(center.x-prev.x)>.065){
      this.pending={at,x:center.x,id,hand:dominant}
    }else if(at-prev.at>=360){
      const c=calibration(d,dominant),target=reconstruct(d,c)
      if(this.tracks.has(id))this.recoveries++
      this.tracks.set(id,{points:d.image,world:d.world,at,center,vx:0,calibration:c,target,value:{...target,left:target.left.clone(),
        right:target.right.clone(),confidence:{...target.confidence},weight:0},lost:false,locked:false})
      this.pending=undefined
      ids.set(d,id)
    }
    return ids
  }
  // Both sources use the console monotonic clock. Never delay a phone sample to wait for video.
  step(now:number){
    const dt=clamp(now-this.last,1,50)
    this.last=now
    const a=1-Math.exp(-dt/58)
    for(const [id,t] of this.tracks){
      const v=t.value,goal=t.target,age=now-t.at
      v.weight+=((t.locked?0:clamp((520-age)/310))-v.weight)*a
      const sample=this.phones.get(id)
      const phone=sample&&now-sample.at<220?sample.pose:undefined
      if(phone)v.hand=phone.hand
      v.rapid=phone?clamp(Math.max(vec(phone.omega).length()/9,vec(phone.acceleration).length()/15)):0
      for(const h of hands){
        v.confidence[h]+=(goal.confidence[h]-v.confidence[h])*a
        if(goal.confidence[h]>0)v[h].lerp(goal[h],a*goal.confidence[h])
      }
      for(const k of ['shift','turn','hipTurn','lean','tilt','crouch','range'] as const)v[k]+=(goal[k]-v[k])*a
    }
  }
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
