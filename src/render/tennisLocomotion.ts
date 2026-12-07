import { Vector3 } from 'three'
import type { Entity, GameFrame } from '../core/types'

type Step = { x: number; z: number; lift: number; fromX: number; fromZ: number; toX: number; toZ: number }
const plant = (x: number, z: number): Step => ({ x, z, lift: 0, fromX: x, fromZ: z, toX: x, toZ: z })
const ease = (n: number) => n*n*(3-2*n)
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

/** A stance foot stays in court coordinates. Only the free foot follows the athlete. */
export class TennisLocomotion {
  readonly feet = [plant(0,0), plant(0,0)]
  forward = 0
  lateral = 0
  height = 0
  yaw = 0
  private x = NaN
  private z = NaN
  private vx = 0
  private vz = 0
  private swing = 0
  private phase = 1

  update(e: Entity, dt: number, braced = false) {
    const courtYaw = tennisCourtYaw(e)
    const dx = e.x-this.x, dz = e.z-this.z
    const distance = Math.hypot(dx,dz)
    this.x = e.x
    this.z = e.z
    if (!Number.isFinite(distance) || distance > 1.15) {
      this.yaw = courtYaw
      this.vx = this.vz = 0
      const cos = Math.cos(courtYaw), sin = Math.sin(courtYaw)
      this.feet.forEach((f,i) => Object.assign(f, plant(e.x + cos*(i-.5)*.44,e.z - sin*(i-.5)*.44)))
      this.phase = 1
      this.lateral = this.forward = this.height = 0
      return
    }
    const seconds = Math.max(.002,dt)
    const vx = dx/seconds, vz = dz/seconds
    const blend = 1 - Math.exp(-12*dt)
    this.vx += (vx-this.vx)*blend
    this.vz += (vz-this.vz)*blend
    const running = !braced && Math.hypot(this.vx,this.vz)>.82
    const target = running ? Math.atan2(this.vx,this.vz) : courtYaw
    const turn = Math.atan2(Math.sin(target-this.yaw),Math.cos(target-this.yaw))
    const maxTurn = (braced ? 10.5 : 8.5)*dt
    this.yaw += Math.max(-maxTurn,Math.min(maxTurn,turn*blend))
    const cos = Math.cos(this.yaw), sin = Math.sin(this.yaw)
    this.lateral += (cos*vx - sin*vz - this.lateral)*blend
    this.forward += (sin*vx + cos*vz - this.forward)*blend
    if (this.phase >= 1) {
      const i = 1-this.swing
      const foot = this.feet[i], side = (i-.5)*.44
      const restX = e.x+cos*side, restZ = e.z-sin*side
      if (Math.hypot(foot.x-restX,foot.z-restZ) > .14) {
        this.swing = i
        this.phase = 0
        foot.fromX = foot.x
        foot.fromZ = foot.z
        foot.toX = restX+Math.max(-.53,Math.min(.53,vx*.10))
        foot.toZ = restZ+Math.max(-.53,Math.min(.53,vz*.10))
      }
    }
    const foot = this.feet[this.swing]
    const cadence = distance < .008 ? 8.5 : 5.5
    this.phase = Math.min(1,this.phase + Math.max(dt*cadence,distance/.65))
    const t = ease(this.phase)
    foot.x = foot.fromX + (foot.toX-foot.fromX)*t
    foot.z = foot.fromZ + (foot.toZ-foot.fromZ)*t
    foot.lift = .15 * Math.sin(Math.PI*this.phase)
    this.height = foot.lift * .22
  }
}

export const thighLength = .375
export const calfLength = .345
const maxReach = thighLength+calfLength-.006

export function solveTennisLegs(e: Entity, walk: TennisLocomotion) {
  const cos = Math.cos(walk.yaw), sin = Math.sin(walk.yaw)
  const ankles = walk.feet.map(foot=>{
    const x = foot.x-e.x, z = foot.z-e.z
    return new Vector3(cos*x-sin*z,foot.lift+.115,sin*x+cos*z)
  })
  const hips = ankles.map((_,i)=>new Vector3((i-.5)*.294,.763+walk.height,0))
  const offset = ankles[0].clone().add(ankles[1]).multiplyScalar(.5)
  offset.y = 0
  offset.clampLength(0,.35).multiplyScalar(.84)
  let hipHeight = hips[0].y
  for (let i=0;i<2;i++) {
    const horizontal = Math.hypot(hips[i].x+offset.x-ankles[i].x,offset.z-ankles[i].z)
    hipHeight = Math.min(hipHeight,ankles[i].y+Math.sqrt(Math.max(.18**2,maxReach**2-horizontal**2)))
  }
  offset.y = hipHeight-.763
  const legs = hips.map((hip,i)=>{
    hip.setY(.763).add(offset)
    const ankle = ankles[i], axis = ankle.clone().sub(hip)
    const reach = Math.min(maxReach,Math.max(.055,axis.length()))
    axis.normalize()
    ankle.copy(hip).addScaledVector(axis,reach)
    const pole = new Vector3((i-.5)*.30,0,1)
    pole.addScaledVector(axis,-pole.dot(axis)).normalize()
    const mid = (thighLength**2+reach**2-calfLength**2)/(2*reach)
    const knee = hip.clone().addScaledVector(axis,mid)
      .addScaledVector(pole,Math.sqrt(Math.max(0,thighLength**2-mid**2)))
    return {hip,knee,ankle}
  })
  return {offset,legs}
}
