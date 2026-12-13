import type { Appearance } from '../characters/profile'
import type { MotionPose, Vec3 } from '../motion/types'

const halfWidth = .75, gutterWidth = .30, dividerWidth = .09
export const bowlingLane = {
  halfWidth, headPin: -9.29, foulLine: 9.02, release: 8.90, approachStart: 11.19,
  ballRadius: .136, deckEnd: -10.52, pitEnd: -12.45, pitDepth: .54,
  gutterDepth: .222, gutterWidth, dividerWidth, spacing: 2*(halfWidth+gutterWidth)+dividerWidth, apronEnd: 14.2,
  pinSpacing: .322, pinRowDepth: .279,
  maxOffset: .56, maxYaw: .072, guideLength: 8.65,
} as const

export const bowlingPinProfile = [
  [0, .034], [.009, .039], [.026, .046], [.054, .057], [.080, .065],
  [.107, .070], [.131, .071], [.156, .068], [.184, .061], [.209, .050],
  [.234, .037], [.256, .027], [.277, .022], [.302, .021], [.316, .022],
  [.333, .027], [.352, .034], [.374, .036], [.394, .032], [.409, .024], [.419, .013], [.423, 0],
] as const
export const bowlingPinBands = [[.272,.285],[.294,.307]] as const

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
  resetFade: number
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
