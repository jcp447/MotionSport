import { Quaternion, Vector3 } from 'three'
import { solveArmReach, type ArmInput } from './arm'
import { flatPhone, stringsToPhone } from './grip'
import type { ArmPose } from './types'
import { volleyballTuning, type VolleyballDivePose, type VolleyballHit } from '../core/volleyball'

const targets: Record<VolleyballHit | 'ready', [number, number, number]> = {
  ready: [.31,1.14,.36], receive: [.094,1.01,.53], set: [.16,1.86,.33],
  block: [.23,2.14,.27], spike: [.24,2.13,.37], tip: [.20,2.06,.35],
  underhand: [.19,.97,.47], overhand: [.19,1.84,.40], jumpServe: [.23,2.13,.40], float: [.19,1.84,.40],
}
const cap = (v: number, min: number, max: number) => Math.min(max,Math.max(min,v))
export const overhead = (kind: VolleyballHit) => ['spike','tip','overhand','jumpServe','float'].includes(kind)
const handCenter = .048*volleyballTuning.handScale
const hipAxis = new Vector3(1,0,0)
const stature=1.92
const links=[.365,.335] as const
const wristToFingertip=stature*.102
// Scale adult proportions to the existing avatar's crown and floating hand mesh.
export const volleyballBody = {
  stature, shoulderHeight:stature*.819, shoulderHalfWidth:.238, links, wristToFingertip,
  maxPalmReach:links[0]+links[1]-.008+wristToFingertip, contactHeight:2.22,
  shoulderLift:.038, shoulderForward:.054,
}
export interface VolleyballArmSwing {
  extension: number
  forwardReach: number
  lateralReach: number
  windupDepth: number
  windupHeight: number
  guide?: Vector3
  exact?: boolean
  finish?: { from:Vector3; down:number; recover:number; lean:number }
}
export function volleyballFingertip(hand:ArmPose,target=new Vector3()) {
  return target.copy(hand.center).sub(hand.wrist).multiplyScalar(wristToFingertip/handCenter).add(hand.wrist)
}

/** Undo the tennis grip offset to recover the actual outward normal of the calibrated screen. */
export function volleyballPhone(sample: ArmInput) {
  return new Quaternion().copy(sample.q).multiply(stringsToPhone(sample.hand).invert()).normalize()
}

export function volleyballBlockGrip(sample?:ArmInput, pitch=-.12, aim=0) {
  const forward=new Vector3(0,0,1)
  const face=sample ? forward.clone().applyQuaternion(volleyballPhone(sample)) : new Vector3(aim,pitch,1)
  // Both palms stay within a blocking stance. The phone tilts the platform
  // without allowing the athlete to twist their wrists behind the net.
  face.set(cap(face.x,-.67,.67),cap(face.y,-.68,.56),Math.max(.58,face.z)).normalize()
  return new Quaternion().setFromUnitVectors(forward,face)
}

// A phone measures wrist attitude, including roll during pronation. Its top
// edge is not a measurement of the fingers' direction. Preserve the palm's
// measured normal and infer its long axis from the extended forearm.
function attackPalm(grip:Quaternion, screenNormal:Vector3, top:Vector3, wrist:Vector3, elbow:Vector3, extension:number) {
  const axis=wrist.clone().sub(elbow).normalize()
  axis.addScaledVector(screenNormal,-axis.dot(screenNormal))
  const projection=axis.length()
  if (projection<.001) return grip
  axis.divideScalar(projection)
  const roll=Math.atan2(new Vector3().crossVectors(top,axis).dot(screenNormal),top.dot(axis))
  return grip.clone().premultiply(new Quaternion().setFromAxisAngle(screenNormal,roll*cap(projection/.24,0,1)*extension))
}

/** A bounded two-arm reach. Both visual palms and contact surfaces use this solution. */
export function volleyballHands(kind: VolleyballHit | 'ready', crouch: number, sample?: ArmInput,
  swing = 0, heightAdjust = 0, previous?: [ArmPose,ArmPose], blend = 1, highReach = 0,
  followThrough = 0, attack?:VolleyballArmSwing, blockGrip?:Quaternion, dive?:VolleyballDivePose): [ArmPose,ArmPose] {
  const attacking=kind==='spike'||kind==='tip'||kind==='jumpServe'
  const raised=kind==='block'||attacking
  const grip = kind==='block' ? blockGrip??volleyballBlockGrip(sample) :
    sample ? volleyballPhone(sample) : raised ? new Quaternion() : flatPhone.clone()
  const normal = new Vector3(0,0,1).applyQuaternion(grip)
  const top = new Vector3(0,1,0).applyQuaternion(grip)
  const lean = new Vector3().copy(sample?.displacement ?? {x:0,y:0,z:0})
  const [spread,height,depth] = targets[kind]
  const oneHanded = kind !== 'ready' && (overhead(kind) || kind === 'underhand')
  const dominant = sample?.hand === 'left' ? 1 : -1
  const arm = (side: number, index: number): ArmPose => {
    const support = oneHanded && side !== dominant
    const extended=attacking && !support
    const reach=extended ? highReach : 0
    const freeReach=kind==='ready' && side===dominant ? cap((lean.length()-.025)/.141,0,1) : 0
    // The trunk sits lower in passing and low serving stances. Keep
    // that shoulder origin while solving with the same arm lengths.
    const shoulderHeight=attacking ? volleyballBody.shoulderHeight : 1.39+(volleyballBody.shoulderHeight-1.39)*freeReach
    const shoulder = new Vector3(side*volleyballBody.shoulderHalfWidth,
      shoulderHeight-crouch+reach*volleyballBody.shoulderLift,
      .005+reach*volleyballBody.shoulderForward)
    const bodyLean=dive?.lean??attack?.finish?.lean
    if (bodyLean) {
      const hip=.763-crouch
      shoulder.y-=hip
      shoulder.applyAxisAngle(hipAxis,bodyLean)
      shoulder.y+=hip+(dive?.lift??0)
    }
    const wristTarget = new Vector3(side*(support ? .32 : spread)+normal.x*(extended?.24:.17)+lean.x*.76,
      (support ? 1.24 : height+heightAdjust+top.y*.14+lean.y*.68)-crouch,
      (support ? .27 : depth+top.z*.05+lean.z*.60+(oneHanded ? swing : swing*.35)))
    if (extended) {
      // The torso-relative shoulder stays fixed except for a small scapular
      // lift/protraction. The wrist rises behind the head, extends past it
      // and then comes down through the swing on the same pair of bones.
      wristTarget.set(shoulder.x+normal.x*.105+lean.x*.92,
        shoulder.y+.52+reach*.23+heightAdjust+lean.y*.32-followThrough*.46,
        .37+swing+lean.z*.77+followThrough*.15)
      if (attack) {
        const {extension,forwardReach,lateralReach,windupDepth,windupHeight}=attack
        const back=new Vector3(shoulder.x+side*.065,shoulder.y+windupHeight,windupDepth)
        wristTarget.set(shoulder.x+lateralReach+normal.x*.075,
          shoulder.y+.52+reach*.23+heightAdjust-followThrough*.46,
          forwardReach+followThrough*.09)
        // The game supplies the shoulder-relative arc. A bounded IMU offset
        // still moves the hand without treating acceleration as a position.
        wristTarget.lerp(back,1-extension)
        if (attack.guide) wristTarget.copy(attack.guide).lerp(back,1-extension)
        const sensorWeight=attack.guide ? (1-extension)*.32 : 1
        wristTarget.x+=lean.x*.42*sensorWeight
        wristTarget.y+=lean.y*.27*sensorWeight
        wristTarget.z+=lean.z*.29*sensorWeight
        if (attack.finish) {
          const {from,down,recover}=attack.finish
          const nearKnee=new Vector3(side*.06,.45,.43)
          wristTarget.copy(from).lerp(nearKnee,down).lerp(new Vector3(side*targets.ready[0],targets.ready[1],targets.ready[2]),recover)
        }
      }
    } else if (freeReach) {
      wristTarget.lerp(lean.clone().setLength(volleyballBody.links[0]+volleyballBody.links[1]).add(shoulder),freeReach)
    }
    if (dive) {
      wristTarget.lerp(new Vector3(side*.115+normal.x*.09,.24+dive.lift+normal.y*.12,
        shoulder.z+.64+lean.z*.21),dive.extension)
    }
    if (previous && !(extended && attack?.exact)) wristTarget.lerp(new Vector3().copy(previous[index].wrist),1-blend)
    const {wrist,elbow} = solveArmReach(shoulder,wristTarget.sub(shoulder),side,volleyballBody.links)
    const rotation=extended || freeReach ? attackPalm(grip,normal,top,wrist,elbow,extended?.67+.33*reach:freeReach) : grip
    const center = new Vector3(0,handCenter,0).applyQuaternion(rotation).add(wrist)
    return {hand:side<0?'right':'left',shoulder,elbow,wrist,center,rotation}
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
  const forwardStrike=normal.z>.31 && acceleration.z>Math.max(2.6,Math.max(0,lift)*.92,Math.abs(acceleration.x)*.29)
  // Resolve the swing in athlete space. Twisting the screen into landscape
  // changes its long edge but cannot turn a backswing into a forward strike.
  const faceDepth=Math.hypot(normal.x,normal.z)||1
  const flex=Math.abs(omega.x*normal.z-omega.z*normal.x)/faceDepth
  const airStrike=forwardStrike || normal.z>.12 && lift< -2.35 &&
    acceleration.z>Math.max(1.7,Math.abs(acceleration.x)*.25) && (flex>1.65 || lift< -4.8)
  return {normal,acceleration,omega,angular,linear,
    windup:acceleration.z < -2.2 || lift>4 && acceleration.z<lift*.90,
    forwardStrike,airStrike,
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
