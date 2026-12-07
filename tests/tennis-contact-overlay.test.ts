import { describe, expect, it } from 'vitest'
import { Quaternion, Vector3 } from 'three'
import { drawContactOverlay, type ContactLayer } from '../src/render/tennisContactOverlay'
import type { TennisTelemetry, Vec3 } from '../src/motion/types'

const zero = { x: 0, y: 0, z: 0 }
const blank: TennisTelemetry = { ballVelocity: zero, ballSpin: zero, trail: [], controllers: [] }

function lines(frame: TennisTelemetry, ball?: Vec3) {
  const segments: { layer: ContactLayer; from: Vector3; to: Vector3 }[] = []
  drawContactOverlay(frame, ball, (layer, a, b) => segments.push({ layer, from: new Vector3().copy(a), to: new Vector3().copy(b) }))
  return segments
}

describe('tennis contact diagnostic geometry', () => {
  it('uses the authoritative world orientation, sphere radius and permitted margin on both sides of the strings', () => {
    const center = { x: 2, y: 1, z: -7 }
    const rotation = new Quaternion().setFromAxisAngle(new Vector3(0, 1, 0), Math.PI / 2)
    const ball = { x: 1, y: 2, z: 3 }
    const frame = { ...blank, collision: { ballRadius: .145, rackets: [{ player: 1, center, rotation, radiusX: .339, radiusY: .258, margin: .21 }] } }
    const seg = lines(frame, ball)
    const sphere = seg.filter(s => s.layer === 'ball')
    expect(sphere).toHaveLength(72)
    for (const s of sphere) expect(s.from.distanceTo(ball)).toBeCloseTo(.145)
    const rim = seg.filter(s => s.layer === 'strings')
    expect(rim[0].from.z).toBeCloseTo(-7.339)
    for (const s of rim) expect(s.from.x).toBeCloseTo(2)
    const margin = seg.filter(s => s.layer === 'margin')
    expect(Math.max(...margin.map(s => s.from.x))).toBeCloseTo(2.21)
    expect(Math.min(...margin.map(s => s.from.x))).toBeCloseTo(1.79)
    expect(margin[0].from.z).toBeCloseTo(-7.549)
  })

  it('distinguishes the direction of incoming and outgoing vectors and marks the actual miss gap', () => {
    const frame: TennisTelemetry = { ...blank,
      impact: { kind: 'forehand', player: 0, position: zero, incoming: { ...zero, z: 10 }, outgoing: { ...zero, z: -8 } },
      collision: { ballRadius: .145, rackets: [], miss: { player: 0, ball: { ...zero, x: 1 }, strings: zero, gap: .855, reason: 'reach' } } }
    const seg = lines(frame)
    expect(seg.find(s => s.layer === 'incoming')?.to).toMatchObject(zero)
    expect(seg.find(s => s.layer === 'incoming')!.from.z).toBeLessThan(0)
    expect(seg.find(s => s.layer === 'outgoing')?.from).toMatchObject(zero)
    expect(seg.find(s => s.layer === 'outgoing')!.to.z).toBeLessThan(0)
    expect(seg.find(s => s.layer === 'miss')!.to.x).toBe(1)
    expect(lines(blank)).toEqual([])
  })
})
