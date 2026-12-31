import type { GameConfig, BaseballFrame } from '../src/core/types'
import { createGame, pitchDuration } from '../src/games/baseball'
import { Quaternion, Vector3 as V } from 'three'
import { stringsToPhone } from '../src/motion/grip'
const config: GameConfig = {
  sport: 'baseball',
  mode: 'quick',
  difficulty: 'normal',
  doubles: false,
  players: ['one', 'two'].map((id) => ({ id, name: id, color: '#223344' })),
}
// npx vite-node scripts/baseball-battery.ts > swings.csv
// The same inputs run against both revisions. Simulated poses, no webcam.
console.log('motion,hand,tilt,offset,duration,pitch,speed,quality,angle,horizontalVelocity,result')
for (const drive of [false, true])
  for (const hand of ['right', 'left'] as const) {
    const side = hand === 'right' ? 1 : -1
    const phone = (roll: number, yaw: number) =>
      new Quaternion()
        .setFromAxisAngle(new V(0, 1, 0), yaw * side)
        .multiply(new Quaternion().setFromAxisAngle(new V(0, 0, 1), roll * side))
    const tilts = drive
      ? [1.26, 1.4, 1.5, 1.57, 1.64, 1.71, 1.82]
      : [0.78, 1.05, 1.27, 1.43, 1.59, 1.75, 2.03]
    const offsets = drive
      ? [-0.18, -0.16, -0.14, -0.12, -0.11, -0.1, -0.09, -0.07, -0.05, -0.03, -0.01, 0.01]
      : [-0.12, -0.073, -0.04, -0.015, 0.02, 0.08]
    for (const tilt of tilts)
      for (const offset of offsets)
        for (const duration of drive ? [0.045, 0.065, 0.09, 0.13] : [0.11, 0.155, 0.2, 0.27])
          for (const power of [0.35, 0.8]) {
            const g = createGame(config)
            const load = drive ? phone(tilt, -1.2) : phone(-0.68, 0.14),
              impact = phone(tilt, drive ? 0 : 0.06),
              finish = drive ? phone(tilt, 1.2) : phone(0.42, 1.46)
            const center = pitchDuration('fastball', power) + offset
            g.act(1, { kind: 'pitch', power, aim: 0, spin: 0 })
            let c: BaseballFrame['contact'],
              result = 'miss'
            for (let i = 0; i < 165; i++) {
              const t = i / 120,
                v = (t - center) / duration
              const q = (
                v < 0
                  ? load.clone().slerp(impact, Math.max(0, 1 + v))
                  : impact.clone().slerp(finish, Math.min(v, 1))
              ).multiply(stringsToPhone(hand))
              g.track!(
                0,
                {
                  time: t * 1000,
                  hand,
                  q,
                  omega: {
                    x: 0,
                    y: 0,
                    z: Math.abs(v) < 1 ? (side * (drive ? 1.2 : tilt + 0.68)) / duration : 0,
                  },
                  acceleration: { x: 0, y: 0, z: 0 },
                  epoch: 1,
                },
                t * 1000,
              )
              g.step(1 / 120, t * 1000)
              const f = g.frame().baseball!
              if (f.contact) {
                c = f.contact
                break
              }
            }
            if (c)
              for (let i = 0; i < 200; i++) {
                const f = g.frame().baseball!
                if (f.result) {
                  result = f.result
                  break
                }
                g.step(0.075)
              }
            g.dispose?.()
            console.log(
              [
                drive ? 'drive' : 'roll',
                hand,
                tilt,
                offset,
                duration,
                power,
                c?.speed,
                c?.quality,
                c?.launchAngle,
                c ? Math.hypot(c.outgoing.x, c.outgoing.z) : '',
                result,
              ].join(','),
            )
          }
  }
