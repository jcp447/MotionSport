import * as THREE from 'three'
import type { Vec3 } from '../motion/types'
import type { TennisNetRipple } from '../core/tennisEvents'
import { netEnd, netTop } from '../games/tennisCourt'
export { netEnd, netTop } from '../games/tennisCourt'

export const tennisColors = { lime:'#e9fb67', red:'#bd141a', seam:'#ffffff' } as const
export const tennisBallRadius = .145
export const tennisHandleTail = .045
export const tennisSeatPitch = .89
export type SunDirection = readonly [number, number, number]
export const tennisSun = [-6, 11, 5] as const
const daylight: readonly SunDirection[] = [
  tennisSun, [-3.1,12,6.6], [3.7,11,6.2], [6.8,12,3.8], [-1.4,11.8,7.3],
]
let daylightIndex: number | undefined

export function nextTennisSun(): SunDirection {
  const [sample] = crypto.getRandomValues(new Uint32Array(1))
  daylightIndex = daylightIndex === undefined ? sample % daylight.length
    : (daylightIndex+1+sample%(daylight.length-1)) % daylight.length
  return daylight[daylightIndex]
}

export const tennisPaint = '#b5694e'
export const tennisFrame = '#5e887b'
export function tennisNetOffset(x: number,y: number,ripple: TennisNetRipple, span=netEnd, base=0) {
  const dx = x-ripple.x
  if (Math.abs(dx)>3.6) return 0
  const support = Math.min(1,Math.max(0,(span-Math.abs(x))*1.6),Math.max(0,(y-base)*3))
  const dy = y-ripple.y
  const local = dx*dx*.68+dy*dy*1.45
  return ripple.direction * ripple.strength * .31 * support *
    Math.cos(37*ripple.age-local*1.5)*Math.exp(-ripple.age*9-local)
}
// Keep the call visible at the nearest edge for a bounce beyond the camera.
export function tennisCallPosition(ndcX: number, ndcY: number) {
  return {
    x: THREE.MathUtils.clamp((ndcX+1)*50, 2, 98),
    y: THREE.MathUtils.clamp((1-ndcY)*50, 12, 98),
  }
}

const seamLatitude = (meridian: number) => .70*Math.cos(2*meridian + .4)
const halfSeam = .028

export function tennisBallPanel(x: number, y: number, z: number) {
  const offset = Math.asin(THREE.MathUtils.clamp(z,-1,1)) - seamLatitude(Math.atan2(y,x))
  return Math.abs(offset) <= halfSeam ? 'seam' : offset > 0 ? 'lime' : 'red'
}

export function tennisBall(material: THREE.Material) {
  // Both panels follow the same lobed spherical seam, with a narrow strip
  // between them. The painted seam has the same radius as the rest of the felt.
  const positions: number[] = [], normals: number[] = [], colors: number[] = []
  const uv: number[] = [], grain: number[] = [], indices: number[] = []
  const columns = 48
  for (const [panel, rows] of [['red',6],['seam',1],['lime',6]] as const) {
    const start = positions.length/3, rgb = new THREE.Color(tennisColors[panel])
    for (let row=0; row<=rows; row++) for (let col=0; col<=columns; col++) {
      const lon = col/columns*Math.PI*2, seam = seamLatitude(lon)
      const lo = panel === 'red' ? -Math.PI/2 : seam+(panel === 'lime' ? halfSeam : -halfSeam)
      const hi = panel === 'lime' ? Math.PI/2 : seam+(panel === 'seam' ? halfSeam : -halfSeam)
      const lat = THREE.MathUtils.lerp(lo,hi,row/rows)
      const x = Math.cos(lat)*Math.cos(lon), y = Math.cos(lat)*Math.sin(lon), z = Math.sin(lat)
      positions.push(x*tennisBallRadius,y*tennisBallRadius,z*tennisBallRadius)
      normals.push(x,y,z)
      colors.push(rgb.r,rgb.g,rgb.b)
      uv.push(col/columns,(lat+Math.PI/2)/Math.PI)
      grain.push(0,0,.25,0)
      if (row && col) {
        const d = start+row*(columns+1)+col, a = d-columns-2
        indices.push(a,a+1,d,a,d,d-1)
      }
    }
  }
  const ball = new THREE.BufferGeometry().setIndex(indices)
  ball.setAttribute('position',new THREE.Float32BufferAttribute(positions,3))
  ball.setAttribute('normal',new THREE.Float32BufferAttribute(normals,3))
  ball.setAttribute('color',new THREE.Float32BufferAttribute(colors,3))
  ball.setAttribute('uv',new THREE.Float32BufferAttribute(uv,2))
  ball.setAttribute('grain',new THREE.Float32BufferAttribute(grain,4))
  return new THREE.Mesh(ball,material)
}

export function projectTennisShadow(p: Vec3, sun: SunDirection = tennisSun) {
  const scale = Math.max(0,p.y)/sun[1]
  return {x:p.x - sun[0]*scale, z:p.z - sun[2]*scale}
}

export function tennisNetShadow(segment: (a: Vec3,b: Vec3) => void, sun: SunDirection = tennisSun) {
  function project(x: number, y: number) {
    return { ...projectTennisShadow({x,y,z:0},sun), y:.010 }
  }
  for (let x = -netEnd+.085; x < netEnd; x += .17)
    segment(project(x,.07),project(x,netTop(x)))
  for (const x of [-netEnd,netEnd]) {
    segment(project(x,0),project(x,netTop(x)))
    for (const fraction of [.125,.25,.375,.5,.625,.75,.875,1])
      segment(project(0,netTop(0)*fraction),project(x,netTop(x)*fraction))
  }
}

/** Ground-only shadows share one instanced draw, including in low graphics mode. */
export class TennisShadows extends THREE.InstancedMesh<THREE.PlaneGeometry, THREE.ShaderMaterial> {
  private transform = new THREE.Object3D()
  private opacity = new THREE.InstancedBufferAttribute(new Float32Array(64),1)
  constructor(private sun: SunDirection = tennisSun) {
    super(new THREE.PlaneGeometry(2,2), new THREE.ShaderMaterial({
      transparent:true, depthWrite:false,
      uniforms:{ tint:{value:new THREE.Color('#362e27')} },
      vertexShader:`
        attribute float strength;
        varying vec2 disc;
        varying float darkness;
        void main() {
          disc = 2.0 * uv - 1.0;
          darkness = strength;
          gl_Position = projectionMatrix * modelViewMatrix * instanceMatrix * vec4(position,1.0);
        }`,
      fragmentShader:`
        uniform vec3 tint;
        varying vec2 disc;
        varying float darkness;
        void main() {
          gl_FragColor = vec4(tint, darkness * (1.0 - smoothstep(0.35,1.0,length(disc))));
          #include <colorspace_fragment>
        }`
    }),64)
    this.geometry.setAttribute('strength',this.opacity)
    this.transform.rotation.x = -Math.PI/2
    this.instanceMatrix.setUsage(THREE.DynamicDrawUsage)
    this.opacity.setUsage(THREE.DynamicDrawUsage)
    this.frustumCulled = false
    this.count = 0
  }

  addShadow(p: Vec3, width: number, length: number, opacity: number, angle = 0) {
    const at = projectTennisShadow(p,this.sun), t = this.transform
    t.position.set(at.x,.012,at.z)
    t.rotation.z = angle
    t.scale.set(width,length,1)
    t.updateMatrix()
    this.opacity.setX(this.count,opacity)
    this.setMatrixAt(this.count++,t.matrix)
  }

  refresh() {
    this.instanceMatrix.needsUpdate = true
    this.opacity.needsUpdate = true
  }
}
