import type { Appearance } from "../characters/profile";
import type { ArmPose, MotionPose, TennisTelemetry } from "../motion/types";
import type { TennisEvent, TennisExpression } from "./tennisEvents";

import type { BowlingFrame, BowlingSoundEvent } from "./bowling";
import type { VolleyballDivePose, VolleyballFrame } from "./volleyball";

export type SportId =
  | "tennis"
  | "bowling"
  | "golf"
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
  sport: SportId;
  players: Player[];
  difficulty: Difficulty;
  mode: Mode;
  doubles: boolean;
  tennisGames?: number;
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
}
export interface GameFrame {
  entities: Entity[];
  scores: { label: string; value: string; character?: Appearance }[];
  status: LocalText;
  hint: LocalText;
  activePlayer: number;
  finished: boolean;
  winner?: number;
  view?: "address" | "putt" | "flight" | "bat" | "field" | "approach" | "deck";
  event?: { id: number; kind: "hit" | "score" | "win" | "miss" };
  tennis?: TennisTelemetry;
  volleyball?: VolleyballFrame;
  bowling?: BowlingFrame;
}
export interface GameEngine {
  step(dt: number, nowMs?: number): void;
  act(playerIndex: number, action: Action): void;
  track?(playerIndex: number, pose: MotionPose | null, receivedMs: number): void;
  drainTennisEvents?(): TennisEvent[];
  drainCourtEvents?(): TennisEvent[];
  drainBowlingSounds?(): BowlingSoundEvent[];
  drainVolleyballContacts?(): { player: number; pulse: number }[];
  frame(diagnostics?: boolean): GameFrame;
  dispose?(): void;
}
