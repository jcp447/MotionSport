import { makeOpponentPicker } from './courtRoster'
import type { Difficulty, Entity, GameConfig, GameFrame, LocalText, Player } from '../core/types'

export type Side = 0 | 1
export const opposite = (side: Side): Side => side === 0 ? 1 : 0
export const clamp = (n: number, low = 0, high = 1) => Math.min(high, Math.max(low, n))
export const words = (es: string, en: string): LocalText => ({ es, en })
export const sideSign = (side: Side) => side === 0 ? 1 : -1
export const skill = (difficulty: Difficulty) => ({ easy: 0.33, normal: 0.62, hard: 0.88 })[difficulty]
export type Slot = Player & { human: number; side: Side }

const pickRoster=makeOpponentPicker()
export function teams(config: GameConfig, four = false): Slot[] {
  const size = four ? 4 : 2
  const choices=pickRoster(config,size)
  return Array.from({ length: size }, (_, i) => {
    const player = config.players[i]
    return {
      ...(player ?? { ...choices[i-config.players.length], id: 'ai' + i }),
      human: player ? i : -1,
      side: (i % 2) as Side,
    }
  })
}
export function sideName(slots: Slot[], side: Side) {
  return slots.filter(p => p.side === side).map(p => p.name).join(' / ')
}
export function sideWinner(slots: Slot[], side: Side) {
  return slots.find(p => p.side === side && p.human >= 0)?.human ?? -1
}
export function avatar(id: string, slot: Player, x: number, z: number, action = ''): Entity {
  return { id, kind: 'player', color: slot.color, avatar:slot.avatar, character:slot.character, faceKey:slot.name, x, y: 0, z, yaw: z > 0 ? Math.PI : 0, action }
}
export class Events {
  current?: GameFrame['event']
  emit(kind: NonNullable<GameFrame['event']>['kind'], player?:number, cue?:string, call?:string) {
    this.current = { id: (this.current?.id ?? 0) + 1, kind, player, cue, call }
  }
}
