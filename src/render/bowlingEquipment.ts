import * as THREE from 'three'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import { bowlingLane, bowlingPinBands, bowlingPinProfile } from '../core/bowling'

const radius=bowlingLane.ballRadius
const circumference=64
const boreSegments=24
const capRadius=radius*.76

// Offsets on the drilling face and finished opening radii, in metres.
export const bowlingFingerHoles=[
  {x:-.033,z:.028,r:.0135,depth:.039},
  {x:.011,z:.036,r:.0135,depth:.038},
  {x:.019,z:-.050,r:.017,depth:.049},
] as const

function circle(x:number,z:number,r:number,count:number,reverse=false) {
  return Array.from({length:count},(_,i)=>{
    const a=2*Math.PI*i/count*(reverse?-1:1)
    return new THREE.Vector2(x-r*Math.cos(a),z+r*Math.sin(a))
  })
}
function surface({x,y:z}:THREE.Vector2) {
  return new THREE.Vector3(x,Math.sqrt(Math.max(0,radius*radius-x*x-z*z)),z)
}
function buffer(position:number[],normal?:number[]) {
  const mesh=new THREE.BufferGeometry().setAttribute('position',new THREE.Float32BufferAttribute(position,3))
  if(normal) mesh.setAttribute('normal',new THREE.Float32BufferAttribute(normal,3))
  else mesh.computeVertexNormals()
  return mesh
}

/** The upper cap is tessellated around three drilled openings. The remaining
 * shell follows the same sphere, with a matching ring at the cap boundary. */
export function bowlingBallGeometry() {
  const edge=circle(0,0,capRadius,circumference/2)
  const rings=bowlingFingerHoles.map(({x,z,r})=>circle(x,z,r,boreSegments,true))
  const faces=THREE.ShapeUtils.triangulateShape(edge,rings)
  const points=[...edge,...rings.flat()]
  const positions:number[]=[],normals:number[]=[]
  const exterior=(a:THREE.Vector2,b:THREE.Vector2,c:THREE.Vector2)=>{
    const cross=(b.x-a.x)*(c.y-a.y)-(b.y-a.y)*(c.x-a.x)
    for(const vector of cross<0?[a,b,c]:[a,c,b]) {
      const p=surface(vector)
      positions.push(p.x,p.y,p.z)
      normals.push(p.x/radius,p.y/radius,p.z/radius)
    }
  }
  function midpoint(a:THREE.Vector2,b:THREE.Vector2) {
    const m=a.clone().lerp(b,.5)
    const outer=([a,b].every(v=>Math.abs(v.length()-capRadius)<1e-8))
    return outer && a.distanceTo(b)<capRadius*.21 ? m.setLength(capRadius) : m
  }
  function tessellate(a:THREE.Vector2,b:THREE.Vector2,c:THREE.Vector2,level:number) {
    if(level===0) { exterior(a,b,c); return }
    const ab=midpoint(a,b),bc=midpoint(b,c),ca=midpoint(c,a)
    tessellate(a,ab,ca,level-1); tessellate(ab,b,bc,level-1)
    tessellate(ca,bc,c,level-1); tessellate(ab,bc,ca,level-1)
  }
  for(const [i,j,k] of faces) tessellate(points[i],points[j],points[k],2)
  const cap=buffer(positions,normals)
  const theta=Math.asin(capRadius/radius)
  const outside=new THREE.SphereGeometry(radius,2*circumference,38,0,Math.PI*2,theta,Math.PI-theta)
  const vertices=outside.getAttribute('position')
  // Pin the south pole to one point even when sin(π) leaves sub-pixel gaps.
  for(let i=vertices.count-2*circumference-1;i<vertices.count;i++) vertices.setXYZ(i,0,-radius,0)
  const shell=outside.toNonIndexed()
  outside.dispose()
  shell.deleteAttribute('uv')

  const holes:number[]=[]
  function triangle(a:THREE.Vector3,b:THREE.Vector3,c:THREE.Vector3) {
    holes.push(a.x,a.y,a.z,b.x,b.y,b.z,c.x,c.y,c.z)
  }
  for(const [i,{x,z,depth}] of bowlingFingerHoles.entries()) {
    const center=surface(new THREE.Vector2(x,z)), axis=center.clone().normalize()
    const ring=rings[i]
    // Subdivide the bore rim with the same samples as the cap.
    const lip=ring.flatMap((p,j)=>[0,.25,.5,.75].map(t=>p.clone().lerp(ring[(j+1)%ring.length],t))).map(surface)
    const inset=lip.map(p=>p.clone().lerp(center,.10).addScaledVector(axis,-.004))
    const bottom=inset.map(p=>p.clone().addScaledVector(axis,-depth))
    const bottomCenter=center.clone().addScaledVector(axis,-depth-.004)
    for(let n=0;n<lip.length;n++) {
      const next=(n+1)%lip.length
      triangle(lip[n],inset[n],lip[next]); triangle(lip[next],inset[n],inset[next])
      triangle(inset[n],bottom[n],inset[next]); triangle(inset[next],bottom[n],bottom[next])
      triangle(bottom[n],bottomCenter,bottom[next])
    }
  }
  const bores=buffer(holes)
  const geometry=mergeGeometries([shell,cap,bores],true)!
  const [outsideGroup,capGroup,boresGroup]=geometry.groups
  geometry.clearGroups()
  geometry.addGroup(0,outsideGroup.count+capGroup.count,0)
  geometry.addGroup(boresGroup.start,boresGroup.count,1)
  shell.dispose();cap.dispose();bores.dispose()
  return geometry
}

function pinRadius(height:number) {
  const i=bowlingPinProfile.findIndex(([y])=>y>=height)
  if(i<1) return i===0 ? bowlingPinProfile[0][1] : 0
  const [a,r1]=bowlingPinProfile[i-1], [b,r2]=bowlingPinProfile[i]
  return THREE.MathUtils.lerp(r1,r2,(height-a)/(b-a))
}
export function bowlingPinGeometry(segments=28) {
  const rings=[...new Set([
    ...bowlingPinProfile.map(([y])=>y),
    ...bowlingPinBands.flatMap(([a,b])=>[a-.0005,a,b,b+.0005]),
  ])].sort((a,b)=>a-b)
  const geometry=new THREE.LatheGeometry([new THREE.Vector2(0,0),...rings.map(y=>new THREE.Vector2(pinRadius(y),y))],segments)
  const positions=geometry.getAttribute('position')
  const white=new THREE.Color('#faf9f2'), red=new THREE.Color('#c0192f')
  const colors=new Float32Array(positions.count*3)
  for(let i=0;i<positions.count;i++) {
    const y=positions.getY(i)
    const stripe=bowlingPinBands.some(([a,b])=>y>=a-.00001&&y<=b+.00001)
    const color=stripe?red:white
    color.toArray(colors,i*3)
  }
  geometry.setAttribute('color',new THREE.BufferAttribute(colors,3))
  return geometry
}

/** Broad overhead fluorescent strips and warm aisle fill in one small map. */
function bowlingLightReflection() {
  const width=192,height=96
  const pixels=new Uint8Array(width*height*4)
  for(let y=0;y<height;y++) for(let x=0;x<width;x++) {
    const v=y/height, t=x/width
    const stripe=v>.12&&v<.43&&Math.abs(v*17%1-.5)<.088&&Math.abs(t*3%1-.5)<.42
    const diffuse=Math.max(0,1-Math.abs(v-.36)*2.1)
    const i=4*(y*width+x)
    pixels[i]=stripe?255:24+diffuse*39
    pixels[i+1]=stripe?245:34+diffuse*39
    pixels[i+2]=stripe?216:43+diffuse*38
    pixels[i+3]=255
  }
  const texture=new THREE.DataTexture(pixels,width,height)
  texture.colorSpace=THREE.SRGBColorSpace
  texture.mapping=THREE.EquirectangularReflectionMapping
  texture.flipY=false
  texture.needsUpdate=true
  return texture
}

export class BowlingEquipment {
  private ball=bowlingBallGeometry()
  private pin=bowlingPinGeometry()
  private reflection=bowlingLightReflection()
  private pins=new THREE.MeshPhysicalMaterial({
    vertexColors:true,roughness:.27,clearcoat:.65,clearcoatRoughness:.20,envMap:this.reflection,envMapIntensity:.45,
  })
  private bores=new THREE.MeshStandardMaterial({color:'#16202a',roughness:.57,side:THREE.DoubleSide})
  private finishes=new Map<string,THREE.MeshPhysicalMaterial>()

  ballMesh(color='#326c86') {
    let finish=this.finishes.get(color)
    if(!finish) {
      finish=new THREE.MeshPhysicalMaterial({
        color,roughness:.195,clearcoat:.91,clearcoatRoughness:.15,envMap:this.reflection,envMapIntensity:.71,
      })
      this.finishes.set(color,finish)
    }
    const mesh=new THREE.Mesh(this.ball,[finish,this.bores])
    mesh.name='bowling-ball'
    return mesh
  }
  pinMesh() {
    const mesh=new THREE.Mesh(this.pin,this.pins)
    mesh.name='bowling-pin'
    return mesh
  }
  dispose() {
    this.ball.dispose();this.pin.dispose();this.pins.dispose();this.bores.dispose();this.reflection.dispose()
    for(const material of this.finishes.values()) material.dispose()
  }
}
