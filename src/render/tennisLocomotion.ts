import { Vector3 } from 'three'
import type { Entity, GameFrame } from '../core/types'
import { ankleHeight, heelPivot, toePivot } from './tennisFoot'

type Foot = { x: number; z: number; yaw: number; pitch: number; lift: number; landPitch: number; contactTime: number }
type AirborneStep = {
  foot: number; phase: number; duration: number; running: number
  fromX: number; fromZ: number; fromYaw: number; fromPitch: number; toX: number; toZ: number; toYaw: number
}
const plant = (x: number,z: number,yaw: number): Foot => ({x,z,yaw,pitch:0,lift:0,landPitch:0,contactTime:1})
const clamp = (n: number,min: number,max: number) => Math.min(max,Math.max(min,n))
const ease = (n: number) => { const t = clamp(n,0,1); return t*t*(3-2*t) }
const mix = (a:number,b:number,t:number) => a+(b-a)*t
const angle = (n:number) => Math.atan2(Math.sin(n),Math.cos(n))
export const tennisCourtYaw = (e: Entity) => e.yaw ?? (e.z>=0 ? Math.PI : 0)

/** Re-establish the hitting stance before the ball reaches this player's depth. */
export function tennisStrokeStance(frame: GameFrame, player: Entity) {
  const telemetry = frame.tennis
  if (!telemetry?.presentation?.inPlay || player.action) return true
  const ball = frame.entities.find(e=>e.kind === 'ball')
  if (!ball) return true
  const speed = telemetry.ballVelocity.z
  if (Math.abs(speed)<.5 || Math.abs(ball.z-player.z)<1.70) return true
  const seconds = (player.z-ball.z)/speed
  return seconds >= 0 && seconds < .52
}

/** An athlete's planted sole anchor and heading stay in court space while the ankle rolls around it. */
export class TennisLocomotion {
  readonly feet = [plant(0,0,0),plant(0,0,0)]
  forward = 0
  lateral = 0
  yaw = 0
  height = 0
  support = .5
  private x = NaN
  private z = NaN
  private vx = 0
  private vz = 0
  private stillFor = 0
  private lastFoot = 1
  private step?: AirborneStep

  update(e: Entity, dt: number, braced = false) {
    const courtYaw = tennisCourtYaw(e)
    const spacing = e.baseballBat ? .56 : .42
    const dx = e.x-this.x, dz = e.z-this.z
    const distance = Math.hypot(dx,dz)
    this.x = e.x
    this.z = e.z
    if (!Number.isFinite(distance) || distance>1.15) {
      this.yaw = courtYaw
      this.vx = this.vz = this.lateral = this.forward = this.height = 0
      this.support = .5
      this.stillFor = 0
      this.step = undefined
      this.lastFoot = 1
      const cos = Math.cos(courtYaw), sin = Math.sin(courtYaw)
      this.feet.forEach((f,i)=>Object.assign(f,plant(e.x+cos*(i-.5)*spacing,e.z-sin*(i-.5)*spacing,courtYaw)))
      return
    }
    const seconds = Math.max(.002,dt)
    const vx = dx/seconds, vz = dz/seconds
    const blend = 1-Math.exp(-12*dt)
    this.vx = mix(this.vx,vx,blend)
    this.vz = mix(this.vz,vz,blend)
    const speed = Math.hypot(this.vx,this.vz)
    const running = ease((speed-2.25)/1.75)
    this.stillFor = distance<.001 ? this.stillFor+dt : 0
    const target = !braced && this.stillFor<.05 && speed>.48 ? Math.atan2(this.vx,this.vz) : courtYaw
    const maxTurn = (braced ? 10.5 : 8.5)*dt
    this.yaw += clamp(angle(target-this.yaw)*blend,-maxTurn,maxTurn)
    const cos = Math.cos(this.yaw), sin = Math.sin(this.yaw)
    this.lateral = mix(this.lateral,cos*vx-sin*vz,blend)
    this.forward = mix(this.forward,sin*vx+cos*vz,blend)
    const moving = distance>.003 && speed>.22

    if (!this.step) {
      let foot = 1-this.lastFoot
      const fromRest = (i: number) => Math.hypot(this.feet[i].x-e.x-cos*(i-.5)*spacing,
        this.feet[i].z-e.z+sin*(i-.5)*spacing)+Math.abs(angle(this.yaw-this.feet[i].yaw))*.12
      const threshold = moving ? .075 : .13
      if (fromRest(foot)<threshold && !moving) foot = this.lastFoot
      if (fromRest(foot)>=threshold) {
        const state = this.feet[foot]
        const duration = moving ? clamp(.405/(.88+.43*speed),.086,.36) : .153
        this.step = {foot,phase:0,duration,running:moving ? running : 0,fromX:state.x,fromZ:state.z,fromYaw:state.yaw,
          fromPitch:state.pitch,toX:state.x,toZ:state.z,toYaw:this.yaw}
        this.landAt(this.step,e,cos,sin,vx,vz,moving,1)
      }
    }

    const step = this.step
    if (!step) {
      for (const foot of this.feet) {
        foot.contactTime += dt
        foot.pitch = this.loadPitch(foot)
      }
      this.height = mix(this.height,0,blend)
      this.support = mix(this.support,.5,blend)
      return
    }

    const foot = this.feet[step.foot], stance = this.feet[1-step.foot]
    const phase = step.phase = Math.min(1,step.phase+Math.max(dt/step.duration,distance/.72))
    step.running = mix(step.running,moving ? running : 0,blend)
    if (phase<.67) this.landAt(step,e,cos,sin,vx,vz,moving,1-Math.exp(-20*dt))
    const travel = ease(phase)
    const clearance = (step.foot-.5)*.11*Math.sin(Math.PI*phase)
    foot.x = mix(step.fromX,step.toX,travel)+Math.cos(step.toYaw)*clearance
    foot.z = mix(step.fromZ,step.toZ,travel)-Math.sin(step.toYaw)*clearance
    foot.yaw = step.fromYaw+angle(step.toYaw-step.fromYaw)*travel
    foot.lift = mix(.071,.153,step.running)*Math.sin(Math.PI*phase)**1.35
    const landing = moving ? mix(-.30,.06,step.running) : -.14
    foot.pitch = phase<.34 ? mix(step.fromPitch,0,ease(phase/.34)) : mix(0,landing,ease((phase-.34)/.66))
    stance.contactTime += dt
    const load = this.loadPitch(stance)
    const rolling = ease((phase-.53)/.47)*mix(.39,.55,step.running)*ease(speed/1.1)
    stance.pitch = load+rolling
    this.height = mix(this.height,(Math.sin(Math.PI*phase)-.42)*mix(.024,.048,step.running),blend)
    this.support = mix(this.support,step.foot===0 ? 1 : 0,blend)
    if (phase>=1) {
      foot.lift = 0
      foot.landPitch = landing
      foot.contactTime = 0
      // Return the trailing foot smoothly to flat if movement stops here.
      stance.landPitch = stance.pitch
      stance.contactTime = 0
      this.lastFoot = step.foot
      this.step = undefined
    }
  }

  private loadPitch(foot: Foot) {
    return foot.landPitch*(1-ease(foot.contactTime/(foot.landPitch>0 ? .104 : .088)))
  }

  private landAt(step: AirborneStep,e: Entity,cos: number,sin: number,vx: number,vz: number,moving: boolean,blend: number) {
    const side = (step.foot-.5)*mix(e.baseballBat ? .56 : .42,.30,step.running)
    const horizon = moving ? Math.min(step.duration,.72/Math.max(1,Math.hypot(vx,vz)))*(1.43-step.phase) : 0
    const stance = this.feet[1-step.foot]
    const x = e.x+cos*side+mix(vx,this.vx,.32)*horizon-stance.x
    const z = e.z-sin*side+mix(vz,this.vz,.32)*horizon-stance.z
    // Keep both ankles within one attainable stride even during a hard reversal.
    const reach = Math.min(1,.89/Math.max(.001,Math.hypot(x,z)))
    step.toX = mix(step.toX,stance.x+x*reach,blend)
    step.toZ = mix(step.toZ,stance.z+z*reach,blend)
    step.toYaw += angle(this.yaw-step.toYaw)*blend
  }
}

export const thighLength = .375
export const calfLength = .345
const maxReach = thighLength+calfLength-.006

/** Ground anchor stays fixed at the heel on landing and the tip during push-off. */
function ankleAt(foot: Foot) {
  const heelOrToe = foot.pitch<0 ? heelPivot : toePivot
  const cos = Math.cos(foot.pitch), sin = Math.sin(foot.pitch)
  const slip = heelOrToe*(1-cos)+ankleHeight*sin
  return new Vector3(foot.x+Math.sin(foot.yaw)*slip,
    foot.lift+ankleHeight*cos+heelOrToe*sin,foot.z+Math.cos(foot.yaw)*slip)
}

export function solveTennisLegs(e: Entity,walk: TennisLocomotion) {
  const dive=e.volleyballDive, facing=dive?.yaw??walk.yaw
  const cos = Math.cos(facing), sin = Math.sin(facing)
  const ankles = walk.feet.map((foot,i)=>{
    if (e.airborne) return new Vector3((i-.5)*.37,.115+e.y*.105,(i-.5)*.16)
    const ankle = ankleAt(foot), x = ankle.x-e.x, z = ankle.z-e.z
    ankle.set(cos*x-sin*z,ankle.y,sin*x+cos*z)
    if (dive) ankle.lerp(new Vector3((i-.5)*.35,ankleHeight+dive.lift,-.53+i*.10),dive.extension)
    return ankle
  })
  const hips = ankles.map((_,i)=>new Vector3((i-.5)*.294,.763,0))
  const midX = (ankles[0].x+ankles[1].x)/2, midZ = (ankles[0].z+ankles[1].z)/2
  if (e.baseballBat?.turn) for (const hip of hips) hip.applyAxisAngle(new Vector3(0,1,0),e.baseballBat.turn*.36)
  if(e.body&&!dive)for(const hip of hips)hip.applyAxisAngle(new Vector3(0,1,0),Math.atan2(Math.sin(e.body.hipTurn),Math.cos(e.body.hipTurn))*e.body.weight)
  const spanX = ankles[1].x-ankles[0].x-(hips[1].x-hips[0].x), spanZ = ankles[1].z-ankles[0].z
  const halfSpan = Math.hypot(spanX,spanZ)*.5
  const transfer = (walk.support-.5)*.15
  const shift = new Vector3(-midX*.29+spanX*transfer,0,-midZ*.29+spanZ*transfer)
  if(e.body&&!dive)shift.x+=e.body.shift*e.body.weight*.64
  shift.clampLength(0,Math.max(0,maxReach-.016-halfSpan))
  const offset = shift.add(new Vector3(midX,0,midZ))
  if (dive) offset.multiplyScalar(1-dive.extension)
  let hipHeight = .763+walk.height-(e.crouch ?? 0)+(dive?.lift??0)
  for (let i=0;i<2;i++) {
    const horizontal = Math.hypot(hips[i].x+offset.x-ankles[i].x,(e.body?hips[i].z:0)+offset.z-ankles[i].z)
    hipHeight = Math.min(hipHeight,ankles[i].y+Math.sqrt(Math.max(0,maxReach**2-horizontal**2)))
  }
  offset.y = hipHeight-.763
  const legs = hips.map((hip,i)=>{
    if(e.sword && e.boxing){
      // The duel torso already owns the duck and hip pivot. Walk controls
      // foot planting only, including through recoil and whole-body falls.
      hip.set((i-.5)*.24,.775,0).applyQuaternion(e.boxing.rotation).add(e.boxing.pivot)
      if(i===1)ankles[i].y+=(e.sword.lift??0)
      ankles[i].sub(hip).clampLength(.14,maxReach).add(hip)
    }else hip.add(offset)
    const ankle = ankles[i], axis = ankle.clone().sub(hip)
    if (dive && axis.lengthSq()>maxReach**2) {
      const ratio=Math.sqrt(Math.max(0,maxReach**2-axis.y**2))/Math.max(.001,Math.hypot(axis.x,axis.z))
      ankle.x=hip.x+axis.x*ratio
      ankle.z=hip.z+axis.z*ratio
      axis.subVectors(ankle,hip)
    }
    const reach = axis.length()
    axis.normalize()
    const yaw = angle(walk.feet[i].yaw-facing)*(1-(dive?.extension??0))
    const flex = yaw*.34
    const pole = new Vector3(Math.sin(flex)+(i-.5)*.21,0,Math.cos(flex))
    if (dive) pole.y=dive.extension*.60
    pole.addScaledVector(axis,-pole.dot(axis)).normalize()
    const mid = (thighLength**2+reach**2-calfLength**2)/(2*Math.max(.03,reach))
    const knee = hip.clone().addScaledVector(axis,mid)
      .addScaledVector(pole,Math.sqrt(Math.max(0,thighLength**2-mid**2)))
    return {hip,knee,ankle,pitch:walk.feet[i].pitch*(1-(dive?.extension??0)),yaw}
  })
  return {offset,legs}
}
