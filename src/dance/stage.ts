import * as T from 'three'
import { performer } from './performer'
import { hook, accents } from './capture'
import type { Move, Song } from './chart'

export function stage(canvas: HTMLCanvasElement, song: Song, tracks: Move[][]) {
  const renderer = new T.WebGLRenderer({ canvas, alpha: true, antialias: true })
  const scene = new T.Scene(),
    camera = new T.OrthographicCamera(-3, 3, 2.52, -0.55, 0.1, 18)
  camera.position.z = 7
  const key = new T.DirectionalLight('#fff0dd', 2.45),
    rim = new T.DirectionalLight(song.stage[1], 3)
  key.position.set(-2, 4, 4)
  rim.position.set(1, 2, -2)
  scene.add(key, rim, new T.HemisphereLight('#fffaff', '#e9cfff', 1.8))
  const fabric = new T.MeshPhongMaterial({ vertexColors: true, shininess: 22, specular: 0x353044 })
  const glass = new T.MeshBasicMaterial({
    vertexColors: true,
    transparent: true,
    opacity: 0.2,
    depthWrite: false,
  })
  const dancers = tracks.map((moves, i) => {
    const id = song.roles[i],
      { root, update } = performer(id, fabric)
    root.position.x = (i - (tracks.length - 1) / 2) * 2.1
    const mirror = root.clone()
    mirror.scale.y = -0.76
    mirror.children.forEach((o) => ((o as T.Mesh).material = glass))
    const pad = new T.Mesh(
      new T.CircleGeometry(0.79, 48),
      new T.MeshBasicMaterial({ color: '#0b061e', transparent: true, opacity: 0.56 }),
    )
    pad.scale.y = 0.106
    pad.position.set(root.position.x, 0, -1.2)
    const ring = new T.Mesh(
      new T.TorusGeometry(0.84, 0.018, 6, 56),
      new T.MeshBasicMaterial({ color: accents[id] }),
    )
    ring.scale.y = 0.12
    ring.position.copy(pad.position)
    scene.add(root, mirror, pad, ring)
    return (t: number) => {
      update(moves[0].at(t))
      root.children.forEach((o, j) => {
        mirror.children[j].position.copy(o.position)
        mirror.children[j].quaternion.copy(o.quaternion)
        mirror.children[j].scale.copy(o.scale)
      })
    }
  })
  const sparks = new T.BufferGeometry()
  const positions = new Float32Array(152 * 3)
  sparks.setAttribute('position', new T.BufferAttribute(positions, 3))
  const stars = new T.Points(
    sparks,
    new T.PointsMaterial({ color: song.stage[2], transparent: true, size: 3, opacity: 0.75 }),
  )
  stars.frustumCulled = false
  scene.add(stars)
  const neon = new T.MeshBasicMaterial({ color: song.stage[1], transparent: true })
  const frames = Array.from({ length: 6 }, (_, i) => {
    const hoop = new T.Mesh(
      new T.TorusGeometry(1, 0.008, 6, song.id === 'nova' ? 6 : song.id === 'metro' ? 4 : 80),
      neon,
    )
    hoop.position.set(0, 1.08, -3 - i)
    scene.add(hoop)
    return hoop
  })
  const resize = new ResizeObserver(() => {
    const w = canvas.clientWidth,
      h = canvas.clientHeight
    if (!w || !h) return
    renderer.setPixelRatio(Math.min(1.45, devicePixelRatio, 1800 / w))
    renderer.setSize(w, h, false)
    camera.right = Math.max((1.55 * w) / h, tracks.length * 1.05 + 0.28)
    camera.left = -camera.right
    const half = (camera.right * h) / w
    camera.top = 0.98 + half
    camera.bottom = 0.98 - half
    canvas.parentElement?.style.setProperty('--deck', 100 * (0.5 + 0.66 / (2 * half)) + '%')
    camera.updateProjectionMatrix()
  })
  resize.observe(canvas)
  return {
    draw(t: number, won = false) {
      const b = (t * song.bpm) / 60,
        pulse = Math.exp(-5 * (b % 1)),
        chorus = hook(b)
      for (const draw of dancers) draw(t)
      rim.intensity = 2.7 + 1.6 * pulse + (chorus ? 2 : 0)
      neon.opacity = (chorus ? 0.46 : 0.2) + 0.18 * pulse
      frames.forEach((o, i) => {
        const size = 1.28 + ((i + b / 6) % 6) * 0.52
        o.scale.set(size * (1 + 0.33 * (tracks.length - 1)), size, 1)
        o.rotation.z = song.id === 'metro' ? 0 : b * 0.043
      })
      for (let i = 0; i < positions.length; i += 3) {
        positions[i] = Math.sin(i * 37.51) * camera.right + 0.14 * Math.sin(i + b * 0.42)
        positions[i + 1] = ((i * 1.71 + b * 0.12) % 3) - 0.1
        positions[i + 2] = -1.5
      }
      sparks.attributes.position.needsUpdate = true
      stars.material.size = won ? 7 : 2 + 1.8 * pulse
      renderer.render(scene, camera)
    },
    dispose() {
      resize.disconnect()
      const resources = new Set<T.Material | T.BufferGeometry>()
      scene.traverse((m) => {
        if (m instanceof T.Mesh || m instanceof T.Points) {
          resources.add(m.geometry)
          resources.add(m.material)
        }
      })
      resources.forEach((o) => o.dispose())
      renderer.dispose()
    },
  }
}
