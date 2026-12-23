import * as T from 'three'
import { Shapes } from './shapes'
import { performer } from '../dance/performer'
import { accents } from '../dance/capture'
import { kitColors, skinColors, type Traits } from '../characters/profile'
import { calfLength, thighLength } from './tennisLocomotion'

// Adapter for the baked performer skeleton. Only the two garment cuts are
// cached, never player colours, animations or mutable game objects.
const slots = { pelvis: 0, chest: 1, neck: 2, upper: 4, fore: 5, hand: 6, thigh: 7, shin: 8, shoe: 9 }
type Slot = keyof typeof slots
const templates = new Map<number, T.BufferGeometry[]>()
function template(id: number, key: Slot) {
  if (!templates.has(id)) {
    const material = new T.MeshBasicMaterial()
    const { root } = performer(id, material)
    templates.set(
      id,
      root.children.slice(0, 10).map((p) => (p as T.Mesh).geometry),
    )
    material.dispose()
  }
  return templates.get(id)![slots[key]]
}
const up = new T.Vector3(0, 1, 0)
const V = T.Vector3
export function kit(p: Traits, jersey: string, material: T.Material) {
  const width = 1 + p.build * 0.033
  const shoulderY = 1.29 + p.height * 0.019
  const accent = kitColors[p.trim],
    lower = kitColors[p.lower],
    skin = skinColors[p.skin]
  const loose = p.clothes === 4
  const paired = new Map<Slot, T.BufferGeometry>()
  function part(key: Slot) {
    const shared = paired.get(key)
    if (shared) return Object.assign(new T.Mesh(shared, material), { name: 'kit-' + key })
    const mesh = dress(key)
    if (key !== 'hand') paired.set(key, mesh.geometry)
    return mesh
  }
  function dress(key: Slot) {
    const leg = key === 'thigh' || key === 'shin',
      shoe = key === 'shoe'
    const id = (leg ? p.pants === 1 : loose) ? 3 : 0
    const g = template(id, key).clone()
    const a = g.attributes.color,
      pos = g.attributes.position
    const palette = new Map(
      [
        [id ? 0xdb8053 : 0xbb6241, skin],
        [parseInt(accents[id].slice(1), 16), shoe ? kitColors[p.footwear] : jersey],
        [id ? 0x272346 : 0xed2455, p.clothes === 0 && !leg ? jersey : accent],
        [0x18122e, shoe ? kitColors[p.sole] : lower],
        [0xfff6ea, '#fff6ea'],
      ].map(([k, c]) => [Number(k), new T.Color(String(c))] as const),
    )
    const rgb = new T.Color(),
      bare = new T.Color(skin),
      top = new T.Color(jersey)
    for (let i = 0; i < a.count; i++) {
      const src = rgb.fromBufferAttribute(a, i).getHex()
      const y = pos.getY(i)
      let dst = palette.get(src) ?? rgb
      if (key === 'chest' && src === 0xbb6241 && p.clothes !== 5) dst = top
      if (key === 'chest' && p.clothes !== 3 && src === 0x18122e) dst = top
      if (p.pants === 2 && src === 0x18122e && (key === 'shin' || (key === 'thigh' && y > 0.46))) dst = bare
      a.setXYZ(i, dst.r, dst.g, dst.b)
    }
    const mesh = new T.Mesh(g, material)
    mesh.name = 'kit-' + key
    if (leg) g.rotateX(Math.PI).scale(width, key === 'thigh' ? thighLength : calfLength, width)
    if (shoe) g.scale(1.13, 1.35, 1.18).translate(0, -0.006, 0.017)
    return mesh
  }
  const torso = new T.Group()
  const pelvis = part('pelvis'),
    chest = part('chest'),
    neck = part('neck')
  pelvis.position.y = 0.763
  pelvis.scale.set(1.19 * width, 1, 1.1 * width)
  chest.position.y = 0.763
  chest.scale.set(width * (p.body ? 1 : 1.13), (shoulderY - 0.763) / 0.505, width)
  neck.position.y = shoulderY
  neck.scale.set(1, 0.217, 1)
  torso.add(pelvis, chest, neck)
  if (p.clothes === 1) {
    const g = new T.CylinderGeometry(0.078, 0.106, 0.045, 20)
    const colors = new Float32Array(3 * g.attributes.position.count),
      tint = new T.Color(accent)
    for (let i = 0; i < colors.length; i += 3) tint.toArray(colors, i)
    g.setAttribute('color', new T.BufferAttribute(colors, 3))
    const collar = new T.Mesh(g, material)
    collar.position.y = shoulderY + 0.044
    torso.add(collar)
  }
  function arm(side: number) {
    const upper = part('upper'),
      fore = part('fore')
    const cap = new Shapes()
    cap.orb([0, 0, 0], [0.072 * width, 0.5, 0.072 * width], jersey, 12)
    const sleeve = cap.mesh(material)
    sleeve.visible = false
    const elbow = new V(),
      axis = new V(),
      pole = new V(),
      shoulder = new V(),
      last = new V()
    const orient = (m: T.Mesh, a: T.Vector3, b: T.Vector3, length: number) => {
      m.position.copy(a)
      m.quaternion.setFromUnitVectors(up, axis.subVectors(b, a).normalize())
      m.scale.set(width, length, width)
    }
    function follow(trunk: T.Group, wrist: T.Vector3) {
      shoulder
        .set(side * 0.195 * chest.scale.x, shoulderY, 0)
        .applyQuaternion(trunk.quaternion)
        .add(trunk.position)
      axis.subVectors(wrist, shoulder)
      const distance = axis.length(),
        span = T.MathUtils.clamp(distance, 0.042, 0.705)
      if (distance < 1e-6) axis.set(0, -1, 0)
      else axis.divideScalar(distance)
      // The clavicle follows a reach outside the neutral shoulder sphere.
      // Nothing here writes to the tracked wrist or the accessory.
      // Cover the shoulder seam during overhead reaches and deep lunges.
      const shift = distance - span
      sleeve.visible = shift > 0.026
      if (sleeve.visible) {
        sleeve.position.copy(shoulder).addScaledVector(axis, shift * 0.5)
        sleeve.quaternion.setFromUnitVectors(up, axis)
        sleeve.scale.y = shift + 0.115
      }
      shoulder.addScaledVector(axis, shift)
      pole.set(side * 0.92, -0.72, -0.55).applyQuaternion(trunk.quaternion)
      pole.addScaledVector(axis, -pole.dot(axis))
      if (pole.lengthSq() < 0.05) pole.copy(last).addScaledVector(axis, -last.dot(axis))
      if (pole.lengthSq() < 1e-6) pole.crossVectors(axis, Math.abs(axis.y) < 0.9 ? up : new V(1, 0, 0))
      last.copy(pole.normalize())
      const along = (0.365 ** 2 - 0.345 ** 2 + span * span) / (2 * span)
      elbow
        .copy(shoulder)
        .addScaledVector(axis, along)
        .addScaledVector(pole, Math.sqrt(0.365 ** 2 - along ** 2))
      orient(upper, shoulder, elbow, 0.365)
      orient(fore, elbow, wrist, 0.345)
    }
    return { upper, fore, sleeve, follow }
  }
  return { torso, part, arm }
}
