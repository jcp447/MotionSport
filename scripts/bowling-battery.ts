// Run with npx vite-node scripts/bowling-battery.ts > deliveries.csv
// Aim at a geometric target in an empty lane. Repeat the same delivery
// against the full rack without steering the ball during play.
import type { GameConfig } from '../src/core/types'
import { createGame } from '../src/games/bowling'
import { createLane, launchBall, rollOnLane, bowlingStep } from '../src/games/bowlingPhysics'
import R from '@dimforge/rapier3d-compat'
import { bowlingLane as L } from '../src/core/bowling'
async function main() {
  const config: GameConfig = {
    sport: 'bowling',
    players: [{ id: 'one', name: 'Sol', color: '#bdf458' }],
    mode: 'quick',
    difficulty: 'normal',
    doubles: false,
  }
  ;(await createGame(config)).dispose?.()
  // Estimate line at headpin in an empty lane, then replay unchanged against a full rack.
  function line(offset: number, power: number, aim: number, spin: number) {
    const world = new R.World({ x: 0, y: -9.81, z: 0 })
    world.timestep = bowlingStep
    world.numSolverIterations = 12
    world.maxCcdSubsteps = 6
    createLane(world)
    const { ball } = launchBall(world, offset, 0.05 * aim, power, spin, 0)
    for (let n = 0; n < 2000 && ball.translation().z > L.headPin; n++) {
      rollOnLane(ball)
      world.step()
    }
    const p = ball.translation(),
      v = ball.linvel()
    world.free()
    return [p.x, (Math.atan2(v.x, -v.z) * 180) / Math.PI]
  }
  console.log('group,power,start,aim,spin,entryX,angle,pins')
  for (const [group, side] of [
    ['centre', 0],
    ['right', 1],
    ['left', -1],
    ['wide', 1],
    ['wide', -1],
  ] as const)
    for (let k = 0; k < 8; k++)
      for (let j = 0; j < (group === 'wide' ? 2 : 3); j++) {
        const power = [0.3, 0.46, 0.58, 0.67, 0.75, 0.83, 0.92, 1][k],
          spin = -side * [0, 0.34, 0.68][j],
          shift = side * [0, 9, 17][j]
        const target = side * (group === 'wide' ? 0.22 + 0.07 * j : 0.075 + 0.012 * (k % 3))
        if (!side && j > 0 && k > 3) continue
        const force = !side && j > 0 ? power + 0.025 * j : power
        let aim = (target - shift * 0.027) / 0.9
        for (let r = 0; r < 3 && side; r++) aim += (target - line(shift * 0.027, force, aim, spin)[0]) / 0.9
        await shot(group, force, shift, aim, spin)
      }
  for (const power of [0.6, 0.75, 0.9, 1])
    for (const side of [-1, 1])
      for (const offset of [0.005, 0.015, 0.025, 0.035, 0.045, 0.055, 0.065])
        await shot('near', power, 0, side * offset, 0)
  async function shot(group: string, force: number, shift: number, aim: number, spin: number) {
    const side = Math.sign(shift)
    const [x, a] = line(shift * 0.027, force, aim, spin)
    const g = await createGame(config)
    for (let s = 0; s < Math.abs(shift); s++) g.act(0, { kind: 'bowl-shift', power: 0, aim: side, spin: 0 })
    g.act(0, { kind: 'roll', power: force, aim, spin, loft: 0 })
    try {
      for (let n = 0; n < 90; n++) {
        g.step(0.2)
        const f = g.frame().bowling!
        if (f.phase === 'result') {
          console.log([group, force, shift, aim, spin, x, a, f.knocked].join(','))
          return
        }
      }
      throw new Error('Unresolved delivery')
    } finally {
      g.dispose?.()
    }
  }
}
main()
