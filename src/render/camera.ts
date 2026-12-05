import type { GameFrame, SportId } from '../core/types'

type Position = [number, number, number]
interface CameraShot { eye: Position; target: Position; fov: number }
const clamp = (n: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, n))

/** Positions and lens angles are authored for MotionSport's own stage dimensions. */
export function cameraShot(sport: SportId, frame: GameFrame, aspect: number, depth: number): CameraShot {
  const b = frame.entities.find(e => e.id === 'ball')
  const x = b?.x ?? 0, y = b?.y ?? 0, z = b?.z ?? 0
  const portrait = Math.max(0, 1.45 - aspect)
  switch (sport) {
    case 'tennis': {
      const pan = clamp(x * .20, -1.05, 1.05)
      return { eye: [1.5 + pan, 13.65 + portrait * 5, 24 + portrait * 5], target: [pan * .74, .55, 1.25 + clamp(z * .10, -1.25, 1.1)], fov: 43 + portrait * 9 }
    }
    case 'bowling': {
      const progress = clamp((9 - z) / 18, 0, 1)
      if (frame.view === 'approach') return { eye: [1.43, 3.18, 14.5], target: [.17, .65, 2.8], fov: 39 + portrait * 13 }
      if (frame.view === 'deck') return { eye: [2.4, 2.7, -3.4], target: [0, .45, -9.93], fov: 35 + portrait * 16 }
      return { eye: [.94 + x * .26, 3.55 - progress * 1.25, 16.4 - progress * 16], target: [x * .44, .36, 1.9 - progress * 11], fov: 40 + portrait * 12 }
    }
    case 'golf': {
      const flag = frame.entities.find(e => e.id === 'cup')
      const dx = (flag?.x ?? 0) - x, dz = (flag?.z ?? -6) - z
      const d = Math.hypot(dx, dz) || 1, ux = dx / d, uz = dz / d
      if (frame.view === 'flight') {
        return { eye: [x * .69 + 2.9, 4.1 + y * .50, Math.min(17, z + 7.6)], target: [x * .83, Math.min(2.2, y * .55), z - 1.5], fov: 45 + portrait * 10 }
      }
      const close = frame.view === 'putt'
      const behind = close ? 3.5 : 6.0
      return { eye: [x - ux * behind - uz * 1.7, close ? 2.3 : 3.25, z - uz * behind + ux * 1.7],
        target: [x + ux * Math.min(d, close ? 1.9 : 5), close ? .27 : .56, z + uz * Math.min(d, close ? 1.9 : 5)], fov: 43 + portrait * 10 }
    }
    case 'baseball':
      if (frame.view === 'field') return { eye: [6.9 + x * .39, 9.4 + portrait * 3, z * .50 + 10.1], target: [x * .74, Math.min(2.8, y * .52), z - .65], fov: 48 + portrait * 9 }
      return { eye: [2.45, 2.78 + portrait * .8, 10.1 + portrait * .6], target: [-.13, 1.06, -.9], fov: 44 + portrait * 12 }
    case 'boxing': {
      const front = frame.entities.find(e => e.id === 'p0')
      const back = frame.entities.find(e => e.id === 'p1')
      const shift = ((front?.x ?? 0) + (back?.x ?? 0)) * .42
      return { eye: [3.65 + shift, 2.44 + portrait, 4.75 + portrait], target: [shift, 1.25, -.07], fov: 36 + portrait * 13 }
    }
    default:
      return { eye: [depth * .71, Math.max(4, depth * .96) * Math.max(1, 1.3 / aspect), depth * 1.52 + 3.1], target: [0, .35, -depth * .13], fov: 42 }
  }
}
