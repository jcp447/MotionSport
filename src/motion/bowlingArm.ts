import { Quaternion } from 'three/src/math/Quaternion.js'
import { Vector3 } from 'three/src/math/Vector3.js'
import { clamp, lerp } from 'three/src/math/MathUtils.js'
import type { MotionPose } from './types'
import { solveArmReach } from './arm'
import { bowlingReading } from './bowlingSwing'

export function bowlingArm(hand: MotionPose['hand'], swing: number, crouch: number, phone?: MotionPose) {
  const side = hand === 'right' ? -1 : 1
  const shoulder = new Vector3(side * .31,1.35-crouch,.08)
  const reading = phone && bowlingReading(phone)
  const angle = clamp(swing+(reading?.pitch??0)*.20,-1.47,1.70)
  const reach = new Vector3(side*.07+(reading?.bank??0)*.10,-Math.cos(angle)*.655,Math.sin(angle)*.655)
  if (swing > .38 && swing < .72) reach.y += lerp(0,.09,(swing-.38)/.34)
  const {wrist,elbow} = solveArmReach(shoulder,reach,side,[.356,.324])
  const rotation = phone?.q ?? new Quaternion().setFromAxisAngle(new Vector3(1,0,0),angle)
  const center = wrist.clone().add(new Vector3(side*.014,-.129,.065))
  return {hand,shoulder,elbow,wrist,center,rotation}
}
