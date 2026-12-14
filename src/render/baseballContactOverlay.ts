import { baseballRadius } from '../core/baseballBat'
import type { BaseballFrame } from '../core/types'
import type { Vec3 } from '../motion/types'

const endpoint = (p: Vec3, delta: Vec3, scale: number) => ({
  x: p.x + delta.x * scale, y: p.y + delta.y * scale, z: p.z + delta.z * scale,
})

export function drawBaseballContactOverlay(frame: BaseballFrame, line: (a: Vec3, b: Vec3, color: string) => void) {
  const { bat, ball } = frame.diagnostics ?? {}
  const ring = (center: Vec3, radius: number, xz: boolean, color: string) => {
    const point = (angle: number): Vec3 => ({
      x: center.x + Math.cos(angle) * radius,
      y: center.y + (xz ? 0 : Math.sin(angle) * radius),
      z: center.z + (xz ? Math.sin(angle) * radius : 0),
    })
    for (let i = 0; i < 16; i++) line(point(i * Math.PI / 8), point((i + 1) * Math.PI / 8), color)
  }
  if (bat) {
    line(bat.start, bat.end, '#dff880')
    ring(bat.sweetSpot, .035 + .18, false, '#dff880')
  }
  if (ball) {
    ring(ball.position, baseballRadius, true, '#f4ffe4')
    ring(ball.position, baseballRadius, false, '#f4ffe4')
    let previous = ball.position
    for (const point of ball.trajectory ?? []) {
      line(previous, point, '#76dce2')
      previous = point
    }
    if (ball.magnus) line(ball.position, endpoint(ball.position, ball.magnus, .5), '#ed8cd3')
  }
  if (frame.contact) {
    const { at, outgoing } = frame.contact
    ring(at, .105, false, '#ff926b')
    if (outgoing) line(at, endpoint(at, outgoing, .075), '#ff926b')
  }
}
