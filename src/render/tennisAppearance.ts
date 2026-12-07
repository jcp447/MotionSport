import * as THREE from 'three'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import type { Vec3 } from '../motion/types'

export const tennisColors = { lime:'#e9fb67', coral:'#e85843', seam:'#fff4d8' } as const
export const tennisBallRadius = .145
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

export const tennisTerraces = [-1,1].flatMap(side => [-5,5].map(z => ({ side, x:side*12.35, z })))
export const tennisPaint = '#b5694e'
export const tennisFrame = '#5e887b'
export const netEnd = 6.395
export const netCenter = .914
export const netTop = (x: number) => netCenter + .156 * Math.abs(x) / netEnd

// Keep the call visible at the nearest edge for a bounce beyond the camera.
export function tennisCallPosition(ndcX: number, ndcY: number) {
  return {
    x: THREE.MathUtils.clamp((ndcX+1)*50, 2, 98),
    y: THREE.MathUtils.clamp((1-ndcY)*50, 12, 98),
  }
}

export function tennisBall(material: THREE.Material) {
  // Hard color boundaries follow the rotating mesh. A narrow, skewed seam
  // distinguishes turns even when the colour split is viewed almost edge-on.
  const band = .15
  const parts = [[0, Math.PI-band, tennisColors.lime], [Math.PI-band, band, tennisColors.seam],
    [Math.PI, Math.PI-band, tennisColors.coral], [2*Math.PI-band, band, tennisColors.seam]] as const
  const geometry = parts.map<THREE.BufferGeometry>(([start,length,color]) => {
    const piece = new THREE.SphereGeometry(tennisBallRadius,length > 1 ? 12 : 1,12,start,length)
    const rgb = new THREE.Color(color)
    const colors = new Float32Array(piece.getAttribute('position').count*3)
    for (let i=0; i<colors.length; i+=3) rgb.toArray(colors,i)
    piece.setAttribute('color',new THREE.BufferAttribute(colors,3))
    return piece
  })
  const seam = new THREE.TorusGeometry(tennisBallRadius-.0005,.0029,5,28)
  seam.rotateX(.95).rotateY(.47)
  const cream = new THREE.Color(tennisColors.seam)
  const strip = new Float32Array(seam.getAttribute('position').count*3)
  for (let i=0; i<strip.length; i+=3) cream.toArray(strip,i)
  seam.setAttribute('color',new THREE.BufferAttribute(strip,3))
  geometry.push(seam)
  const ball = mergeGeometries(geometry)
  const grain = new Float32Array(ball.getAttribute('position').count*4)
  for (let i=2; i<grain.length; i+=4) grain[i] = .25
  ball.setAttribute('grain',new THREE.BufferAttribute(grain,4))
  const mesh = new THREE.Mesh(ball,material)
  for (const piece of geometry) piece.dispose()
  return mesh
}

export function projectTennisShadow(p: Vec3, sun: SunDirection = tennisSun) {
  const scale = Math.max(0,p.y)/sun[1]
  return {x:p.x - sun[0]*scale, z:p.z - sun[2]*scale}
}

export function tennisNetShadow(segment: (a: Vec3,b: Vec3) => void, sun: SunDirection = tennisSun) {
  function project(x: number, y: number) {
    return { ...projectTennisShadow({x,y,z:0},sun), y:.010 }
  }
  for (let x = -netEnd+.16; x < netEnd; x += .26)
    segment(project(x,.07),project(x,netTop(x)))
  for (const x of [-netEnd,netEnd]) {
    segment(project(x,0),project(x,netTop(x)))
    for (const fraction of [.2,.4,.6,.8,1])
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
