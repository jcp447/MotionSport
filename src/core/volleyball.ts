import type { Vec3 } from '../motion/types'

export const beachCourt = {
  width: 4, depth: 8, net: 2.24, meshBottom: 1.24, post: 4.65, radius: .11, mass: .27,
} as const

export type VolleyballHit = 'underhand' | 'overhand' | 'float' | 'jumpServe' | 'receive' | 'set' | 'spike' | 'tip' | 'block'
export const isPoseSport = (sport: string | null) => sport === 'tennis' || sport === 'volleyball'
export function volleyballSlot(human: number, together = false) {
  return together ? [0,2,1,3][human] : human
}
export interface VolleyballFrame {
  inPlay: boolean
  server: number
  touches: number
  winner?: 0 | 1
  target: number
  out?: { kind: 'out'; at: Vec3 }
  fade: number
  expected?: VolleyballHit
  impact?: { kind: VolleyballHit; player: number; at: Vec3 }
  velocity: Vec3
  spin: Vec3
}
