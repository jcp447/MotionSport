import * as T from 'three'
import type { GameFrame } from '../core/types'

type Fight = NonNullable<GameFrame['fight']>

export const trailFade = (age: number, strength: number) => Math.max(0, 1 - age / (0.19 + strength * 0.13))

// The same strip is seen from opposite ends of the ring in split screen.
// Use its projected perpendicular instead of orienting it to a single camera.
export class PunchRibbon extends T.Mesh<T.BufferGeometry, T.MeshBasicMaterial> {
  private xyz = new T.BufferAttribute(new Float32Array(4 * 40 * 5 * 3), 3).setUsage(T.DynamicDrawUsage)
  private rgba = new T.BufferAttribute(new Float32Array(4 * 40 * 5 * 4), 4).setUsage(T.DynamicDrawUsage)
  private indexBuffer = new T.BufferAttribute(new Uint16Array(4 * 40 * 4 * 6), 1).setUsage(T.DynamicDrawUsage)

  constructor() {
    super(
      new T.BufferGeometry(),
      new T.MeshBasicMaterial({
        vertexColors: true,
        transparent: true,
        depthTest: false,
        depthWrite: false,
        side: T.DoubleSide,
      }),
    )
    this.material.forceSinglePass = true
    this.geometry
      .setAttribute('position', this.xyz)
      .setAttribute('color', this.rgba)
      .setIndex(this.indexBuffer)
    this.frustumCulled = false
    this.renderOrder = 4
  }

  updatePaths(trails: Fight['trails'], colors: T.Color[]) {
    let v = 0,
      k = 0
    trails.forEach((trace, hand) => {
      const color = colors[hand >> 1]
      let nx = 1,
        ny = 0
      trace.forEach(({ position: p, strength, age }, i) => {
        const a = trace[Math.max(0, i - 1)].position
        const b = trace[Math.min(trace.length - 1, i + 1)].position
        const dx = b.x - a.x,
          dy = b.y - a.y
        const length = Math.hypot(dx, dy)
        if (length > 0.001) {
          const sign = dx * ny - dy * nx < 0 ? -1 : 1
          nx = (-dy * sign) / length
          ny = (dx * sign) / length
        }
        const fade = trailFade(age, strength) * Math.min(1, (i + 1) / 4)
        const width = (0.068 + 0.077 * strength) * Math.sqrt(fade)
        for (let j = -2; j <= 2; j++, v++) {
          const offset = width * j * 0.5
          this.xyz.setXYZ(v, p.x + nx * offset, p.y + ny * offset, p.z)
          const light = j === 0 ? 0.32 : 0
          const alpha = Math.abs(j) === 2 ? 0 : (0.42 + 0.51 * strength) * fade
          this.rgba.setXYZW(v, color.r + light, color.g + light, color.b + light, alpha)
          if (i && j > -2) {
            this.indexBuffer.setXYZ(k, v - 6, v - 5, v)
            this.indexBuffer.setXYZ(k + 3, v - 6, v, v - 1)
            k += 6
          }
        }
      })
    })
    this.geometry.setDrawRange(0, k)
    if (k) this.xyz.needsUpdate = this.rgba.needsUpdate = this.indexBuffer.needsUpdate = true
  }
  dispose() {
    this.geometry.dispose()
    this.material.dispose()
  }
}

export function paintStar(c: CanvasRenderingContext2D, guard: boolean) {
  c.beginPath()
  const points = guard ? 4 : 5
  for (let j = 0; j < points * 2; j++) {
    const angle = (j * Math.PI) / points
    const radius = j % 2 ? (guard ? 13 : 28) : 56
    c.lineTo(radius * Math.sin(angle), -radius * Math.cos(angle))
  }
  c.closePath()
  c.lineJoin = 'round'
  c.lineWidth = 9
  c.strokeStyle = guard ? '#2288ff' : '#db630e'
  c.stroke()
  c.fillStyle = guard ? '#c8faff' : '#ffeb39'
  c.fill()
  c.lineWidth = 4
  c.strokeStyle = 'white'
  c.stroke()
}

export const particle = (hit: NonNullable<Fight['impact']>, i: number) => {
  const t = Math.min(1, hit.age / 0.32)
  const angle = i * 2.4 + (hit.attacker ? 0.55 : 0)
  const r = (0.2 + 0.48 * hit.strength) * (0.29 + 0.71 * (2 * t - t * t)) * (i % 2 ? 1 : 0.76)
  return {
    x: Math.cos(angle) * r,
    y: Math.sin(angle) * r + 0.15 * t - 0.2 * t * t,
    size: (0.09 + hit.strength * 0.135) * (i % 2 ? 0.8 : 1) * (hit.blocked ? 0.7 : 1),
    rotation: angle + t * 2,
    opacity: 1 - t * t,
  }
}

export class PunchStars extends T.Group {
  private maps = [false, true].map((guard) => {
    const c = document.createElement('canvas')
    c.width = c.height = 128
    const ctx = c.getContext('2d')!
    ctx.translate(64, 64)
    paintStar(ctx, guard)
    const map = new T.CanvasTexture(c)
    map.colorSpace = T.SRGBColorSpace
    return map
  })
  private stars = Array.from({ length: 8 }, () => {
    const star = new T.Sprite(new T.SpriteMaterial({ depthTest: false, depthWrite: false }))
    star.renderOrder = 6
    this.add(star)
    return star
  })
  showHit(hit?: Fight['impact']) {
    this.visible = !!hit
    if (!hit) return
    this.position.copy(hit.position)
    this.stars.forEach((star, i) => {
      star.visible = i < 3 + Math.round(5 * hit.strength)
      const p = particle(hit, i)
      star.material.map = this.maps[+hit.blocked]
      star.position.set(p.x, p.y, 0)
      star.material.rotation = p.rotation
      star.scale.setScalar(p.size)
      star.material.opacity = p.opacity
    })
  }
  dispose() {
    this.stars.forEach((s) => s.material.dispose())
    this.maps.forEach((m) => m.dispose())
  }
}
