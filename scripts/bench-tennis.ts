import { overheadPose } from '../tests/overheadPose'
import { performance } from 'node:perf_hooks'
import type { GameConfig } from '../src/core/types'
import { createGame } from '../src/games/tennis'
import type { MotionPose } from '../src/motion/types'

// Run with npm exec vite-node -- scripts/bench-tennis.ts. This times console
// CPU work only. The real radio, sensor, GPU and display are outside this loop.
const config: GameConfig = {
  sport: 'tennis', mode: 'quick', difficulty: 'normal', doubles: false,
  players: ['A', 'B'].map(id => ({ id, name: id, color: '#ffffff' })),
}
const hz = 60
const samples: number[] = []
let verifiedReturns = 0
function pose(time: number, angle: number, angularSpeed: number): MotionPose {
  return {
    time, epoch: 0, hand: 'right',
    q: { x: 0, y: 0, z: Math.sin(angle / 2), w: Math.cos(angle / 2) },
    omega: { x: 0, y: 0, z: angularSpeed }, acceleration: { x: 0, y: 0, z: 0 },
  }
}
for (let run = 0; run < 150; run++) {
  const game = createGame(config)
  let onset = Infinity, second = .65, returned = false
  for (let frame = 0; frame < 192; frame++) {
    const t = frame / hz
    const reply = .65 - .8 * Math.min(1, Math.max(0, (t - onset) / .16))
    const a = {...pose(1000 * t, 0, 0), q:overheadPose(t)}
    const b = pose(1000 * t, reply, (reply - second) * hz)
    const start = performance.now()
    game.track!(0, a, a.time)
    game.track!(1, b, b.time)
    game.step(frame ? 1 / hz : 0, a.time)
    if (frame === 30) game.act(0, { kind: 'toss', power: 0, spin: 0, aim: 0 })
    const state = game.frame()
    const elapsed = performance.now() - start
    if (run >= 30) samples.push(elapsed)
    if (state.tennis?.impact?.player === 1) returned = true
    if (!Number.isFinite(onset) && state.status.en === 'Swing now!') onset = t + .10
    second = reply
  }
  if (run >= 30 && returned) verifiedReturns++
}
samples.sort((a, b) => a - b)
const quantile = (k: number) => Number(samples[Math.floor(samples.length * k)].toFixed(3))
console.log(JSON.stringify({ frames: samples.length, verifiedReturns, p50Ms: quantile(.50),
  p95Ms: quantile(.95), p99Ms: quantile(.99) }))
