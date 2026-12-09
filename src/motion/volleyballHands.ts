import { Quaternion, Vector3 } from 'three'
import { solveArmReach, type ArmInput } from './arm'
import { flatPhone, stringsToPhone } from './grip'
import type { ArmPose } from './types'
import { volleyballTuning, type VolleyballHit } from '../core/volleyball'

const targets: Record<VolleyballHit | 'ready', [number, number, number]> = {
  ready: [.31,1.14,.36], receive: [.094,1.01,.53], set: [.16,1.86,.33],
  block: [.23,2.14,.27], spike: [.24,2.13,.37], tip: [.20,2.06,.35],
  underhand: [.19,.97,.47], overhand: [.19,1.84,.40], jumpServe: [.23,2.13,.40], float: [.19,1.84,.40],
}
const cap = (v: number, min: number, max: number) => Math.min(max,Math.max(min,v))
export const overhead = (kind: VolleyballHit) => ['spike','tip','overhand','jumpServe','float'].includes(kind)
const handCenter = .048*volleyballTuning.handScale
// The avatar's crown is near 1.90 m. Segment lengths stay fixed as the shoulder,
// elbow and wrist articulate. The visible palm starts just beyond the wrist.
export const volleyballBody = {
  shoulderHeight:1.39, shoulderHalfWidth:.238, links:[.365,.335] as const,
  maxPalmReach:.365+.335-.008+handCenter, contactHeight:2.13,
  shoulderLift:.085, shoulderForward:.078,
}

/** Undo the tennis grip offset to recover the actual outward normal of the calibrated screen. */
export function volleyballPhone(sample: ArmInput) {
  return new Quaternion().copy(sample.q).multiply(stringsToPhone(sample.hand).invert()).normalize()
}

/** A bounded two-arm reach. Both visual palms and contact surfaces use this solution. */
export function volleyballHands(kind: VolleyballHit | 'ready', crouch: number, sample?: ArmInput,
  swing = 0, heightAdjust = 0, previous?: [ArmPose,ArmPose], blend = 1, highReach = 0): [ArmPose,ArmPose] {
  const raised=kind==='block'||kind==='spike'||kind==='tip'||kind==='jumpServe'
  const grip = sample && kind!=='block' ? volleyballPhone(sample) : raised ? new Quaternion() : flatPhone.clone()
  const normal = new Vector3(0,0,1).applyQuaternion(grip)
  const top = new Vector3(0,1,0).applyQuaternion(grip)
  const lean = new Vector3().copy(sample?.displacement ?? {x:0,y:0,z:0})
  const [spread,height,depth] = targets[kind]
  const oneHanded = kind !== 'ready' && (overhead(kind) || kind === 'underhand')
  const dominant = sample?.hand === 'left' ? 1 : -1
  const arm = (side: number, index: number): ArmPose => {
    const support = oneHanded && side !== dominant
    const extended=raised && !support
    const reach=extended ? highReach : 0
    const shoulder = new Vector3(side*volleyballBody.shoulderHalfWidth,
      volleyballBody.shoulderHeight-crouch+(extended ? .022 : 0)+reach*volleyballBody.shoulderLift,
      .005+reach*volleyballBody.shoulderForward)
    const wristTarget = new Vector3(side*(support ? .32 : spread)+normal.x*(extended?.24:.17)+lean.x*.76,
      (support ? 1.24 : height+heightAdjust+top.y*(extended?.08*(1-reach):.14)+lean.y*.68+reach*.12)-crouch,
      (support ? .27 : depth+top.z*.05+lean.z*(extended?1.06:.60)+(oneHanded ? swing : swing*.35)+reach*.045))
    if (previous) wristTarget.lerp(new Vector3().copy(previous[index].wrist),1-blend)
    const {wrist,elbow} = solveArmReach(shoulder,wristTarget.sub(shoulder),side,volleyballBody.links)
    const center = wrist.clone().addScaledVector(top,handCenter)
    return {hand:side<0?'right':'left',shoulder,elbow,wrist,center,rotation:{x:grip.x,y:grip.y,z:grip.z,w:grip.w}}
  }
  return [arm(-1,0),arm(1,1)]
}

export function volleyballPlatform(kind: VolleyballHit, hands: [ArmPose,ArmPose], dominant: 'right'|'left', highReach=0) {
  const [left,right] = hands
  if (overhead(kind) || kind === 'underhand') {
    const hand = hands[dominant === 'right' ? 0 : 1]
    const a=new Vector3().copy(hand.wrist), b=new Vector3().copy(hand.center)
    if (kind==='spike'||kind==='tip'||kind==='jumpServe') {
      const pivot=a.clone()
      b.sub(a).multiplyScalar(2.1+highReach*.18).add(a)
      a.lerp(new Vector3().copy(hand.center),highReach*.62)
      return {a,b,pivot,radius:.123-highReach*.014}
    }
    return {a,b,radius:.123}
  }
  const capPoint = (hand: ArmPose) => new Vector3().copy(hand.center).lerp(new Vector3().copy(hand.elbow),kind === 'receive' ? .26 : 0)
  return {a:capPoint(left),b:capPoint(right),radius:kind === 'receive' ? .152 : .105}
}

export function volleyballGesture(sample: ArmInput) {
  const normal = new Vector3(0,0,1).applyQuaternion(volleyballPhone(sample))
  const acceleration = new Vector3().copy(sample.acceleration)
  const omega = new Vector3().copy(sample.omega).applyQuaternion(new Quaternion().copy(sample.q))
  const angular = omega.length(), linear = acceleration.length()
  const lift = acceleration.y
  return {normal,acceleration,omega,angular,linear,
    windup:acceleration.z < -2.2 || lift>4 && acceleration.z<lift*.90,
    forwardStrike:normal.z>.48 && acceleration.z>Math.max(3,Math.max(0,lift)*.92,Math.abs(acceleration.x)*.34),
    lift:normal.y>.68 && lift>4.5 && lift>Math.hypot(acceleration.x,acceleration.z)*.90,
    attack:normal.z>.62 && acceleration.z>1.0 && (lift< -1.85 || omega.x>4.5 ||
      normal.y<.50 && acceleration.z>Math.max(8,lift*1.3)),
    forward:acceleration.z>Math.max(2.25,Math.abs(acceleration.x)*.46,lift*.75),
    push:linear>3.1 || angular>2.8,
  }
}

export function volleyballIntent(gesture:ReturnType<typeof volleyballGesture>, relativeHeight:number):VolleyballHit {
  if (gesture.attack) return gesture.angular+gesture.linear*.25>6.1 ? 'spike' : 'tip'
  return relativeHeight>1.45 ? 'set' : 'receive'
}
