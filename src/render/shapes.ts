import * as THREE from 'three'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'

type Point = [number, number, number]
type Paint = string | number
const origin: Point = [0, 0, 0]
const unit: Point = [1, 1, 1]
const yAxis = new THREE.Vector3(0, 1, 0)

/** Bake colored primitives into one mesh per animated joint or static scenery group. */
export class Shapes {
  private parts: THREE.BufferGeometry[] = []

  private add(geometry: THREE.BufferGeometry, color: Paint, position: Point, scale: Point, rotation?: THREE.Quaternion) {
    const unindexed = geometry.index ? geometry.toNonIndexed() : geometry
    if (unindexed !== geometry) geometry.dispose()
    unindexed.deleteAttribute('uv')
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
    this.parts.push(unindexed)
  }

  box(position: Point, size: Point, color: Paint, rotZ = 0) {
    const rotation = rotZ ? new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), rotZ) : undefined
    this.add(new THREE.BoxGeometry(1, 1, 1), color, position, size, rotation)
  }

  orb(position: Point, scale: Point, color: Paint, segments = 10) {
    this.add(new THREE.SphereGeometry(1, segments, Math.max(4, Math.floor(segments / 2))), color, position, scale)
  }

  rock(position: Point, scale: Point, color: Paint, detail = 0) {
    this.add(new THREE.IcosahedronGeometry(1, detail), color, position, scale)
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

  append(group: Shapes, yaw: number) {
    for (const part of group.parts) this.parts.push(part.rotateY(yaw))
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
