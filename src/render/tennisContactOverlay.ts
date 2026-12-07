import { Vector3 } from 'three'
import type { Quat, TennisTelemetry, Vec3 } from '../motion/types'

export const contactColors = {
  ball: '#f5ffff', strings: '#00e0d1', margin: '#f6bc38', miss: '#ff5189',
  incoming: '#92bbff', outgoing: '#b5ff5c', racket: '#aa77ff', normal: '#ffffff',
} as const
export type ContactLayer = keyof typeof contactColors
type Segment = (layer: ContactLayer, from: Vec3, to: Vec3) => void
const circle = Array.from({ length: 25 }, (_, i) => [Math.cos(i * Math.PI / 12), Math.sin(i * Math.PI / 12)])
const identity: Quat = { x: 0, y: 0, z: 0, w: 1 }

/** All distances are in court metres. Both rendering paths use the measured collision pose. */
export function drawContactOverlay(tennis: TennisTelemetry, ball: Vec3 | undefined, segment: Segment) {
  const a = new Vector3(), b = new Vector3()
  function ring(layer: ContactLayer, center: Vec3, rotation: Quat, rx: number, ry: number,
                padding = 0, height = 0, plane: 'xy' | 'xz' | 'yz' = 'xy') {
    for (let i = 0; i < circle.length; i++) {
      const [cos, sin] = circle[i]
      // Offset the ellipse along its local normal to show a constant-distance margin.
      const k = padding / Math.hypot(cos / rx, sin / ry)
      const x = rx * cos + k * cos / rx, y = ry * sin + k * sin / ry
      if (plane === 'xy') b.set(x, y, height)
      else if (plane === 'xz') b.set(x, height, y)
      else b.set(height, x, y)
      b.applyQuaternion(rotation).add(center)
      if (i) segment(layer, a, b)
      a.copy(b)
    }
  }

  const collision = tennis.collision
  if (collision) {
    if (ball) for (const plane of ['xy', 'xz', 'yz'] as const) {
      ring('ball', ball, identity, collision.ballRadius, collision.ballRadius, 0, 0, plane)
    }
    for (const r of collision.rackets) {
      ring('strings', r.center, r.rotation, r.radiusX, r.radiusY)
      if (r.margin > 0) {
        ring('margin', r.center, r.rotation, r.radiusX, r.radiusY, r.margin)
        for (const z of [-r.margin, r.margin]) ring('margin', r.center, r.rotation, r.radiusX, r.radiusY, 0, z)
      }
    }
    if (collision.miss) {
      const m = collision.miss
      segment('miss', m.strings, m.ball)
      for (const [dx, dy] of [[.13, .13], [.13, -.13]]) {
        a.set(m.ball.x - dx, m.ball.y - dy, m.ball.z)
        b.set(m.ball.x + dx, m.ball.y + dy, m.ball.z)
        segment('miss', a, b)
      }
    }
  }
  const impact = tennis.impact
  if (!impact) return
  const side = new Vector3(), wing = new Vector3(), direction = new Vector3()
  function arrow(layer: ContactLayer, v: Vec3 | undefined, incoming = false) {
    if (!v || !impact) return
    direction.copy(v)
    const length = direction.length() * (layer === 'normal' ? .55 : .085)
    if (length < .025) return
    direction.normalize()
    a.copy(impact.position)
    b.copy(a)
    if (incoming) a.addScaledVector(direction, -length)
    else b.addScaledVector(direction, length)
    segment(layer, a, b)
    // Select a perpendicular in the horizontal plane unless the arrow is vertical.
    side.set(direction.z, 0, -direction.x)
    if (side.lengthSq() < 1e-5) side.set(1, 0, 0)
    side.normalize()
    const head = Math.min(.25, length * .35)
    for (const sign of [-1, 1]) {
      wing.copy(b).addScaledVector(direction, -head).addScaledVector(side, sign * head * .52)
      segment(layer, b, wing)
    }
  }
  arrow('incoming', impact.incoming, true)
  arrow('outgoing', impact.outgoing)
  arrow('racket', impact.racketVelocity)
  arrow('normal', impact.normal)
}
