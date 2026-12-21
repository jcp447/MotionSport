// Convert an explicitly exported first-player rehearsal to editable poses.
// Missing coordinates stay null so the author must review occluded joints.
import { readFileSync } from 'node:fs'
const { song, moves, samples } = JSON.parse(readFileSync(process.argv[2], 'utf8'))
const poses = {},
  phrases = {}
moves.forEach(({ end, special, tolerance }, i) => {
  const candidates = samples.filter((s) => Math.abs(s.time - end) < tolerance)
  const key = song.id + '_' + i
  poses[key] = Array.from({ length: 10 }, (_, j) => {
    const values = candidates
      .map((s) => s.pose[j])
      .filter(Number.isFinite)
      .sort((a, b) => a - b)
    return values.length ? Number(values[Math.floor(values.length / 2)].toFixed(3)) : null
  })
  const phrase = song.id + 'Bar' + Math.floor(i / 8)
  phrases[phrase] = ((phrases[phrase] ?? '') + ' ' + key + (special ? '!' : '')).trim()
})
console.log(JSON.stringify({ poses, phrases, sections: Object.keys(phrases).join(' ') }, null, 2))
