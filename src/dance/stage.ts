import * as T from 'three'
import { CharacterHead, characterTorso } from '../render/characterModel'
import { readTraits, kitColors, skinColors, type Appearance } from '../characters/profile'
import { solveArmReach } from '../motion/arm'
import { poseAt, type Move, type Song } from './chart'

const V = T.Vector3,
  up = new V(0, 1, 0)
export function stage(canvas: HTMLCanvasElement, song: Song, moves: Move[], look: Appearance) {
  const renderer = new T.WebGLRenderer({ canvas, alpha: true, antialias: true })
  const scene = new T.Scene(),
    camera = new T.OrthographicCamera(-2, 2, 2.4, -0.36, 0.1, 12)
  camera.position.z = 5
  const p = readTraits(look)
  const matte = new T.MeshLambertMaterial({ vertexColors: true })
  const root = new T.Group(),
    torso = new T.Group(),
    head = new CharacterHead(p, matte)
  torso.add(characterTorso(p, kitColors[p.shirt], matte), head)
  root.add(torso)
  const key = new T.DirectionalLight('#fff0dd', 2.2),
    rim = new T.DirectionalLight(song.stage[1], 3)
  key.position.set(-2, 4, 4)
  rim.position.set(1, 2, -2)
  scene.add(root, key, rim, new T.HemisphereLight('#fffaff', '#e9cfff', 1.8))
  const fabric = new T.MeshLambertMaterial({ color: kitColors[p.lower] })
  const skin = new T.MeshLambertMaterial({ color: skinColors[p.skin] })
  const shoes = new T.MeshLambertMaterial({ color: '#fffafa' })
  function piece(mat: T.Material, r: number, h: number, d: number) {
    const mesh = new T.Mesh(new T.SphereGeometry(1, 16, 12), mat)
    mesh.scale.set(r, h, d)
    scene.add(mesh)
    return mesh
  }
  function segment(mat: T.Material, r: number) {
    const mesh = new T.Mesh(new T.CylinderGeometry(r * 0.87, r, 1, 10), mat)
    scene.add(mesh)
    return (a: T.Vector3, b: T.Vector3) => {
      mesh.position.lerpVectors(a, b, 0.5)
      mesh.scale.y = a.distanceTo(b)
      mesh.quaternion.setFromUnitVectors(up, b.clone().sub(a).normalize())
    }
  }
  const limbs = [1, -1].map((side, i) => {
    const hand = piece(skin, 0.088, 0.11, 0.08),
      foot = piece(shoes, 0.095, 0.07, 0.155)
    const knee = piece(fabric, 0.078, 0.078, 0.078)
    const thigh = segment(fabric, 0.09),
      calf = segment(fabric, 0.076)
    return (v: number[]) => {
      const shoulder = new V(side * 0.216, 1.29, 0).applyQuaternion(root.quaternion).add(root.position)
      const reach = new V(side * v[i * 2], v[i * 2 + 1], 0.13)
      reach.z = Math.sqrt(Math.max(0.014, 0.63 ** 2 - reach.x ** 2 - reach.y ** 2))
      const arm = solveArmReach(shoulder, reach, side)
      hand.position.copy(arm.wrist)
      hand.rotation.z = -side * v[i * 2] * 1.6
      const hip = new V(side * 0.116, 0, 0).applyAxisAngle(up, -v[6] * 0.7).add(pelvis)
      const target = new V(side * 0.22 + v[4] * 0.67, 0.074 + v[8 + i], 0.04 + v[8 + i] * 0.84)
      const axis = target.clone().sub(hip),
        length = Math.min(0.71, axis.length())
      axis.normalize()
      foot.position.copy(hip).addScaledVector(axis, length)
      foot.rotation.y = side * 0.19 - v[6] * 0.6
      const pole = new V(side * 0.3, 0, 1).applyAxisAngle(up, -v[6] * 0.55)
      pole.addScaledVector(axis, -pole.dot(axis)).normalize()
      knee.position
        .lerpVectors(hip, foot.position, 0.5)
        .addScaledVector(pole, Math.sqrt(Math.max(0, 0.355 ** 2 - length ** 2 / 4)))
      thigh(hip, knee.position)
      calf(knee.position, foot.position)
    }
  })
  const pelvis = new V()
  const resize = new ResizeObserver(() => {
    const w = canvas.clientWidth,
      h = canvas.clientHeight
    if (!w || !h) return
    renderer.setPixelRatio(Math.min(1.45, devicePixelRatio))
    renderer.setSize(w, h, false)
    const half = Math.max(1.42, (1.26 * h) / w)
    camera.left = (-half * w) / h
    camera.right = -camera.left
    camera.top = 1 + half
    camera.bottom = 1 - half
    camera.updateProjectionMatrix()
  })
  resize.observe(canvas)
  return {
    draw(t: number, won = false) {
      const beat = (t * song.bpm) / 60,
        v = poseAt(moves, t)
      const pulse = Math.sin(beat * Math.PI * 2)
      pelvis.set(v[4], 0.752 - v[5] - 0.021 * pulse, 0)
      root.rotation.set(0.62 * v[5], -v[6], -v[7], 'YXZ')
      root.position.copy(pelvis).sub(new V(0, 0.752, 0).applyQuaternion(root.quaternion))
      head.rotation.set(-v[5] * 0.52 + 0.052 * pulse, v[6] * 0.42, v[7] * 0.45)
      head.show(won ? 'celebrate' : Math.floor(beat / 8) % 2 ? 'happy' : 'ready', beat % 7 < 0.14)
      for (const limb of limbs) limb(v)
      rim.intensity = 2.8 + 1.4 * pulse
      renderer.render(scene, camera)
    },
    dispose() {
      resize.disconnect()
      head.release()
      scene.traverse((m) => {
        if (m instanceof T.Mesh) m.geometry.dispose()
      })
      for (const m of [matte, skin, fabric, shoes]) m.dispose()
      renderer.dispose()
    },
  }
}
