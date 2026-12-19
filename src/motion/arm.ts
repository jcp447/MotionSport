import { Quaternion } from 'three/src/math/Quaternion.js'
import { Vector3 } from 'three/src/math/Vector3.js'
import type { ArmPose, MotionPose, Vec3 } from './types'
import { readyTilt } from './grip'

export const TENNIS_RACKET = { radiusX: .339, radiusY: .258, gripToCenter: .55 } as const
const racketArm = [.338,.306] as const

/** Displacement is a short, bounded inertial estimate made on the console. */
export interface ArmInput extends MotionPose { displacement?: Vec3 }
interface Grip { gripToCenter: number; tilt?: number }

export function solveArmReach(shoulder: Vector3, reach: Vector3, side: number,
  [upperArm, forearm]: readonly [number, number] = racketArm) {
  const distance = Math.min(upperArm + forearm - .008, Math.max(.15, reach.length()))
  const axis = reach.normalize()
  const wrist = shoulder.clone().addScaledVector(axis, distance)

  // Transport the low, outward elbow direction from forward to the reach
  // axis. The forward wrist constraint keeps this rotation away from 180°,
  // so the elbow cannot flip when reaching overhead or across the body.
  const bendPlane = new Quaternion().setFromUnitVectors(new Vector3(0, 0, 1), axis)
  const pole = new Vector3(side * .7, -.72, 0).normalize().applyQuaternion(bendPlane)
  const along = (upperArm ** 2 + distance ** 2 - forearm ** 2) / (2 * distance)
  const elbow = shoulder.clone().addScaledVector(axis, along)
    .addScaledVector(pole, Math.sqrt(Math.max(0, upperArm ** 2 - along ** 2)))

  return {wrist,elbow}
}

const vec = ({ x, y, z }: Vec3): Vec3 => ({ x, y, z })

/**
 * Actor-local two-link IK. With one IMU position is underdetermined: infer a
 * reachable wrist target from the controller's direction and a short linear
 * impulse. Preserve the entire measured rotation, including twist, at the grip.
 */
export function solveArm(pose: ArmInput, grip: Grip = TENNIS_RACKET, serving = false): ArmPose {
  const side = pose.hand === 'right' ? -1 : 1
  const delta = new Quaternion().copy(pose.q).normalize()
  const direction = new Vector3(side * Math.cos(readyTilt), Math.sin(readyTilt), 0).applyQuaternion(delta)
  const shoulder = new Vector3(
    side * .272 + .05 * (direction.x - side * Math.cos(readyTilt)),
    1.29 + .09 * Math.max(0, direction.y - .30),
    .005 + .06 * direction.z,
  )
  // Keep the hand ahead of the chest even when the head turns in for a backhand.
  const reach = direction.clone().multiplyScalar(.465).add(new Vector3(0, -.125, .235))
  if (pose.displacement) reach.add(pose.displacement)
  const overhead = Math.max(0, Math.min(1, (direction.y - .70) / .25))
  reach.y += .10 * overhead
  // Only unload the chest guard for an elevated, rearward service wind-up.
  const load = serving ? Math.min(1, Math.max(0, (-direction.z-.08)/.55))
    * Math.min(1, Math.max(0, (direction.y-.32)/.4)) : 0
  reach.z = Math.max(.095 - .28 * overhead - .44*load, reach.z - .40*load)
  const {wrist,elbow} = solveArmReach(shoulder,reach,side)

  // In mesh coordinates +X runs down the shaft and +Z is the string normal.
  const tilt = grip.tilt ?? readyTilt
  const mountAngle = side === 1 ? tilt : Math.PI - tilt
  const rotation = delta.multiply(new Quaternion().setFromAxisAngle(new Vector3(0, 0, 1), mountAngle))
  const center = new Vector3(grip.gripToCenter, 0, 0).applyQuaternion(rotation).add(wrist)
  return {
    hand: pose.hand, shoulder: vec(shoulder), elbow: vec(elbow), wrist: vec(wrist), center: vec(center),
    rotation: { x: rotation.x, y: rotation.y, z: rotation.z, w: rotation.w },
  }
}
