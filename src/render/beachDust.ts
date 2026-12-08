import { BufferAttribute, BufferGeometry, DynamicDrawUsage, Points, PointsMaterial } from 'three'
import type { Entity } from '../core/types'

/** One small, recycled buffer, shared by every viewport. */
export class BeachDust extends Points {
  private sprites = Array.from({length:48},()=>({x:0,y:0,z:0,vx:0,vy:0,vz:0,life:0}))
  private positions = new Float32Array(this.sprites.length*3)
  private trail = new Map<string,{x:number;z:number;y:number;distance:number}>()
  private cursor = 0

  constructor() {
    super(new BufferGeometry(),new PointsMaterial({color:'#e4c384',size:.12,transparent:true,opacity:.44,depthWrite:false}))
    this.geometry.setAttribute('position',new BufferAttribute(this.positions,3).setUsage(DynamicDrawUsage))
    this.frustumCulled=false
  }

  update(entities:Entity[],dt:number) {
    for(const entity of entities) {
      if(entity.kind!=='player') continue
      const last=this.trail.get(entity.id)
      if(!last){ this.trail.set(entity.id,{...entity,distance:0}); continue }
      const dx=entity.x-last.x,dz=entity.z-last.z
      last.distance+=Math.hypot(dx,dz)
      const landed=last.y>.015&&entity.y<=0, jumped=last.y<=.03&&entity.y>.03
      if(landed||jumped||(!entity.airborne&&last.distance>.62&&Math.hypot(dx,dz)>dt*2.8)){
        last.distance=0
        for(let i=0;i<(landed?5:3);i++){
          const p=this.sprites[this.cursor++%this.sprites.length]
          const angle=this.cursor*2.39996
          Object.assign(p,{x:entity.x+Math.cos(angle)*.18,y:.032,z:entity.z+Math.sin(angle)*.16,
            vx:Math.cos(angle)*.75-dx*1.1,vy:.63+(i%3)*.14,vz:Math.sin(angle)*.75-dz*1.1,life:.27+(i%3)*.06})
        }
      }
      Object.assign(last,{x:entity.x,y:entity.y,z:entity.z})
    }
    let count=0
    for(const p of this.sprites){
      if((p.life-=dt)<=0) continue
      p.x+=p.vx*dt;p.z+=p.vz*dt;p.vy-=3.5*dt;p.y=Math.max(.014,p.y+p.vy*dt)
      this.positions[count++]=p.x;this.positions[count++]=p.y;this.positions[count++]=p.z
    }
    this.geometry.setDrawRange(0,count/3)
    this.geometry.getAttribute('position').needsUpdate=true
  }
}
