import { bladeSamples, bladeFade } from '../core/swordFeedback'
import { PunchRibbon, PunchStars } from './boxingEffects'
import * as T from 'three'
import type { GameFrame } from '../core/types'

export const cornerColors = ['#ff304d', '#258bff']
type Fight = NonNullable<GameFrame['fight']>

// A single strip between the two recorded rails of each blade. Fixed
// buffers keep both split-screen views and replay on the same curved path.
const vertices = 2 * bladeSamples * 5
export class RingEffects extends T.Group {
  private xyz = new T.BufferAttribute(new Float32Array(vertices * 3), 3).setUsage(T.DynamicDrawUsage)
  private rgba = new T.BufferAttribute(new Float32Array(vertices * 4), 4).setUsage(T.DynamicDrawUsage)
  private indices = new T.BufferAttribute(new Uint16Array(2 * bladeSamples * 24), 1).setUsage(
    T.DynamicDrawUsage,
  )
  private geometry = new T.BufferGeometry()
    .setAttribute('position', this.xyz)
    .setAttribute('color', this.rgba)
    .setIndex(this.indices)
  private colors = cornerColors.map((c) => new T.Color(c))
  private trail = new T.Mesh(
    this.geometry,
    new T.MeshBasicMaterial({ side: T.DoubleSide, vertexColors: true, transparent: true, depthWrite: false }),
  )
  private bursts = [0, 1].map(
    () => new T.Sprite(new T.SpriteMaterial({ depthWrite: false, depthTest: false, transparent: true })),
  )
  private water = [0, 1].map(() => {
    const foam = new T.Group()
    const material = new T.MeshBasicMaterial({
      color: 0xe9ffff,
      transparent: true,
      side: T.DoubleSide,
      depthWrite: false,
    })
    const ripples = [0, 1].map(() => new T.Mesh(new T.RingGeometry(0.94, 1, 48), material))
    const drops = new T.InstancedMesh(new T.SphereGeometry(0.067, 6, 5), material, 36)
    drops.frustumCulled = false
    ripples.forEach((r) => (r.rotation.x = -Math.PI / 2))
    foam.add(...ripples, drops)
    foam.visible = false
    return { foam, ripples, drops, material }
  })
  private droplet = new T.Object3D()
  private textures = [0, 1, 2, 3].map((block) => {
    const canvas = document.createElement('canvas')
    canvas.width = canvas.height = 128
    const c = canvas.getContext('2d')!
    c.translate(64, 64)
    const glow = c.createRadialGradient(0, 0, 2, 0, 0, 58)
    glow.addColorStop(0, 'white')
    glow.addColorStop(0.42, '#ffffff77')
    glow.addColorStop(1, '#ffffff00')
    c.fillStyle = glow
    c.fillRect(-64, -64, 128, 128)
    c.fillStyle = c.strokeStyle = 'white'
    if (block === 3) {
      c.lineWidth = 4
      for (let j = 0; j < 14; j++) {
        c.rotate(Math.PI / 7)
        c.beginPath()
        c.moveTo(12 + (j % 3) * 7, 0)
        c.lineTo(j % 2 ? 42 : 60, 0)
        c.stroke()
      }
    } else if (block === 1) {
      c.lineWidth = 6
      c.beginPath()
      c.arc(0, 0, 38, 0, 2 * Math.PI)
      c.stroke()
    } else if (!block) {
      for (let j = 0; j < 12; j++) {
        c.rotate(Math.PI / 6)
        c.beginPath()
        c.moveTo(12, -5)
        c.lineTo(j % 2 ? 46 : 62, 0)
        c.lineTo(12, 5)
        c.fill()
      }
    }
    return new T.CanvasTexture(canvas)
  })
  private ribbon?: PunchRibbon
  private stars?: PunchStars
  constructor(boxing = false) {
    super()
    if (boxing) {
      this.ribbon = new PunchRibbon()
      this.stars = new PunchStars()
      this.add(this.ribbon, this.stars)
    }
    this.trail.frustumCulled = false
    this.trail.material.forceSinglePass = true
    for (const burst of this.bursts) {
      burst.renderOrder = 5
      burst.material.map = this.textures[0]
    }
    this.add(this.trail, ...this.bursts, ...this.water.map((w) => w.foam))
  }
  update(fight: Fight) {
    let n = 0
    this.stars?.showHit(fight.impact)
    if (this.ribbon) this.ribbon.updatePaths(fight.trails, this.colors)
    else
      this.colors.forEach((color, player) => {
        const tips = fight.trails[2 * player]
        const inner = fight.trails[2 * player + 1]
        for (let i = 0; i < Math.min(tips.length, inner.length, bladeSamples); i++) {
          const { position: a, age, strength } = tips[i]
          const b = inner[i].position
          const v = (player * bladeSamples + i) * 5
          const alpha = bladeFade(age, strength) * Math.min(1, (i + 1) / 4)
          this.xyz.setXYZ(v, a.x, a.y, a.z)
          this.xyz.setXYZ(v + 1, 0.84 * a.x + 0.16 * b.x, 0.84 * a.y + 0.16 * b.y, 0.84 * a.z + 0.16 * b.z)
          this.xyz.setXYZ(v + 2, b.x, b.y, b.z)
          this.rgba.setXYZW(v, color.r + 0.32, color.g + 0.32, color.b + 0.32, 0.91 * alpha)
          this.rgba.setXYZW(v + 1, color.r, color.g, color.b, 0.58 * alpha)
          this.rgba.setXYZW(v + 2, color.r, color.g, color.b, 0)
          // A soft edge perpendicular to the sweep keeps the trail legible
          // when a horizontal slice is viewed almost exactly edge-on.
          const prev = tips[Math.max(i - 1, 0)].position
          const next = tips[Math.min(i + 1, tips.length - 1)].position
          const dx = next.x - prev.x,
            dy = next.y - prev.y
          const width = (0.075 * strength) / Math.max(0.001, Math.hypot(dx, dy))
          this.xyz.setXYZ(v + 3, a.x - dy * width, a.y + dx * width, a.z)
          this.xyz.setXYZ(v + 4, a.x + dy * width, a.y - dx * width, a.z)
          this.rgba.setXYZW(v + 3, color.r, color.g, color.b, 0)
          this.rgba.setXYZW(v + 4, color.r, color.g, color.b, 0)
          if (i)
            for (let j = 1; j <= 4; j++) {
              const start = j === 2 ? v + 1 : v
              this.indices.setXYZ(n, start - 5, v + j - 5, start)
              this.indices.setXYZ(n + 3, start, v + j - 5, v + j)
              n += 6
            }
        }
      })
    this.geometry.setDrawRange(0, n)
    if (n) this.xyz.needsUpdate = this.rgba.needsUpdate = this.indices.needsUpdate = true
    this.water.forEach(({ foam, ripples, drops, material }, i) => {
      const p = fight.duel?.splashes[i]
      foam.visible = !!p && p.age < 1.32
      if (!p || !foam.visible) return
      const t = p.age
      foam.position.set(p.x, -3.22, p.z)
      material.opacity = 0.95 * (1 - t / 1.32)
      ripples.forEach((ring, k) => ring.scale.setScalar((0.19 + t * 1.57) * (1 - 0.36 * k)))
      for (let j = 0; j < drops.count; j++) {
        const a = j * 2.4,
          r = 0.17 + t * (0.62 + (j % 4) * 0.35)
        const h = Math.max(0, t * (2.7 + (j % 7) * 0.56) - 7 * t * t)
        const o = this.droplet
        o.position.set(r * Math.cos(a), h, r * Math.sin(a))
        o.scale.set(1, 1 + h, 1).multiplyScalar(Math.min(1, h * 10))
        o.updateMatrix()
        drops.setMatrixAt(j, o.matrix)
      }
      drops.instanceMatrix.needsUpdate = true
    })
    this.bursts.forEach((burst, i) => {
      const hit = fight.sparks?.[i] ?? (i === 0 ? fight.impact : undefined)
      burst.visible = !!hit
      if (!hit) return
      const t = Math.min(1, hit.age / 0.18)
      burst.position.copy(hit.position)
      burst.material.map = this.textures[fight.wins && hit.blocked ? 3 : +hit.blocked]
      burst.material.color.copy(this.colors[hit.attacker])
      if (fight.wins && hit.blocked) burst.material.color.set(0xffcf58)
      burst.material.opacity = (1 - t * t) * Math.min(1, 0.52 + hit.strength * 0.55)
      burst.scale.setScalar((0.32 + hit.strength * 0.55) * (0.75 + 0.53 * t) * (hit.blocked ? 0.76 : 1))
    })
  }
  dispose() {
    this.stars?.dispose()
    this.ribbon?.dispose()
    this.geometry.dispose()
    this.trail.material.dispose()
    this.bursts.forEach((b) => b.material.dispose())
    for (const { ripples, drops, material } of this.water) {
      ripples.forEach((r) => r.geometry.dispose())
      material.dispose()
      drops.geometry.dispose()
      drops.dispose()
    }
    this.textures.forEach((t) => t.dispose())
  }
}
