import { Vector3 } from 'three'
import type { VolleyballFrame } from '../core/volleyball'
import type { Vec3 } from '../motion/types'

export const volleyballContactColors = { active:'#bafa73', inactive:'#69dbea', trajectory:'#ffe690', outgoing:'#ff936d', normal:'#eabfff',
  radius:'#ffffff', normalImpulse:'#fca5a5', tangentialImpulse:'#5eead4', incoming:'#ffaa72' }
type Color = keyof typeof volleyballContactColors

export function drawVolleyballContactOverlay(frame:VolleyballFrame, line:(a:Vec3,b:Vec3,color:Color)=>void) {
  for (const {surface,attack,arm} of frame.diagnostics) {
    if (attack) {
      for (let i=1;i<attack.trace.length;i++) {
        const {palm,active}=attack.trace[i]
        line(attack.trace[i-1].palm,palm,active?'active':'inactive')
      }
      if (arm) line(arm.palm,new Vector3().copy(arm.palm).addScaledVector(new Vector3().copy(attack.normal),.40),'normal')
      if (attack.intercept) line(new Vector3().copy(attack.intercept).addScaledVector(new Vector3().copy(attack.incoming),-.12),attack.intercept,'incoming')
    }
    if (!surface) continue
    const {a,b,radius,active}=surface
    const color=active?'active':'inactive'
    const axis=new Vector3().copy(b).sub(a).normalize()
    if (axis.lengthSq()<.5) axis.set(0,1,0)
    const u=new Vector3().crossVectors(axis,Math.abs(axis.y)>.85?new Vector3(1,0,0):new Vector3(0,1,0)).normalize()
    const v=new Vector3().crossVectors(axis,u)
    const radial=new Vector3(), next=new Vector3()
    for (let k=0;k<12;k++) {
      const angle=k*Math.PI/6, end=angle+Math.PI/6
      radial.copy(u).multiplyScalar(Math.cos(angle)*radius).addScaledVector(v,Math.sin(angle)*radius)
      next.copy(u).multiplyScalar(Math.cos(end)*radius).addScaledVector(v,Math.sin(end)*radius)
      const a0=new Vector3().copy(a).add(radial), a1=new Vector3().copy(a).add(next)
      const b0=new Vector3().copy(b).add(radial), b1=new Vector3().copy(b).add(next)
      line(a0,a1,color); line(b0,b1,color)
      if (k%3) continue
      line(a0,b0,color)
      for (const [center,direction] of [[a,-1],[b,1]] as const) {
        let last=new Vector3().copy(center).add(radial)
        for (let n=1;n<=4;n++) {
          const angle=n*Math.PI/8
          const point=new Vector3().copy(center).addScaledVector(radial,Math.cos(angle)).addScaledVector(axis,direction*radius*Math.sin(angle))
          line(last,point,color); last=point
        }
      }
    }
  }
  for (let i=1;i<frame.trajectory.length;i++) line(frame.trajectory[i-1],frame.trajectory[i],'trajectory')
  if (frame.impact) {
    const {at,center,outgoing,normal,normalImpulse,tangentialImpulse}=frame.impact
    const point=new Vector3().copy(at)
    line(at,point.clone().addScaledVector(new Vector3().copy(normal),.52),'normal')
    line(at,point.clone().addScaledVector(new Vector3().copy(outgoing),.065),'outgoing')
    line(center,at,'radius')
    line(at,point.clone().addScaledVector(new Vector3().copy(normalImpulse),.095),'normalImpulse')
    line(at,point.clone().addScaledVector(new Vector3().copy(tangentialImpulse),.095),'tangentialImpulse')
  }
}
