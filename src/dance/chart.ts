import sheet from './score.json'
import { frame, features, hook } from './capture'
export const songs = sheet.songs
export type Song = (typeof songs)[number]
export type Mode = 'camera' | 'phone' | 'hybrid'
export const url = (s: Song) => import.meta.env.BASE_URL + 'dance/' + s.id + '.mp3'
export const duration = (s: Song) => (s.beats * 60) / s.bpm
export const home = [0.18, -0.51, 0.18, -0.51, 0, 0, 0, 0, 0, 0]
export function chart(song: Song, level: number, role = 0) {
  const parts = song.sections.split(' '),
    beat = 60 / song.bpm
  const at = (t: number) => frame(parts, t / beat, role)
  const moves: Move[] = []
  let start = 3 * beat
  function add(b: number, special: boolean) {
    const end = b * beat,
      target = features(at(end)),
      from = features(at(start))
    const pose = target.slice(0, 10)
    const weights = target.map(
      (v, j) => (j < 4 ? 1 : j === 6 ? 0.85 : 0.52) + Math.min(0.45, Math.abs(v - from[j]) * 0.72),
    )
    moves.push({
      start,
      end,
      pose,
      weights,
      special,
      at,
      target,
      from,
      middle: features(at((start + end) / 2)),
      tolerance: Math.min((end - start) * 0.46, [0.32, 0.23, 0.175, 0.13][level]),
    })
    start = end
  }
  for (let i = 0; i < parts.length * 8; i++) {
    if (level === 0 && i % 2 === 0) continue
    if (level === 3 && i % 8 === 6) add(i + 3.5, false)
    add(i + 4, i % 8 === 7 || (hook(i + 4) && i % 8 === 3))
  }
  return moves
}
export type Move = {
  start: number
  end: number
  pose: number[]
  weights: number[]
  special: boolean
  at: (t: number) => ReturnType<typeof frame>
  target: number[]
  from: number[]
  middle: number[]
  tolerance: number
}
export function poseAt(moves: Move[], t: number) {
  return features(moves[0].at(t))
}
