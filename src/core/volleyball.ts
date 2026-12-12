import type { TennisNetRipple } from './tennisEvents'
import type { Vec3 } from '../motion/types'

export const beachCourt = {
  width: 4.4, depth: 8.8, net: 2.24, meshBottom: 1.24, post: 5.115, radius: .223, mass: .27, antenna: .8,
  standOffset: 10.1, standEnd: 16.8,
} as const
export const volleyballTuning = {
  ballSpeed: .9,
  receptionWindow: .29,
  jumpBuffer: .36,
  handScale: 1.40,
  attackSetback: .30, // Preferred extra distance behind the set, in court metres.
  jumpHeight: { attack: 1.48, block: 1.10, serve: 1.42, normal: .78 },
} as const
export function volleyballImpactPulse(impulse: number) {
  return impulse<1.1 ? 10 : impulse<2.6 ? 14 : impulse<4.4 ? 19 : impulse<6.2 ? 24 : 28
}
const {standOffset,standEnd}=beachCourt
export const beachStands = [
  [[standOffset,-standEnd],[standOffset,standEnd]],
  [[-standOffset,standEnd],[-standOffset,-standEnd]],
] as const

export type VolleyballHit = 'underhand' | 'overhand' | 'float' | 'jumpServe' | 'receive' | 'set' | 'spike' | 'tip' | 'block'
export type VolleyballRole = 'waiting' | 'receive' | 'set' | 'attack' | 'block' | 'serve'
export type VolleyballGesture = 'lift' | 'push' | 'attack' | 'forward'
export type VolleyballJump = keyof typeof volleyballTuning.jumpHeight
export type VolleyballSwingPhase = 'toss' | 'takeoff' | 'preparation' | 'forward' | 'contact' | 'followThrough' | 'landing'
export interface VolleyballDivePose {
  yaw: number
  lean: number
  extension: number
  lift: number
  sliding: boolean
}
export interface VolleyballArmDiagnostic {
  shoulder: Vec3
  wrist: Vec3
  palm: Vec3
  fingertips: Vec3
  reach: number
  horizontalReach: number
  heightAboveHead: number
  jumpHeight: number
}
export interface VolleyballAttackDiagnostic {
  origin: Vec3
  trace: { palm: Vec3; active: boolean }[]
  normal: Vec3
  incoming: Vec3
  intercept?: Vec3
  activeAt?: number
  ignoredPreparation: number
  ignoredBackOrEdge: number
  ignoredOverlap: number
}
export interface VolleyballDiagnostic {
  player: number
  human: boolean
  role: VolleyballRole
  state: 'ground' | 'loading' | 'airborne' | 'landing' | 'diving' | 'sliding' | 'rising'
  gesture?: { input: VolleyballGesture; interpreted?: VolleyballHit; result: 'accepted' | 'buffered' | 'rejected'; reason?: 'outOfReach' | 'noContact' | 'stale' | 'preparation' | 'notForward' | 'early' | 'forward' }
  jump?: { pressedAt: number; kind?: VolleyballJump; result: 'accepted' | 'buffered' | 'rejected' }
  jumpPeak: number
  handAboveNet: number
  swingPhase?: VolleyballSwingPhase
  phoneSpeed: number
  shoulders?: [Vec3,Vec3]
  handsRelativeToBall?: [Vec3,Vec3]
  arm?: VolleyballArmDiagnostic
  attack?: VolleyballAttackDiagnostic
  peakFingertip?: number
  maxHandReach: number
  surface?: { a: Vec3; b: Vec3; radius: number; gap: number; active: boolean; allowance: number }
  missedJumps: number
  duplicates: number
}
export const isPoseSport = (sport: string | null) => sport === 'tennis' || sport === 'volleyball'
export function volleyballSlot(human: number, together = false) {
  return together ? [0,2,1,3][human] : human
}
export interface VolleyballFrame {
  inPlay: boolean
  server: number
  touches: number
  winner?: 0 | 1
  target: number
  out?: { kind: 'out'; at: Vec3 }
  fade: number
  expected?: VolleyballHit
  impact?: {
    kind: VolleyballHit; player: number; at: Vec3; center: Vec3; normal: Vec3; outgoing: Vec3;
    measuredOutgoing?: Vec3;
    rawSpeed: number; limitedSpeed: number; normalImpulse: Vec3; tangentialImpulse: Vec3; spinChange: Vec3;
    assistance: number; reach: number; pulse: number; impulse: number
    arm: VolleyballArmDiagnostic
  }
  netRipple?: TennisNetRipple
  velocity: Vec3
  spin: Vec3
  magnus: Vec3
  trajectory: Vec3[]
  diagnostics: VolleyballDiagnostic[]
}
