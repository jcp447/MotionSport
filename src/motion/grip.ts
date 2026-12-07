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

// In athlete coordinates the calibrated top edge faces +Z, the screen +Y,
// and the right edge -X. Both hands use the same physical phone basis.
export const flatPhone = new Quaternion(0, Math.SQRT1_2, Math.SQRT1_2, 0)
export function stringsToPhone(hand: MotionPose['hand']) {
  const shaftAngle = hand === 'left' ? readyTilt : Math.PI - readyTilt
  const angle = Math.PI / 2 - shaftAngle
  return new Quaternion(0, 0, Math.sin(angle / 2), Math.cos(angle / 2))
}
