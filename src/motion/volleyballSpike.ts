import { Vector3 } from 'three'
import { beachCourt } from '../core/volleyball'
import type { Vec3 } from './types'
import { volleyballBody } from './volleyballHands'

// Two fifths of the ball measured as vertical height, not surface area.
export const spikeTop = beachCourt.radius*.20
export const spikeWindow = .305
export const spikeWristCorrection = .17
export const spikeArcTime = (effort:number) => .111-Math.min(1,effort/16)*.035
export const smoothSpike = (t:number) => {
  const x=Math.max(0,Math.min(1,t))
  return x*x*(3-2*x)
}

const palmDepth=.065
const wristLimit=volleyballBody.links[0]+volleyballBody.links[1]-.008

/** Find a point on the skin and a palm on the same radial line, in athlete
 * space. The face is still the measured face. The search can move the wrist
 * within the IK envelope, and never moves the ball or chooses a landing spot. */
export function upperSpikeTarget(center:Vec3, shoulder:Vec3, face:Vec3, desiredHeight=.22) {
  const dx=Math.max(-.55,Math.min(.55,(shoulder.x-center.x)*1.6-face.x*.24))
  for (const height of [.52,.60,.46,.68,.32,.22]) {
    if (height<desiredHeight) continue
    const length=Math.sqrt(1-height*height)
    for (const offset of [dx,dx>0 ? .55 : -.55,0]) {
      const outward=new Vector3(offset*length,height,-Math.sqrt(1-offset*offset)*length)
      if (-outward.dot(face)<.25) continue
      const wrist=new Vector3().copy(center).addScaledVector(outward,beachCourt.radius+palmDepth)
      // The hit pad is over the base of the palm, just in front of the wrist.
      wrist.y-=.078
      if (wrist.distanceTo(shoulder)<=wristLimit) {
        return {wrist,outward}
      }
    }
  }
}

export function spikeShoulder(hand:'right'|'left',crouch:number,high:number) {
  return new Vector3((hand==='right'?-1:1)*volleyballBody.shoulderHalfWidth,
    volleyballBody.shoulderHeight-crouch+high*volleyballBody.shoulderLift,
    .005+high*volleyballBody.shoulderForward)
}
