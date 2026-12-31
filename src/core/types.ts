import type { Appearance } from "../characters/profile";
import type { ArmPose, MotionPose, Quat, TennisTelemetry, Vec3 } from "../motion/types";
import type { TennisEvent, TennisExpression } from "./tennisEvents";

import type { BowlingFrame, BowlingSoundEvent } from "./bowling";
import type { VolleyballDivePose, VolleyballFrame } from "./volleyball";

export type SportId =
  | "tennis"
  | "bowling"
  | "golf"
  | "sword"
  | "boxing"
  | "baseball"
  | "pingpong"
  | "badminton"
  | "volleyball";
export type Lang = "es" | "en";
export type LocalText = { es: string; en: string };
export type Difficulty = "easy" | "normal" | "hard";
export type Mode = "quick" | "training" | "tournament";
export type AvatarStyle = "man" | "woman";
export interface Player {
  id: string;
  name: string;
  color: string;
  avatar?: AvatarStyle;
  character?: Appearance;
}
export interface GameConfig {
  body?: import("../motion/body").BodyFusion;
  sport: SportId;
  players: Player[];
  difficulty: Difficulty;
  mode: Mode;
  doubles: boolean;
  tennisGames?: number;
  baseballRules?: "arcade" | "regular";
  baseballInnings?: 1 | 3 | 5 | 9;
  volleyballPoints?: 5 | 10 | 15 | 21;
  volleyballTogether?: boolean;
  bowlingCpu?: number;
}
export interface Action {
  kind: string;
  power: number;
  aim: number;
  spin: number;
  loft?: number;
}
export interface Entity {
  clubAngle?:number;
  gloves?: Vec3[];
  sword?: { lift?:number; hand:number; rotation:Quat; guarding:boolean };
  boxing?: { pivot:Vec3; rotation:Quat; nod:number; twist:number; champion:boolean; ghost:boolean;
    arms:{shoulder:Vec3;elbow:Vec3;wrist:Vec3;rotation:Quat}[] };
  fall?: number;
  body?: import("../motion/body").BodyPose;
  id: string;
  kind: "ball" | "player" | "pin" | "shuttle" | "target" | "flag";
  x: number;
  y: number;
  z: number;
  yaw?: number;
  tilt?: number;
  rotation?: { x: number; y: number; z: number; w: number };
  color?: string;
  avatar?: AvatarStyle;
  character?: Appearance;
  action?: string;
  arm?: ArmPose;
  hands?: [ArmPose, ArmPose];
  crouch?: number;
  bowlingLean?: number;
  volleyballFollowThrough?: number;
  volleyballDive?: VolleyballDivePose;
  airborne?: boolean;
  faceKey?: string;
  expression?: TennisExpression;
  /** World-space centre of the mitt pocket, including the player's motion. */
  baseballGlove?: Vec3;
  baseballBat?: { turn?: number; position: Vec3; rotation: Quat };
}
export interface GameFrame {
  entities: Entity[];
  scores: { label: string; value: string; character?: Appearance }[];
  status: LocalText;
  hint: LocalText;
  activePlayer: number;
  finished: boolean;
  winner?: number;
  view?: "address" | "putt" | "flight" | "bat" | "field" | "pitcher" | "home-run" | "approach" | "deck";
  golf?: {armed:boolean;power:number;wind:number;bearing:number;angle:number;club:LocalText;card:number[][]};
  table?: {serving:boolean;point:boolean;rally:number};
  ringside?: {hp:number;stamina:number;falls:number;points:number;hits:number}[];
  fight?: {duel?:{radius:number;danger:boolean[];falling:number[];splashes:{x:number;z:number;age:number}[]};
    gestures?:import('../games/boxingIntent').PunchReading[];
    sparks?:RingImpact[];wins?:number[]; round:number; seconds:number; down?:number; count:number; notice?:LocalText;
    trails:{position:Vec3;age:number;strength:number}[][]; impact?:RingImpact };
  event?: { player?:number; cue?:string; call?:string; id: number; kind: "hit" | "score" | "win" | "miss" };
  tennis?: TennisTelemetry;
  volleyball?: VolleyballFrame;
  bowling?: BowlingFrame;
  baseball?: BaseballFrame;
}
export interface BaseballFrame {
  advances?: {from:number;to:number}[];
  retired?: string[];
  diamond?: boolean;
  runsShown?: number;
  possession?: string;
  trail?: Vec3[];
  call?: {es:string;en:string};
  battingOrder?: number;
  rbi?: number;
  automaticRunner?: number;
  elapsed?: number;
  resetFade?: number;
  pitchSpeed?: number;
  phase: 'ready' | 'pitch' | 'flight' | 'field' | 'throw' | 'tag' | 'home-run' | 'dead';
  pitchType?: 'fastball' | 'curve' | 'screwball' | 'splitter';
  result?: 'strike' | 'foul' | 'ball' | 'walk' | 'out' | 'doublePlay' | 'single' | 'double' | 'triple' | 'homeRun' | 'grandSlam' | 'sacrifice';
  safeBase?: number;
  scoreboard?: {
    inning: number;
    half: 'top' | 'bottom';
    outs: number;
    strikes: number;
    balls: number;
    bases: [boolean, boolean, boolean];
  };
  contact?: {
    at: Vec3;
    speed: number;
    quality: number;
    launchAngle: number;
    bearing: number;
    spin: Vec3;
    assisted: boolean;
    relativeSpeed?: number;
    normalImpulse?: Vec3;
    tangentialImpulse?: Vec3;
    outgoing?: Vec3;
  };
  diagnostics?: {
    pitch?: { reason?:string; stage: 'ready' | 'windup' | 'released'; aim: number; loft: number; power: number; spin: number; plate?: Vec3 };
    sensor?: { orientation: Quat; acceleration: Vec3; angularVelocity: Vec3 };
    bat?: { start: Vec3; end: Vec3; speed: number; sweetSpot: Vec3 };
    ball?: { position: Vec3; velocity: Vec3; magnus?: Vec3; predictedContact?: Vec3; trajectory?: Vec3[] };
    lastMiss?: 'not-tracked' | 'stale-pose' | 'not-swinging' | 'out-of-reach' | 'early' | 'late';
  };
}
export type BaseballSound = {
  kind: 'swing' | 'glove' | 'dirt' | 'grass' | 'wall' | 'step' | 'slide' | 'crowd';
  strength: number;
};
export type RingImpact={position:Vec3;age:number;strength:number;blocked:boolean;attacker:number}
export interface RingSound {
  cue: 'whiff'|'splash'|'clash'|'bell'|'punch'|'guard'|'air'|'step'|'down'|'crowd'|'count'|'win';
  strength:number; call?:string; player?:number;
}
export interface GameEngine {
  drainRingSounds?(): RingSound[];
  step(dt: number, nowMs?: number): void;
  act(playerIndex: number, action: Action): void;
  track?(playerIndex: number, pose: MotionPose | null, receivedMs: number): void;
  drainTennisEvents?(): TennisEvent[];
  drainCourtEvents?(): TennisEvent[];
  drainBowlingSounds?(): BowlingSoundEvent[];
  drainVolleyballContacts?(): { player: number; pulse: number }[];
  drainBaseballContacts?(): { player: number; pulse: number }[];
  drainBaseballSounds?(): BaseballSound[];
  frame(diagnostics?: boolean): GameFrame;
  dispose?(): void;
}
