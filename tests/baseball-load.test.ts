import { Quaternion, Vector3 } from 'three'
import { it, expect } from 'vitest'
import { BodyFusion } from '../src/motion/body'
import { stringsToPhone } from '../src/motion/grip'
import { createGame } from '../src/games/baseball'

for (const hand of ['right', 'left'] as const)
  for (const camera of [false, true]) {
    it('loads around the rear shoulder through the yaw wrap, ' + hand + ' camera=' + camera, () => {
      const side = hand === 'right' ? -1 : 1
      for (const direction of [1, -1])
        for (const reach of [0.65, 1]) {
          const body = new BodyFusion(2)
          body.get = (id) =>
            id
              ? undefined
              : {
                  hand,
                  rapid: 0,
                  weight: 1,
                  left: new Vector3(0.2, 0.08, -0.32),
                  right: new Vector3(-0.2, 0.08, -0.32),
                  confidence: { left: 1, right: 1 },
                  head: 0,
                  pitch: 0,
                  roll: 0,
                  legs: 0,
                  shift: 0,
                  turn: 0,
                  hipTurn: 0,
                  lean: 0,
                  tilt: 0,
                  crouch: 0,
                  range: 0,
                }
          const game = createGame({
            sport: 'baseball',
            mode: 'quick',
            difficulty: 'normal',
            doubles: false,
            players: ['one', 'two'].map((id) => ({ id, name: id, color: '#223344' })),
            body: camera ? body : undefined,
          })
          let previous: Vector3 | undefined,
            worst = 0,
            front = -1,
            lateral = 1
          for (let i = 0; i < 440; i++) {
            const angle = (Math.min(i, 440 - i) * Math.PI) / 180
            const axis = new Vector3(
              direction * side * Math.sin(angle) * reach,
              Math.sqrt(1 - reach ** 2),
              Math.cos(angle) * reach,
            )
            const q = new Quaternion()
              .setFromUnitVectors(new Vector3(0, 1, 0), axis)
              .multiply(stringsToPhone(hand))
            if (i % 2) q.set(-q.x, -q.y, -q.z, -q.w)
            game.track!(
              0,
              {
                time: i * 10,
                hand,
                q,
                omega: { x: 0, y: 0, z: 0 },
                acceleration: { x: 0, y: 0, z: 0 },
                epoch: 1,
              },
              i * 10,
            )
            game.step(0.01, i * 10)
            const bat = game.frame().entities[1].baseballBat!
            const base = new Vector3().copy(bat.position)
            if (previous) worst = Math.max(worst, previous.distanceTo(base))
            if (angle > 2.7 && angle < 3.6) {
              front = Math.max(front, base.z)
              lateral = Math.min(lateral, base.x * side)
            }
            previous = base
          }
          expect(worst).toBeLessThan(0.1)
          expect(front).toBeLessThan(0)
          expect(lateral).toBeGreaterThan(0)
        }
    })
  }
