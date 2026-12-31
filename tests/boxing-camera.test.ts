import { expect, it } from 'vitest'
import { Euler, Vector3 } from 'three'
import { BodyFusion } from '../src/motion/body'
import { createGame } from '../src/games/boxing'
import type { GameConfig } from '../src/core/types'

const cfg: GameConfig = {
  sport: 'boxing',
  mode: 'quick',
  difficulty: 'normal',
  doubles: false,
  players: ['local', 'camera-2'].map((id) => ({ id, name: id, color: '#223388' })),
}
type Hand = 'right' | 'left'
type Strike = 'straight' | 'hook' | 'uppercut'
type Pose = {
  turn?: number
  lean?: number
  tilt?: number
  shift?: number
  hidden?: Hand
  left?: Vector3
  right?: Vector3
}
const guard = (s: number) => new Vector3(-s * 0.105, 0.146, 0.219)

// Fixed 65 cm arms. Project both image and world landmarks including elbow
// flexion, solve the real association, then render the last pose at 60 Hz.
function skeleton(at: number, pose: Pose, center: number, scale: number) {
  const rot = new Euler(pose.lean ?? 0, pose.turn ?? 0, pose.tilt ?? 0, 'YXZ')
  const joints = Array.from({ length: 33 }, () => new Vector3())
  for (const k of [11, 12]) {
    const s = k === 11 ? 1 : -1
    const shoulder = joints[k].set(0.18 * s, 0.51, 0)
    const wrist =
      at < 410
        ? new Vector3(0, k === 12 ? 0.635 : -0.635, 0.03)
        : (pose[k === 11 ? 'left' : 'right'] ?? guard(s))
    const bend = new Vector3(s * 0.32, -1, -0.28)
    bend.addScaledVector(wrist, -bend.dot(wrist) / wrist.lengthSq())
    joints[k + 2]
      .copy(shoulder)
      .addScaledVector(wrist, 0.5)
      .add(bend.setLength(Math.sqrt(Math.max(0, 0.325 ** 2 - wrist.lengthSq() / 4))))
    joints[k + 4].copy(shoulder).add(wrist)
    joints[k + 12].set(0.105 * s, 0, 0)
    joints[k + 14].set(0.1 * s, -0.4, 0)
    joints[k + 16].set(0.1 * s, -0.78, 0)
  }
  const world = joints.map((j, i) => {
    const p = j.applyEuler(rot)
    const hidden = pose.hidden && (pose.hidden === 'right' ? 16 : 15) === i
    return { x: p.x, y: -p.y, z: -p.z, visibility: hidden ? 0.13 : 0.98 }
  })
  const image = world.map((p) => ({
    ...p,
    x: center + (pose.shift ?? 0) + scale * p.x,
    y: 0.54 + scale * p.y,
  }))
  return { image, world }
}
function replay(
  hz: number,
  duration: number,
  move: (t: number, id: number) => Pose,
  players = 1,
  scale = 0.35,
  latency = 72,
) {
  const body = new BodyFusion(players)
  const g = createGame({ ...cfg, body })
  let next = 0,
    firstChanged = 0
  const triggers: number[] = []
  const strikes: { at: number; player: number; kind: string; hand: Hand }[] = []
  const active = new Set<number>()
  for (let n = 0; n < (duration * 60) / 1000; n++) {
    const now = (n * 1000) / 60
    if (now >= next + latency) {
      if (next > 1200.01 && !firstChanged) firstChanged = now - 1200
      const people = Array.from({ length: players }, (_, id) =>
        skeleton(next, move(next - 1200, id), players === 1 ? 0.5 : 0.73 - 0.46 * id, scale),
      )
      body.ingest(n % 2 ? people.reverse() : people, next, now)
      next += 1000 / hz
    }
    body.step(now)
    if (now < 840) continue // calibration runs with the fight paused
    g.step(1 / 60, now)
    const frame = g.frame(true)
    for (const cue of g.drainRingSounds!()) if (cue.cue === 'air') triggers.push(now - 1200)
    for (let j = 0; j < 4; j++) {
      const trace = frame.fight!.trails[j]
      if (!trace.length) {
        active.delete(j)
        continue
      }
      if (active.has(j)) continue
      const player = j >> 1
      const reading = frame.fight!.gestures![j]
      expect(reading.accepted).toBe(true)
      strikes.push({ at: triggers[strikes.length], player, kind: reading.kind!, hand: reading.hand })
      active.add(j)
    }
  }
  expect(body.tracks.size).toBe(players)
  return { strikes, firstChanged, score: g.frame().ringside!, attempts: triggers.length }
}
function punch(hand: Hand, kind: Strike, w: number, low = false) {
  const s = hand === 'right' ? -1 : 1
  const p = guard(s)
  if (low) p.y = -0.23
  if (kind === 'hook') {
    // An early forward component followed by a much larger lateral sweep.
    p.x -= s * 0.29 * w * w
    p.z += 0.14 * Math.sin(1.7 * w)
  } else if (kind === 'uppercut') {
    p.y -= 0.21
    p.y += 0.32 * w
    p.z += 0.12 * w
  } else p.z += 0.3 * w
  return p
}
const ramp = (t: number, duration: number) =>
  Math.max(0, Math.min(1, t / duration, (duration + 230 - t) / 175))
it('keeps both guards quiet for 60 s at 13 Hz with tilt, slips, turns, noisy depth and occlusions', () => {
  const { attempts, strikes } = replay(
    13,
    61200,
    (t, id) => {
      if (t < 0) return {}
      const a = t / 1000 + id,
        lost = t % 3900 < 155
      return {
        turn: 0.72 * Math.sin(a * 5),
        tilt: 0.23 * Math.sin(a * 4),
        lean: 0.21 * Math.sin(a * 6),
        shift: 0.035 * Math.cos(a * 4),
        right: guard(-1).add(
          new Vector3(0.022 * Math.sin(a * 13), 0.04 * Math.sin(a * 19), 0.036 * Math.cos(a * 34)),
        ),
        left: guard(1).add(
          new Vector3(
            0.034 * Math.sin(a * 18),
            0.022 * Math.cos(a * 11),
            lost ? 0.29 : 0.033 * Math.sin(a * 27),
          ),
        ),
        hidden: lost ? 'left' : undefined,
      }
    },
    2,
    0.27,
  )
  console.log('60s guard, two players', attempts)
  expect(strikes.slice(0, 4)).toEqual([])
  expect(attempts).toBe(0)
}, 30000)
it('classifies by hand, arc and height with capture timestamps independent of rendering', () => {
  const errors: string[] = []
  for (const hz of [13, 30, 60]) {
    const delays: number[] = [],
      processing: number[] = []
    for (const hand of ['left', 'right'] as const)
      for (const kind of ['straight', 'hook', 'uppercut'] as const)
        for (const low of [false, true])
          for (const duration of [165, 310]) {
            const other = hand === 'right' ? 'left' : 'right'
            const { strikes, attempts, score, firstChanged } = replay(
              hz,
              2350,
              (t) => {
                const w = ramp(t, duration)
                return {
                  turn: w * (hand === 'right' ? 0.32 : -0.32),
                  [hand]: punch(hand, kind, w, low),
                  [other]: guard(other === 'left' ? 1 : -1).add(new Vector3(0.04 * w, 0.026 * w, 0.065 * w)),
                }
              },
              1,
              low ? 0.24 : 0.38,
            )
            const a = strikes[0]
            const expected = hand === 'left' && kind === 'straight' ? 'jab' : kind
            if (
              attempts !== 1 ||
              a?.hand !== hand ||
              a.kind !== expected ||
              score[0].points !== (low ? 1 : 2)
            )
              errors.push(
                [
                  hz,
                  hand,
                  kind,
                  low ? 'body' : 'head',
                  duration,
                  a?.hand,
                  a?.kind,
                  attempts,
                  score[0].points,
                ].join('/'),
              )
            else {
              delays.push(Math.round(a.at - 72))
              processing.push(Math.round(a.at - firstChanged))
            }
          }
    console.log(
      'First changed sample to commitment (ms)',
      hz,
      processing.sort((a, b) => a - b),
    )
    console.log(
      'Hz / correct of 24 / onset to commitment minus 72 ms',
      hz,
      delays.length,
      delays.sort((a, b) => a - b),
    )
  }
  console.log('mismatches', errors)
  expect(errors).toEqual([])
}, 60000)
it('alternates hands without duplicating a return or transferring the punch to the other player', () => {
  for (const hz of [13, 30, 60]) {
    const { attempts, strikes } = replay(
      hz,
      2700,
      (t, id) => {
        if (id === 1) return { turn: Math.sin(t / 250) * 0.3 }
        return {
          right: punch('right', 'straight', ramp(t, 175)),
          left: punch('left', 'hook', ramp(t - 260, 180)),
        }
      },
      2,
      0.29,
    )
    expect(
      strikes.map((s) => [s.player, s.hand, s.kind]),
      String(hz),
    ).toEqual([
      [0, 'right', 'straight'],
      [0, 'left', 'hook'],
    ])
    expect(attempts).toBe(2)
  }
})

it('rejects isolated depth jumps, a guard correction and reacquisition at full reach', () => {
  for (const hz of [13, 30, 60]) {
    const { attempts, strikes } = replay(hz, 5200, (t) => {
      const a = guard(-1)
      if (t >= 0 && t < 1000 / hz) a.z += 0.24
      if (t >= 300 && t < 900) a.y += 0.14 * ramp(t - 300, 185)
      if (t > 1200 && t < 1500) a.z = 0.57
      if (t > 2000 && t < 2300) a.x += 0.12
      return { right: a, hidden: t > 1100 && t < 1300 ? 'right' : undefined }
    })
    expect(strikes, String(hz)).toEqual([])
    expect(attempts, String(hz)).toBe(0)
  }
})
it('recovers from wrist loss and scores the next deliberate motion with the correct hand', () => {
  for (const hz of [13, 30, 60]) {
    const { attempts, strikes } = replay(
      hz,
      3200,
      (t, id) => {
        if (id === 0) return { tilt: 0.16 * Math.sin(t * 0.004) }
        return {
          left: punch('left', 'hook', ramp(t - 800, 205)),
          hidden: t > 0 && t < 260 ? 'left' : undefined,
        }
      },
      2,
      0.29,
    )
    expect(strikes.map((s) => [s.player, s.hand, s.kind])).toEqual([[1, 'left', 'hook']])
    expect(attempts).toBe(1)
  }
})

it('waits for the arc even when a noisy hook starts between camera captures', () => {
  for (const hz of [13, 30, 60]) {
    for (const hand of ['left', 'right'] as const) {
      for (const duration of [147, 235, 345]) {
        for (const shift of [12, 35, 65]) {
          const { strikes, attempts } = replay(hz, 2350, (t) => {
            const w = ramp(t - shift, duration)
            const noise = new Vector3(
              0.009 * Math.sin(t * 0.035),
              0.011 * Math.cos(t * 0.031),
              0.014 * Math.sin(0.024 * t),
            )
            return {
              turn: w * (hand === 'right' ? 0.32 : -0.32),
              [hand]: punch(hand, 'hook', w).add(noise),
            }
          })
          expect(attempts, [hz, hand, duration, shift].join('/')).toBe(1)
          expect(strikes[0]).toMatchObject({ hand, kind: 'hook' })
        }
      }
    }
  }
}, 30000)

it('does not default an ambiguous diagonal to a straight', () => {
  for (const hz of [13, 30, 60]) {
    const { attempts } = replay(hz, 2500, (t) => ({
      right: guard(-1).addScaledVector(new Vector3(0.12, 0.12, 0.12), ramp(t, 230)),
    }))
    expect(attempts).toBe(0)
  }
})

it('keeps guard between slow inferences but refuses a newly arrived obsolete gesture', () => {
  for (const latency of [210, 390]) {
    const { attempts, strikes } = replay(
      5,
      3300,
      (t) => ({ right: punch('right', 'straight', ramp(t - 400, 490)) }),
      1,
      0.35,
      latency,
    )
    expect(attempts).toBe(latency === 210 ? 1 : 0)
    if (attempts) expect(strikes[0]).toMatchObject({ hand: 'right', kind: 'straight' })
  }
})
