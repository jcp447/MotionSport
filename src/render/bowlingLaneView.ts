import * as THREE from 'three'
import type { BowlingFrame } from '../core/bowling'
import type { Vec3 } from '../motion/types'
import { Shapes } from './shapes'

export function bowlingDashes(guide:NonNullable<BowlingFrame['guide']>, add:(a:Vec3,b:Vec3)=>void) {
  const {from,to}=guide
  const stop = Math.abs(to.x)>1.68 ? (Math.sign(to.x)*1.68-from.x)/(to.x-from.x) : 1
  const point=(t:number)=>({x:from.x+(to.x-from.x)*t,y:from.y,z:from.z+(to.z-from.z)*t})
  for(let step=0;step<23;step++) {
    const start=step/23
    if(start>=stop) break
    add(point(start),point(Math.min(stop,start+.027)))
  }
}

export class BowlingLaneView extends THREE.Group {
  private guide: THREE.InstancedMesh
  private trail: THREE.Line
  private setter: THREE.Mesh
  private coordinate = new THREE.Object3D()

  constructor(material:THREE.Material) {
    super()
    this.guide=new THREE.InstancedMesh(new THREE.BoxGeometry(1,1,1),
      new THREE.MeshBasicMaterial({color:'#3e9452',transparent:true,opacity:.93}),23)
    this.guide.frustumCulled=false
    const path=new THREE.BufferGeometry().setAttribute('position',new THREE.BufferAttribute(new Float32Array(300),3))
    this.trail=new THREE.Line(path,new THREE.LineBasicMaterial({color:'#ffba64',depthTest:false}))
    this.trail.frustumCulled=false
    const setter=new Shapes(true)
    setter.box([0,0,0],[3.60,.20,.27],'#b2bbb5')
    setter.box([0,-.013,.143],[3.35,.043,.033],'#63708a')
    for(let i=0;i<7;i++) setter.box([.48*(i-3),0,.169],[.22,.095,.013],i%2===0?'#dca95e':'#33444d')
    this.setter=setter.mesh(material)
    this.add(this.guide,this.trail,this.setter)
  }

  update(data:BowlingFrame) {
    this.guide.count=0
    if(data.guide) bowlingDashes(data.guide,(a,b)=>{
      const node=this.coordinate
      node.position.set((a.x+b.x)*.5,.015,(a.z+b.z)*.5)
      node.rotation.y=Math.atan2(b.x-a.x,b.z-a.z)
      node.scale.set(.055,.007,Math.hypot(b.x-a.x,b.z-a.z))
      node.updateMatrix()
      this.guide.setMatrixAt(this.guide.count++,node.matrix)
    })
    this.guide.instanceMatrix.needsUpdate=true
    const positions=this.trail.geometry.getAttribute('position')
    const trail=data.debug?.trail??[]
    for(const [i,p] of trail.entries()) positions.setXYZ(i,p.x,p.y,p.z)
    positions.needsUpdate=true
    this.trail.geometry.setDrawRange(0,trail.length)
    this.setter.visible=data.setter>0
    this.setter.position.set(0,1.30-data.setter*1.14,-8.92)
  }

  dispose() {
    this.guide.geometry.dispose()
    ;(this.guide.material as THREE.Material).dispose()
    this.trail.geometry.dispose()
    ;(this.trail.material as THREE.Material).dispose()
    this.setter.geometry.dispose()
    this.removeFromParent()
  }
}
