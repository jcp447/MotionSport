import * as T from 'three'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import { accents, type Frame } from './capture'

const V = T.Vector3,
  up = new V(0, 1, 0),
  ink = '#18122e',
  white = '#fff6ea'
function orient(obj: T.Object3D, y: T.Vector3, x: T.Vector3) {
  const z = x.clone().cross(y).normalize()
  obj.quaternion.setFromRotationMatrix(new T.Matrix4().makeBasis(y.clone().cross(z), y, z))
}
// Bake accessories, seams and clothing into one vertex-coloured draw per bone.
export function performer(id: number, material: T.Material) {
  const root = new T.Group()
  const skin = ['#bb6241', '#80402b', '#ffb18e', '#db8053'][id],
    hair = ['#291434', '#161435', '#6b1f75', '#ffdfab'][id],
    color = accents[id],
    trim = ['#ed2455', '#1f3bbf', '#5934cd', '#272346'][id],
    loose = id === 1 || id === 3
  const pieces: T.BufferGeometry[] = []
  function paint(g: T.BufferGeometry, c: string) {
    const n = g.attributes.position.count,
      rgb = new T.Color(c),
      a = new Float32Array(n * 3)
    for (let i = 0; i < n; i++) rgb.toArray(a, 3 * i)
    g.setAttribute('color', new T.BufferAttribute(a, 3))
    pieces.push(g)
  }
  function oval(c: string, x: number, y: number, z: number, w: number, h: number, d: number, tilt = 0) {
    paint(new T.SphereGeometry(1, 14, 10).scale(w, h, d).rotateZ(tilt).translate(x, y, z), c)
  }
  function form(c: string, depth: number, ...profile: number[]) {
    const points = []
    for (let j = 0; j < profile.length; j += 2) points.push(new T.Vector2(profile[j + 1], profile[j]))
    paint(new T.LatheGeometry(points, 20).scale(1, 1, depth), c)
  }
  function bake() {
    const m = new T.Mesh(mergeGeometries(pieces), material)
    pieces.forEach((p) => p.dispose())
    pieces.length = 0
    root.add(m)
    return m
  }
  function segment() {
    const m = bake()
    return (a: T.Vector3, b: T.Vector3) => {
      m.position.copy(a)
      const d = b.clone().sub(a)
      m.scale.y = d.length()
      m.quaternion.setFromUnitVectors(up, d.normalize())
    }
  }
  // Pelvis, waistband, fitted bodice or track jacket.
  oval(ink, 0, 0.005, -0.01, 0.167, 0.126, 0.118)
  form(trim, 0.73, 0.041, 0.161, 0.085, 0.157, 0.115, 0.15, 0.119, 0)
  form(color, 0.75, 0.084, 0.158, 0.099, 0.156)
  oval(white, 0, 0.083, 0.118, 0.036, 0.023, 0.009)
  const pelvis = bake()
  form(skin, 0.76, 0.045, 0.147, 0.165, 0.131, 0.28, 0.126, 0.46, 0.159, 0.51, 0.088, 0.53, 0)
  form(
    id === 1 ? white : color,
    0.72,
    loose ? 0.012 : 0.187,
    loose ? 0.174 : 0.132,
    0.24,
    loose ? 0.178 : 0.137,
    0.36,
    loose ? 0.207 : 0.163,
    0.455,
    loose ? 0.209 : 0.181,
    0.506,
    0.19,
    0.542,
    0.15,
    0.56,
    0.065,
    0.565,
    0,
  )
  form(trim, 0.75, loose ? 0.015 : 0.19, loose ? 0.178 : 0.134, loose ? 0.058 : 0.213, loose ? 0.18 : 0.137)
  for (const s of [-1, 1]) {
    oval(trim, 0.124 * s, 0.426, 0.072, 0.036, 0.142, 0.028, -s * 0.32)
    oval(white, s * 0.098, 0.467, 0.093, 0.008, 0.083, 0.01, -s * 0.34)
  }
  oval(ink, 0, 0.403, 0.122, 0.059, 0.059, 0.012)
  oval(white, 0, 0.403, 0.134, 0.033, 0.011, 0.006, 0.78)
  if (id === 2) form(trim, 0.75, 0.004, 0.232, 0.088, 0.166, 0.122, 0.151)
  const chest = bake()
  form(skin, 1, 0, 0.062, 0.5, 0.049, 1, 0.05)
  form(color, 1, 0.33, 0.054, 0.43, 0.053)
  const neck = segment()
  // Sculpted face, tinted performance glasses and four distinct silhouettes.
  form(
    skin,
    1.04,
    -0.114,
    0,
    -0.106,
    0.037,
    -0.073,
    0.07,
    -0.026,
    0.092,
    0.032,
    0.094,
    0.084,
    0.078,
    0.115,
    0.036,
    0.12,
    0,
  )
  oval(hair, 0, 0.046, -0.024, 0.103, 0.096, 0.101)
  oval(skin, 0, -0.035, 0.092, 0.014, 0.024, 0.022)
  oval('#9e3341', 0, -0.066, 0.077, 0.031, 0.011, 0.012)
  oval(white, 0, -0.063, 0.084, 0.024, 0.005, 0.006)
  for (const s of [-1, 1]) {
    oval(skin, s * 0.091, -0.019, 0, 0.017, 0.031, 0.021)
    oval(color, s * 0.103, -0.057, 0.006, 0.01, 0.023, 0.01)
    oval(ink, s * 0.044, 0.006, 0.084, 0.057, 0.032, 0.023, s * 0.15)
    oval(color, s * 0.044, 0.015, 0.104, 0.047, 0.005, 0.004, s * 0.16)
    oval(white, s * 0.039, 0.011, 0.107, 0.005, 0.014, 0.003, -0.45)
  }
  oval(ink, 0, 0.008, 0.1, 0.023, 0.009, 0.006)
  if (id === 0 || id === 2) {
    for (const s of [-1, 1]) {
      oval(hair, 0.052 * s, 0.081, 0.064, 0.061, 0.04, 0.05, -s * 0.35)
      if (id === 2) oval(hair, 0.099 * s, 0.118, -0.04, 0.065, 0.067, 0.067)
    }
    if (!id) {
      oval(color, 0, 0.137, -0.08, 0.054, 0.032, 0.054)
      oval(hair, 0, 0.136, -0.146, 0.074, 0.073, 0.102)
      oval(hair, 0, 0.028, -0.203, 0.053, 0.141, 0.058)
    }
  } else if (id === 1) {
    for (let i = 0; i < 19; i++)
      oval(
        hair,
        0.082 * Math.cos(i * 2.4),
        0.095 + 0.025 * Math.cos(i),
        0.079 * Math.sin(i * 2.4),
        0.051,
        0.053,
        0.047,
      )
    form(color, 1.14, 0.043, 0.107, 0.066, 0.108)
  } else {
    for (let i = -3; i <= 3; i++)
      oval(hair, i * 0.026, 0.109, 0.04, 0.035, 0.067 - 0.007 * Math.abs(i), 0.067, -0.48)
    for (const s of [-1, 1]) oval(trim, s * 0.102, 0, 0, 0.022, 0.052, 0.054)
  }
  const head = bake()
  const limbs = [0, 1].map(() => {
    // Sleeves and wristbands. Segment profiles run from proximal to distal.
    form(skin, 1, -0.12, 0, 0, 0.062, 0.48, 0.054, 0.93, 0.041, 1.06, 0.035, 1.12, 0)
    oval(color, 0, 0, 0, 0.078, 0.213, 0.078)
    form(
      loose ? trim : color,
      1,
      0,
      0.078,
      0.22,
      0.077,
      0.33,
      0.072,
      loose ? 0.88 : 0.38,
      loose ? 0.066 : 0.068,
      loose ? 0.9 : 0.39,
      0,
    )
    form(white, 1, 0.21, 0.079, 0.26, 0.078)
    const arm = segment()
    form(
      loose ? trim : skin,
      1,
      -0.14,
      0,
      -0.06,
      0.039,
      0.12,
      loose ? 0.068 : 0.049,
      0.29,
      loose ? 0.061 : 0.051,
      0.88,
      loose ? 0.047 : 0.031,
      1,
      0.029,
      1.05,
      0,
    )
    form(ink, 1, 0.73, 0.049, 0.95, 0.042, 0.955, 0)
    form(color, 1, 0.82, 0.05, 0.875, 0.049)
    const fore = segment()
    oval(skin, 0, 0.33, 0, 0.04, 0.414, 0.027)
    for (let i = -1.5; i < 2; i++) oval(skin, i * 0.018, 0.731, 0, 0.0095, 0.32 - 0.045 * Math.abs(i), 0.012)
    oval(skin, 0.04, 0.43, 0.005, 0.013, 0.21, 0.014, -0.04)
    const hand = segment()
    form(
      ink,
      1.05,
      -0.16,
      0,
      -0.065,
      0.079,
      0.17,
      loose ? 0.101 : 0.088,
      0.46,
      loose ? 0.098 : 0.079,
      0.98,
      loose ? 0.085 : 0.056,
      1.1,
      0,
    )
    form(trim, 1.06, 0.29, loose ? 0.012 : 0.087, 0.435, loose ? 0.1 : 0.082)
    form(color, 1.07, 0.42, loose ? 0.102 : 0.084, 0.456, loose ? 0.101 : 0.082)
    const thigh = segment()
    form(
      ink,
      1.05,
      -0.15,
      0,
      -0.054,
      loose ? 0.084 : 0.052,
      0.23,
      loose ? 0.088 : 0.063,
      0.4,
      loose ? 0.083 : 0.057,
      0.88,
      0.042,
      1,
      0.039,
      1.1,
      0,
    )
    form(id === 2 ? color : white, 1, 0.66, loose ? 0.068 : 0.055, 0.97, 0.05, 1, 0)
    form(trim, 1, 0.71, loose ? 0.067 : 0.056, 0.76, loose ? 0.065 : 0.055)
    const shin = segment()
    oval(color, 0, 0.005, 0.049, 0.064, 0.064, 0.129)
    oval(ink, 0, -0.033, 0.061, 0.067, 0.035, 0.14)
    oval(white, 0, -0.052, 0.06, 0.069, 0.028, 0.143)
    for (let i = 0; i < 3; i++) oval(white, 0, 0.054 - 0.009 * i, 0.062 + i * 0.024, 0.043, 0.008, 0.009)
    const shoe = bake()
    return (s: Frame['sides'][number]) => {
      arm(s.a, s.elbow)
      fore(s.elbow, s.wrist)
      hand(s.wrist, s.hand)
      thigh(s.joint, s.knee)
      shin(s.knee, s.ankle)
      shoe.position.copy(s.ankle)
      const d = s.toe.clone().sub(s.ankle)
      shoe.rotation.set(-Math.atan2(d.y, Math.hypot(d.x, d.z)) - 0.24, Math.atan2(d.x, d.z), 0, 'YXZ')
    }
  })
  return {
    root,
    update(f: Frame) {
      pelvis.position.copy(f.hip)
      orient(pelvis, up, f.belt)
      chest.position.copy(f.hip)
      orient(chest, f.up, f.across)
      neck(f.shoulder, f.head)
      head.position.copy(f.head)
      orient(head, f.crown, f.crown.clone().cross(f.face))
      limbs.forEach((draw, i) => draw(f.sides[i]))
    },
  }
}
