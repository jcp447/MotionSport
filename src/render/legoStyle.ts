import * as THREE from 'three'
import { Shapes } from './shapes'

export function minifigureHeadGeometry(height: number, width: number, depth: number) {
  const bevel = Math.min(.032, height * .11)
  const radius = width * .98
  const profile = [
    new THREE.Vector2(0, -height),
    new THREE.Vector2(radius * .72, -height),
    new THREE.Vector2(radius * .88, -height + bevel * .18),
    new THREE.Vector2(radius * .97, -height + bevel * .48),
    new THREE.Vector2(radius, -height + bevel),
    new THREE.Vector2(radius, height - bevel),
    new THREE.Vector2(radius * .97, height - bevel * .48),
    new THREE.Vector2(radius * .88, height - bevel * .18),
    new THREE.Vector2(radius * .72, height),
    new THREE.Vector2(0, height),
  ]
  return new THREE.LatheGeometry(profile, 24).scale(1, 1, depth / width)
}

export function minifigureTorsoGeometry(bottom: number, top: number, length: number, depth: number) {
  const bevel = .028
  const shape = new THREE.Shape()
  shape.moveTo(-bottom + bevel, 0)
  shape.lineTo(bottom - bevel, 0)
  shape.quadraticCurveTo(bottom, 0, bottom, bevel)
  shape.lineTo(top, length - bevel)
  shape.quadraticCurveTo(top, length, top - bevel, length)
  shape.lineTo(-top + bevel, length)
  shape.quadraticCurveTo(-top, length, -top, length - bevel)
  shape.lineTo(-bottom, bevel)
  shape.quadraticCurveTo(-bottom, 0, -bottom + bevel, 0)
  const extrusion = Math.max(.12, top * depth * 2 - .052)
  return new THREE.ExtrudeGeometry(shape, {
    depth: extrusion,
    bevelEnabled: true,
    bevelSegments: 2,
    steps: 1,
    bevelSize: .018,
    bevelThickness: .026,
    curveSegments: 3,
  }).translate(0, 0, -(extrusion + .052) / 2)
}

export function minifigureHand(
  shapes: Shapes,
  color: string,
  position: [number, number, number] = [0, 0, 0],
  scale: [number, number, number] = [1, 1, 1],
) {
  shapes.cylinder(
    [position[0], position[1] - .002 * scale[1], position[2]],
    .044 * scale[0], .044 * scale[0], .105 * scale[1], color, 12,
  )
  shapes.geometry(
    new THREE.TorusGeometry(.051, .018, 6, 14, Math.PI * 1.66)
      .rotateZ(Math.PI * .48)
      .scale(...scale)
      .translate(position[0], position[1], position[2] + .044 * scale[2]),
    color,
  )
}
