import { Quaternion } from 'three/src/math/Quaternion.js'
import type { MotionPose } from './types'

/** In neutral, the phone top and the implement shaft point out and up together. */
export const readyTilt = Math.PI / 6

// A half-turn in the screen plane: the screen faces the player (-Z), and
// device +Y (the top edge) points along the neutral racket shaft.
export function phoneToAthlete(hand: MotionPose['hand']): Quaternion {
  const up = Math.sin(readyTilt)
  const side = hand === 'right' ? -1 : 1
  return new Quaternion(side * Math.sqrt((1 - up) / 2), Math.sqrt((1 + up) / 2), 0, 0)
}
