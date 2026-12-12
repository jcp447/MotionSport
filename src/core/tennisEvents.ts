import type { Vec3 } from '../motion/types'

export type TennisEffect = 'strings' | 'bounce' | 'swing' | 'mesh' | 'tape' | 'wall' | 'stands'
  | 'forearms' | 'fingertips' | 'block' | 'volleyHit' | 'sandStep' | 'sandBall' | 'sandSlide' | 'rallyCrowd'
export type TennisEvent =
  | { kind: TennisEffect; at: Vec3; speed: number; spin?: number; touch?: number }
  | { kind: 'call'; clips: string[] }
  | { kind: 'result'; clip: 'win' | 'lose' }
  | { kind: 'live' }

export type TennisExpression = 'ready' | 'focus' | 'happy' | 'frustrated' | 'surprised' | 'celebrate' | 'defeat'

export interface TennisNetRipple {
  x: number
  y: number
  age: number
  strength: number
  direction: number
}
