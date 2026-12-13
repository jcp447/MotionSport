import * as THREE from 'three'
import { Reflector } from 'three/addons/objects/Reflector.js'
import { bowlingLane, type BowlingFrame } from '../core/bowling'
import type { Vec3 } from '../motion/types'
import { Shapes } from './shapes'

const {halfWidth,spacing,deckEnd,apronEnd,foulLine}=bowlingLane
const floorCenter=(deckEnd+apronEnd)*.5

export function bowlingDashes(guide:NonNullable<BowlingFrame['guide']>, add:(a:Vec3,b:Vec3)=>void) {
  const {from,to}=guide
  const stop = Math.abs(to.x)>halfWidth ? (Math.sign(to.x)*halfWidth-from.x)/(to.x-from.x) : 1
  const point=(t:number)=>({x:from.x+(to.x-from.x)*t,y:from.y,z:from.z+(to.z-from.z)*t})
  for(let step=0;step<24;step++) {
    const start=step/24
    if(start>=stop) break
    add(point(start),point(Math.min(stop,start+.025)))
  }
}

function polishedFloor(low:boolean) {
  const width=low?288:512, height=low?160:288
  const reflection=new Reflector(new THREE.PlaneGeometry(7*spacing,apronEnd-deckEnd),{
    textureWidth:width,textureHeight:height,multisample:0,clipBias:.001,
    shader:{
      name:'Bowling varnish',
      uniforms:{color:{value:null},tDiffuse:{value:null},textureMatrix:{value:null}},
      vertexShader:`
        uniform mat4 textureMatrix;
        varying vec4 projected;
        varying vec2 floorPosition;
        varying vec3 worldPoint;
        void main() {
          projected = textureMatrix * vec4(position,1.0);
          floorPosition=vec2(position.x,${floorCenter.toFixed(5)}-position.y);
          worldPoint=(modelMatrix*vec4(position,1.0)).xyz;
          gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.0);
        }`,
      fragmentShader:`
        uniform sampler2D tDiffuse;
        varying vec4 projected;
        varying vec2 floorPosition;
        varying vec3 worldPoint;
        void main() {
          float lane=abs(mod(floorPosition.x+${(spacing*.5).toFixed(4)},${spacing.toFixed(4)})-${(spacing*.5).toFixed(4)});
          if(floorPosition.y<${foulLine.toFixed(4)} && lane>${halfWidth.toFixed(4)}) discard;
          vec2 uv=projected.xy/projected.w;
          vec2 spread=vec2(1.48/${width}.0,1.48/${height}.0);
          vec3 filtered=texture2D(tDiffuse,uv).rgb*.40;
          filtered+=(texture2D(tDiffuse,uv+vec2(spread.x,0.)).rgb+texture2D(tDiffuse,uv-vec2(spread.x,0.)).rgb)*.15;
          filtered+=(texture2D(tDiffuse,uv+vec2(0.,spread.y)).rgb+texture2D(tDiffuse,uv-vec2(0.,spread.y)).rgb)*.15;
          float grazing=1.0-clamp(normalize(cameraPosition-worldPoint).y,0.,1.);
          float grain=.93+.07*sin(floorPosition.x*208.+floorPosition.y*.7);
          gl_FragColor=vec4(filtered*vec3(1.,.927,.823),(.108+.249*grazing*grazing)*grain);
          #include <colorspace_fragment>
        }`
    }
  })
  reflection.rotation.x=-Math.PI*.5
  reflection.position.set(0,.0036,floorCenter)
  const varnish=reflection.material as THREE.ShaderMaterial
  varnish.transparent=true
  varnish.depthWrite=false
  reflection.renderOrder=1
  return reflection
}

export class BowlingLaneView extends THREE.Group {
  private guide: THREE.InstancedMesh<THREE.BoxGeometry,THREE.MeshBasicMaterial>
  private trail: THREE.Line<THREE.BufferGeometry,THREE.LineBasicMaterial>
  private setter: THREE.Mesh
  private reflection: Reflector
  private coordinate = new THREE.Object3D()

  constructor(material:THREE.Material,low:boolean) {
    super()
    this.reflection=polishedFloor(low)
    this.guide=new THREE.InstancedMesh(new THREE.BoxGeometry(1,1,1),
      new THREE.MeshBasicMaterial({color:'#256d46',transparent:true,opacity:.94}),24)
    this.guide.frustumCulled=false
    this.guide.renderOrder=2
    const path=new THREE.BufferGeometry().setAttribute('position',new THREE.BufferAttribute(new Float32Array(300),3))
    this.trail=new THREE.Line(path,new THREE.LineBasicMaterial({color:'#ffba64',depthTest:false}))
    this.trail.frustumCulled=false
    const setter=new Shapes(true)
    const sweepWidth=2*(halfWidth+bowlingLane.gutterWidth*.52)
    setter.box([0,0,0],[sweepWidth,.108,.13],'#b2bbb5')
    setter.box([0,-.013,.071],[sweepWidth-.03,.025,.019],'#63708a')
    for(let i=0;i<7;i++) setter.box([sweepWidth/8*(i-3),0,.072],[.088,.054,.013],i%2===0?'#dca95e':'#33444d')
    this.setter=setter.mesh(material)
    this.add(this.reflection,this.guide,this.trail,this.setter)
  }

  update(data:BowlingFrame) {
    this.guide.count=0
    if(data.guide) bowlingDashes(data.guide,(a,b)=>{
      const node=this.coordinate
      node.position.set((a.x+b.x)*.5,.008,(a.z+b.z)*.5)
      node.rotation.y=Math.atan2(b.x-a.x,b.z-a.z)
      node.scale.set(.029,.006,Math.hypot(b.x-a.x,b.z-a.z))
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
    this.setter.position.set(0,.785-data.setter*.71,bowlingLane.headPin+.34)
  }

  dispose() {
    this.guide.geometry.dispose()
    this.guide.material.dispose()
    this.guide.dispose()
    this.trail.geometry.dispose()
    this.trail.material.dispose()
    this.setter.geometry.dispose()
    this.reflection.geometry.dispose()
    this.reflection.dispose()
    this.removeFromParent()
  }
}
