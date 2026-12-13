import type { Appearance } from '../characters/profile'
import type { MotionPose, Vec3 } from '../motion/types'

export const bowlingLane = {
  halfWidth: .525, headPin: -9.29, foulLine: 9.02, release: 8.90,
  ballRadius: .1085, deckEnd: -10.52, pitEnd: -12.45, pitDepth: .48,
  gutterDepth: .18, gutterWidth: .244, dividerWidth: .080, spacing: 1.618, apronEnd: 14.2,
  maxOffset: .395, maxYaw: .062, guideLength: 8.65,
} as const

export const bowlingPinProfile = [
  [0, .027], [.018, .037], [.07, .055], [.12, .0605], [.17, .048],
  [.23, .022], [.275, .020], [.288, .025], [.322, .032], [.353, .030], [.380, .013],
] as const

export const bowlingAdjustments = ['bowl-shift', 'bowl-turn'] as const
export const bowlingActions = ['bowl-grip', 'bowl-cancel', ...bowlingAdjustments] as const
export type BowlingPhase = 'aim' | 'grip' | 'approach' | 'backswing' | 'forward' | 'rolling' | 'deck' | 'result' | 'reset' | 'finished'
export type BowlingCall = 'strike' | 'spare' | 'turkey' | 'gutter'
export type BowlingSound = 'step' | 'land' | 'ballPin' | 'pinPin' | 'pinFloor' | 'machine' | 'cheer' | 'gutter' | 'pitBall' | 'pitPin' | 'slide'
export type BowlingSoundEvent = { kind: BowlingSound; strength: number; at?: Vec3 }
export type BowlingImpact = { pair: string; force: number; at: number }
export interface BowlingFrame {
  phase: BowlingPhase
  player: string
  cpu: boolean
  turn: number
  inPlay: boolean
  guide?: { from: Vec3; to: Vec3 }
  players: { name: string; color: string; character?: Appearance; frames: string[][]; cumulative: (number | null)[]; total: number }[]
  call?: BowlingCall
  knocked: number
  setter: number
  rollSpeed: number
  rollingContact: number
  rollingSlip: number
  aim: { x:number; yaw:number; ghost:number }
  held: boolean
  debug?: {
    phone?: MotionPose
    offset: number
    yaw: number
    hand: Vec3
    trail: Vec3[]
    releaseAt?: number
    launch?: { power: number; aim: number; spin: number; loft: number; speed: number }
    velocity: Vec3
    angular: Vec3
    friction: number
    slip: number
    contacts: number
    pinEnergy: number
    ballMass: number
    ballInertia: Vec3
    pinMotion: { id:string; mass:number; inertia:Vec3; speed:number }[]
    peakPinSpeed: number
    impacts: BowlingImpact[]
    maximumPenetration: number
    floorPenetration: number
    maximumPinX: number
    inPit: number
  }
}
