import * as T from 'three'
import type { GameFrame } from '../core/types'

export const cornerColors = ['#ff304d', '#258bff']
type Fight = NonNullable<GameFrame['fight']>

// One reusable, camera-facing point cloud for all four gloves. World samples
// are recorded after contact resolution so replays don't depend on render FPS.
export class RingEffects extends T.Group {
  private xyz = new T.BufferAttribute(new Float32Array(48 * 3), 3).setUsage(T.DynamicDrawUsage)
  private rgba = new T.BufferAttribute(new Float32Array(48 * 4), 4).setUsage(T.DynamicDrawUsage)
  private geometry = new T.BufferGeometry()
    .setAttribute('position', this.xyz)
    .setAttribute('color', this.rgba)
  private colors = cornerColors.map((c) => new T.Color(c))
  private trail = new T.Points(
    this.geometry,
    new T.PointsMaterial({ size: 0.52, vertexColors: true, transparent: true, depthWrite: false }),
  )
  private burst = new T.Sprite(
    new T.SpriteMaterial({ depthWrite: false, depthTest: false, transparent: true }),
  )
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
      c.lineWidth=4
      for(let j=0;j<14;j++){
        c.rotate(Math.PI/7)
        c.beginPath()
        c.moveTo(12+j%3*7,0)
        c.lineTo(j%2?42:60,0)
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
  constructor() {
    super()
    this.trail.frustumCulled = false
    this.trail.material.map = this.textures[2]
    this.burst.renderOrder = 5
    this.burst.material.map = this.textures[0]
    this.add(this.trail, this.burst)
  }
  update(fight: Fight) {
    let n = 0
    fight.trails.forEach((trace, index) => {
      const color = this.colors[index >> 1]
      for (const { position: p, strength, age } of trace) {
        this.xyz.setXYZ(n, p.x, p.y, p.z)
        this.rgba.setXYZW(n++, color.r, color.g, color.b, 0.95 * strength * (1 - age / 0.15))
      }
    })
    this.geometry.setDrawRange(0, n)
    if (n) this.xyz.needsUpdate = this.rgba.needsUpdate = true
    const hit = fight.impact
    this.burst.visible = !!hit
    if (!hit) return
    const t = hit.age / 0.18
    this.burst.position.copy(hit.position)
    this.burst.material.map = this.textures[fight.wins && hit.blocked ? 3 : +hit.blocked]
    this.burst.material.color.copy(this.colors[hit.attacker])
    if(fight.wins && hit.blocked)this.burst.material.color.set(0xffcf58)
    this.burst.material.opacity = (1 - t * t) * Math.min(1, 0.52 + hit.strength * 0.55)
    this.burst.scale.setScalar((0.32 + hit.strength * 0.55) * (0.75 + 0.53 * t) * (hit.blocked ? 0.76 : 1))
  }
  dispose() {
    this.geometry.dispose()
    this.trail.material.dispose()
    this.burst.material.dispose()
    this.textures.forEach((t) => t.dispose())
  }
}
