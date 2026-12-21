import sheet from './score.json'
export const songs = sheet.songs
export type Song = (typeof songs)[number]
export type Mode = 'camera' | 'phone' | 'hybrid'
export const url = (s: Song) => import.meta.env.BASE_URL + 'dance/' + s.id + '.mp3'
export const duration = (s: Song) => (s.beats * 60) / s.bpm
// Mirror view. Outward X for each wrist, up Y, then lateral step, bend,
// torso yaw, side bend and two foot lifts. Distances in avatar metres.
export const home = sheet.poses.home
export function mirror([r, y, l, h, x, b, a, z, k, j]: number[]) {
  return [l, h, r, y, -x, b, -a, -z, j, k]
}
export function chart(song: Song, level: number) {
  const tokens = song.sections
    .split(' ')
    .flatMap((s) => sheet.phrases[s as keyof typeof sheet.phrases].split(' '))
  const stride = level === 0 ? 2 : 1,
    beat = 60 / song.bpm
  let last = 'home'
  return tokens.flatMap((token, i) => {
    if ((i + 1) % stride) return []
    if (stride === 2 && !token.endsWith('!') && i % 8 !== 5) token = tokens[i - 1]
    if (i > 0 && token.replace('!', '') === last) token = tokens[i - 1] !== last ? tokens[i - 1] : 'home'
    last = token.replace('!', '')
    const name = token.replace(/[-!]/g, '') as keyof typeof sheet.poses
    const base = sheet.poses[name]
    const pose = token.startsWith('-') ? mirror(base) : base
    const start = (3 + i - stride + 1) * beat
    const special = token.endsWith('!')
    const move = {
      name,
      pose,
      start,
      end: start + stride * beat,
      special,
      tolerance: Math.min(stride * beat * 0.46, [0.32, 0.23, 0.175, 0.13][level]),
      weights: [
        1,
        1,
        1,
        1,
        Math.abs(pose[4]) > 0.1 ? 1 : 0.4,
        1,
        Math.abs(pose[6]) > 0.5 ? 1.5 : 0.6,
        0.5,
        pose[8] ? 1.3 : 0.4,
        pose[9] ? 1.3 : 0.4,
      ],
    }
    if (level === 3 && i % 8 === 6)
      return [
        {
          ...move,
          start,
          end: start + 0.5 * beat,
          pose: sheet.poses.frame,
          name: 'frame' as const,
          special: false,
          tolerance: 0.098,
        },
        { ...move, start: start + 0.5 * beat, tolerance: 0.098 },
      ]
    return [move]
  })
}
export type Move = ReturnType<typeof chart>[number]
export function poseAt(moves: Move[], t: number) {
  const i = moves.findIndex((m) => m.end >= t)
  if (i < 0) return moves[moves.length - 1].pose
  const m = moves[i],
    prev = moves[i - 1]?.pose ?? home
  const f = Math.max(0, Math.min(1, (t - m.start) / (m.end - m.start)))
  const u = f * f * (3 - 2 * f)
  return prev.map((v, j) => v + (m.pose[j] - v) * u)
}
