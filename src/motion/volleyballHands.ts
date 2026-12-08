import { Quaternion, Vector3 } from 'three'
import { solveArmReach, type ArmInput } from './arm'
import type { ArmPose, Vec3 } from './types'
import type { VolleyballHit } from '../core/volleyball'

const up = new Vector3(0,1,0)
const targets: Record<VolleyballHit | 'ready', [number, number, number]> = {
  ready: [.29,1.10,.29], receive: [.086,.94,.52], set: [.16,1.86,.24],
  block: [.20,1.86,.22], spike: [.21,1.87,.29], tip: [.16,1.78,.32],
  underhand: [.19,.89,.45], overhand: [.19,1.81,.36], jumpServe: [.20,1.87,.29], float: [.19,1.81,.36],
}
const cap = (v: number, min: number, max: number) => Math.min(max,Math.max(min,v))
export const overhead = (kind: VolleyballHit) => ['spike','tip','overhand','jumpServe','float'].includes(kind)

/** Inferred two-hand contact geometry, in the same body frame as the tennis IK. */
export function volleyballHands(kind: VolleyballHit | 'ready', crouch: number, sample?: ArmInput,
  swing = 0, heightAdjust = 0): [ArmPose,ArmPose] {
  const grip = sample ? new Quaternion().copy(sample.q).normalize() : new Quaternion()
  const forward = new Vector3(0,0,1).applyQuaternion(grip)
  const lean = new Vector3().copy(sample?.displacement ?? {x:0,y:0,z:0})
  const [spread,height,depth] = targets[kind]
  const oneHanded = kind !== 'ready' && (overhead(kind) || kind === 'underhand')
  const dominant = sample?.hand === 'left' ? 1 : -1
  const arm = (side: number): ArmPose => {
    const support = oneHanded && side !== dominant
    const shoulder = new Vector3(side*.272,1.35-crouch,.005)
    const wristTarget = new Vector3(side*(support ? .32 : spread)+.23*forward.x+lean.x*.38,
      (support ? 1.24 : height+heightAdjust-.24*forward.y+lean.y*.48)-crouch,
      (support ? .32 : depth+.11*(forward.z-1)+lean.z*.52+(oneHanded ? swing : swing*.35)))
    const {wrist,elbow} = solveArmReach(shoulder,wristTarget.sub(shoulder),side)
    const rotation = new Quaternion().setFromUnitVectors(up,wrist.clone().sub(elbow).normalize())
    if (sample) rotation.premultiply(new Quaternion().setFromAxisAngle(up,Math.atan2(forward.x,forward.z)*.58))
    return {hand:side<0?'right':'left',shoulder,elbow,wrist,center:wrist,rotation:{x:rotation.x,y:rotation.y,z:rotation.z,w:rotation.w}}
  }
  return [arm(-1),arm(1)]
}

export function volleyballPlatform(kind: VolleyballHit, hands: [ArmPose,ArmPose], dominant: 'right'|'left') {
  const a = hands[0], b = hands[1]
  if (overhead(kind) || kind === 'underhand') {
    const hand = dominant === 'right' ? a : b
    return {a:new Vector3().copy(hand.wrist),b:new Vector3().copy(hand.wrist),radius:kind === 'underhand' ? .16 : .17}
  }
  const capPoint = (wrist: Vec3, elbow: Vec3) => new Vector3().copy(wrist).lerp(elbow,kind === 'receive' ? .25 : 0)
  return {a:capPoint(a.wrist,a.elbow),b:capPoint(b.wrist,b.elbow),radius:kind === 'block' ? .17 : .145}
}

export function volleyballGesture(sample: ArmInput) {
  const direction = new Vector3(0,0,1).applyQuaternion(new Quaternion().copy(sample.q))
  const angular = new Vector3().copy(sample.omega).length()
  const linear = new Vector3().copy(sample.acceleration).length()
  return { angular, linear, lift: sample.acceleration.y, pitch:-direction.y,
    aim:cap(direction.x*.9+sample.acceleration.x*.023,-1,1),
    power:cap((angular*.095+linear*.042),0,1),
    spin:cap((sample.omega.y*.07+sample.omega.z*.055),-1,1) }
}
