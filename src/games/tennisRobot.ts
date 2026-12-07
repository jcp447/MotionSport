import { Quaternion, Vector3 } from 'three'
import { solveArm } from '../motion/arm'
import type { MotionPose } from '../motion/types'

const x = new Vector3(1,0,0), y = new Vector3(0,1,0), z = new Vector3(0,0,1)
const turn = (axis: Vector3, degrees: number) => new Quaternion().setFromAxisAngle(axis,degrees*Math.PI/180)
const quiet = {x:0,y:0,z:0}
const neutral = new Quaternion()
const clamp = (n: number) => Math.min(1,Math.max(0,n))
const smooth = (n: number) => n*n*(3-2*n)

export type RobotStroke = 'serve'|'flat'|'backhand'|'topspin'|'slice'|'lob'|'drop'|'volley'|'backVolley'|'smash'
export type RobotPlan = { kind: RobotStroke; impactAt: number; aim: number; tilt?: number }

function swing(kind: RobotStroke, t: number) {
  switch (kind) {
    case 'serve': return turn(x,7+344*t).multiply(turn(z,-52))
    case 'smash': return turn(x,35+340*t).multiply(turn(z,-52))
    case 'backhand': return turn(y,-3-120*t).multiply(turn(z,-125))
    case 'backVolley': return turn(y,-3-78*t).multiply(turn(z,-125))
    case 'drop': return turn(y,3+50*t).multiply(turn(x,-25))
    case 'lob': return turn(y,8+112*t).multiply(turn(x,-29)).multiply(turn(z,-142*t))
    case 'topspin': return turn(y,10+140*t).multiply(turn(z,-155*t))
    case 'slice': return turn(y,10+140*t).multiply(turn(z,150*t))
    case 'volley': return turn(y,8+96*t)
    default: return turn(y,8+150*t)
  }
}

export function robotPose(plan: RobotPlan | undefined, now: number): MotionPose {
  const offset = (now-(plan?.impactAt ?? now))/1000
  let q = neutral
  if (plan) {
    const t = Math.max(plan.kind === 'serve' ? -.13 : -.095,Math.min(.105,offset))
    q = turn(y,plan.aim).multiply(swing(plan.kind,t)).premultiply(turn(z,plan.tilt ?? 0))
    if (offset < t) q.slerp(neutral,1-smooth(clamp((offset+.37)/(.37+t))))
    if (offset > t) q.slerp(neutral,smooth(clamp((offset-t)/.26)))
  }
  return {q, time:now, epoch:0, hand:'right', omega:quiet, acceleration:quiet}
}

/** The planner predicts where the centre of the measured racket will be. */
export function robotReach(kind: RobotStroke, aim: number, tilt: number) {
  return solveArm(robotPose({kind,impactAt:0,aim,tilt},0)).center
}
