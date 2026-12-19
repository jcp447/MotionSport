import type { ImuReading } from './fusion'
import type { Vec3 } from './types'

const scaled=(v:Vec3|null,k:number)=>v && k!==1?{x:v.x*k,y:v.y*k,z:v.z*k}:v

/** Physical device coordinates, independent of CSS rotation. Learn the
 * accelerometer convention only with the phone resting screen-up. */
export class DeviceBasis {
  scale=1
  private samples=0
  private candidate=1
  reset() { this.samples=0; this.scale=this.candidate=1 }

  read<T extends ImuReading>(s:T, locked:boolean):T {
    const {gravity:g,linear:a,orientation:o}=s
    if (!locked && g) {
      const z=g.z-(a?.z??0)
      const length=Math.hypot(g.x-(a?.x??0),g.y-(a?.y??0),z)
      const unit=length>.88 && length<1.12 ? 9.80665 : 1
      const up=o?Math.cos(o.beta*Math.PI/180)*Math.cos(o.gamma*Math.PI/180):1
      if(up>.96 && Math.abs(length*unit-9.81)<1 && Math.abs(z)>.96*length) {
        const factor=Math.sign(z)*unit
        if(factor!==this.candidate){this.samples=0;this.candidate=factor}
        if(++this.samples>=3) this.scale=factor
      }
    }
    return this.scale===1?s:{...s,gravity:scaled(g,this.scale),linear:scaled(a,this.scale)}
  }
}
