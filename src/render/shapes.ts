import * as THREE from 'three'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'

type Point = [number, number, number]
type Paint = string | number
const origin: Point = [0, 0, 0]
const unit: Point = [1, 1, 1]
const finishes = {
  smooth: [0,0,0,0], clay: [.52,0,0,0], turf: [0,.62,0,0],
  fabric: [0,0,.42,0], skin: [0,0,.095,0], wood: [0,0,0,.38],
  hard: [.12,0,.08,0], leaves: [0,.23,0,0],
} as const
const yAxis = new THREE.Vector3(0, 1, 0)

/** Bake colored primitives into one mesh per animated joint or static scenery group. */
export class Shapes {
  private parts: THREE.BufferGeometry[] = []
  finish: keyof typeof finishes = 'smooth'
  constructor(private textured = false) {}

  private add(geometry: THREE.BufferGeometry, color: Paint, position: Point, scale: Point, rotation?: THREE.Quaternion) {
    const unindexed = geometry.index ? geometry.toNonIndexed() : geometry
    if (unindexed !== geometry) geometry.dispose()
    const matrix = new THREE.Matrix4().compose(
      new THREE.Vector3(...position), rotation ?? new THREE.Quaternion(), new THREE.Vector3(...scale),
    )
    unindexed.applyMatrix4(matrix)
    const rgb = new THREE.Color(color)
    const colors = new Float32Array(unindexed.getAttribute('position').count * 3)
    for (let i = 0; i < colors.length; i += 3) {
      colors[i] = rgb.r
      colors[i + 1] = rgb.g
      colors[i + 2] = rgb.b
    }
    unindexed.setAttribute('color', new THREE.BufferAttribute(colors, 3))
    if (!this.textured) {
      unindexed.deleteAttribute('uv')
      this.parts.push(unindexed)
      return
    }
    const grain = new Float32Array(unindexed.getAttribute('position').count * 4)
    if (this.finish !== 'smooth') {
      const weights = finishes[this.finish]
      const uv = unindexed.getAttribute('uv'), points = unindexed.getAttribute('position')
      for (let i=0; i<points.count; i++) {
        grain.set(weights,i*4)
        if (this.finish === 'clay' || this.finish === 'turf')
          uv.setXY(i,points.getX(i)*.27,points.getZ(i)*.27)
        else uv.setXY(i,uv.getX(i)*1.5,uv.getY(i)*1.5)
      }
    }
    unindexed.setAttribute('grain',new THREE.BufferAttribute(grain,4))
    this.parts.push(unindexed)
  }

  box(position: Point, size: Point, color: Paint, rotZ = 0) {
    const rotation = rotZ ? new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), rotZ) : undefined
    this.add(new THREE.BoxGeometry(1, 1, 1), color, position, size, rotation)
  }

  geometry(geometry: THREE.BufferGeometry, color: Paint) {
    this.add(geometry,color,origin,unit)
  }

  orb(position: Point, scale: Point, color: Paint, segments = 10) {
    this.add(new THREE.SphereGeometry(1, segments, Math.max(4, Math.floor(segments / 2))), color, position, scale)
  }

  rock(position: Point, scale: Point, color: Paint, detail = 0) {
    this.add(new THREE.IcosahedronGeometry(1, detail), color, position, scale)
  }

  card(position: Point, size: [number, number], color: Paint) {
    this.add(new THREE.PlaneGeometry(1,1),color,position,[...size,1])
  }

  spectatorHead(position: Point, skin: Paint, hair: Paint, distant = false) {
    const shape = distant ? new THREE.CircleGeometry(1,7) : new THREE.IcosahedronGeometry(1,0)
    this.add(shape,skin,position,[.129,.149,.124])
    const mesh = this.parts[this.parts.length-1]
    const positions = mesh.getAttribute('position'), colors = mesh.getAttribute('color')
    const tint = new THREE.Color(hair)
    for (let i=0; i<positions.count; i+=3) {
      const row = (positions.getY(i)+positions.getY(i+1)+positions.getY(i+2))/3
      if (row < position[1]+.049) continue
      for (let j=i; j<i+3; j++) colors.setXYZ(j,tint.r,tint.g,tint.b)
    }
  }

  cylinder(position: Point, top: number, bottom: number, height: number, color: Paint, sides = 12) {
    this.add(new THREE.CylinderGeometry(top, bottom, height, sides), color, position, unit)
  }

  segment(from: Point, to: Point, radius: number, color: Paint, endRadius = radius, sides = 8) {
    const a = new THREE.Vector3(...from)
    const b = new THREE.Vector3(...to)
    const direction = b.clone().sub(a)
    if (direction.lengthSq() < 1e-8) return
    const rotation = new THREE.Quaternion().setFromUnitVectors(yAxis, direction.clone().normalize())
    const mid = a.add(b).multiplyScalar(0.5)
    this.add(new THREE.CylinderGeometry(endRadius, radius, direction.length(), sides), color, [mid.x, mid.y, mid.z], unit, rotation)
  }

  loop(position: Point, radius: number, thickness: number, color: Paint, scale: Point = unit, rotation: Point = origin) {
    this.add(new THREE.TorusGeometry(radius, thickness, 5, 28), color, position, scale,
      new THREE.Quaternion().setFromEuler(new THREE.Euler(...rotation)))
  }

  append(group: Shapes, yaw: number, x = 0, z = 0) {
    for (const part of group.parts) this.parts.push(part.rotateY(yaw).translate(x,0,z))
    group.parts = []
  }

  mesh(material: THREE.Material) {
    const geometry = this.parts.length ? mergeGeometries(this.parts) : new THREE.BufferGeometry()
    for (const part of this.parts) part.dispose()
    this.parts = []
    return new THREE.Mesh(geometry, material)
  }
}

export function seeded(seed: number) {
  let state = seed
  return () => {
    state = Math.imul(state, 1664525) + 1013904223 | 0
    return (state >>> 0) / 4294967296
  }
}
