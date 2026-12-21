import { readPref, setPref } from '../core/storage'
import type { Mode } from './chart'
export type Result = { name: string; points: number; perfect: number; accuracy: number; stars: number }
export type Round = { at: number; title: string; id: string; mode: Mode; level: number; results: Result[] }
export const history = () => readPref<Round[]>('dance-history', [])
export const ranking = (results: Result[]) =>
  results.slice().sort((a, b) => b.points - a.points || b.accuracy - a.accuracy)
export function save(round: Round) {
  setPref('dance-history', [round, ...history()].slice(0, 250))
  for (const r of round.results) {
    const key = keyFor(round.id, round.mode, round.level, r.name)
    if (readPref(key, 0) < r.points) setPref(key, r.points)
  }
}
function keyFor(id: string, mode: Mode, level: number, name: string) {
  return 'dance-best-' + [id, mode, level, name.trim().toLowerCase()].join('/')
}
export const best = (id: string, mode: Mode, level: number, name: string) =>
  readPref(keyFor(id, mode, level, name), 0)
