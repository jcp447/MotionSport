import { it, expect } from 'vitest'
import { Quaternion, Vector3 as V } from 'three'
import { createGame } from '../src/games/sword'
import { angle, swordRotation, contact } from '../src/games/swordRig'
import { flatPhone, stringsToPhone } from '../src/motion/grip'
import type { MotionPose } from '../src/motion/types'
const game = (n = 2) =>
  createGame({
    sport: 'sword',
    mode: 'quick',
    difficulty: 'normal',
    doubles: false,
    players: ['a', 'b'].slice(0, n).map((id) => ({ id, name: id, color: '#223344' })),
  })
const action = (kind: string, power = 0.78) => ({ kind, power, aim: 0, spin: 0 })
it.each([
  ['slash', 'brace'],
  ['chop', 'parry'],
  ['slash', 'parry'],
  ['chop', 'brace'],
  ['diagonal', ''],
  ['chop', ''],
  ['slash', ''],
])('cuts %s vs %s', (kind, guard) => {
  const g = game()
  if (guard) g.act(1, action(guard))
  g.act(0, action(kind))
  g.step(0.6)
  const block = (kind === 'slash' && guard === 'brace') || (kind === 'chop' && guard === 'parry')
  expect(g.frame().ringside![0].hits).toBe(block ? 0 : 1)
  expect(g.frame().ringside![1].points).toBe(block ? 1 : 0)
})
const v = { x: 0, y: 0, z: 0 }
// Device poses derived from a flat calibration followed by a quarter roll
// toward the player's opposite side, independent of the engine adaptor.
function sample(hand: MotionPose['hand'], time: number, q: Quaternion): MotionPose {
  const tilt = new Quaternion().setFromAxisAngle(
    new V(0, 0, 1),
    hand === 'right' ? -Math.PI / 2 : Math.PI / 2,
  )
  return {
    time,
    hand,
    epoch: 1,
    q: q.clone().multiply(tilt).multiply(flatPhone).multiply(stringsToPhone(hand)),
    omega: v,
    acceleration: v,
  }
}
for (const hand of ['right', 'left'] as const) {
  it('top edge and wrist roll follow ' + hand + ' grip', () => {
    for (const a of [
      angle(0, 0),
      angle(0, 0.64),
      angle(1.3, -1.3),
      new Quaternion().setFromAxisAngle(new V(0, 0, 1), 0.77),
    ])
      expect(swordRotation(sample(hand, 0, a)).angleTo(a)).toBeLessThan(1e-6)
  })
  it.each([30, 60, 90])('sweeps in eight directions, one result per stroke at %i Hz ' + hand, (hz) => {
    for (let n = 0; n < 8; n++) {
      const g = game()
      const i = n % 2
      for (let k = 0; k < hz; k++) {
        const t = k / hz
        g.track!(
          i,
          sample(hand, t * 1000, angle((n * Math.PI) / 4, Math.min(1, Math.max(-1, (t - 0.55) * 7)))),
          t * 1000,
        )
        g.step(1 / hz)
      }
      expect(g.frame().entities[i].sword!.hand).toBe(Number(hand === 'left'))
      expect(g.frame().ringside![i].hits, 'line ' + n).toBe(1)
      expect(g.drainRingSounds!().filter((s) => s.cue === 'punch')).toHaveLength(1)
    }
  })
}
it('detects an intervening collision even with clear endpoints', () => {
  const line = { a: new V(-1, 0, 0), b: new V(-1, 1, 0), c: new V(1, 0, 0), d: new V(1, 1, 0) }
  const a = new V(0, 0.5, -1),
    b = new V(0, 0.5, 1)
  expect(contact(line, { a, b, c: a, d: b }, 0.1)?.t).toBeCloseTo(0.45, 4)
  expect(contact(line, { a, b: a, c: a, d: a }, 0.1)).toBeUndefined()
})
it('suppresses slow setup, stale packets, reconnects and attacks with held guard', () => {
  const g = game()
  for (let n = 0; n < 200; n++) {
    const t = n * 16
    if (n === 130 || n === 145) g.act(0, action('guardon'))
    if (n === 162) g.track!(0, null, t)
    const a = n < 130 ? -1 + n / 65 : n < 162 ? 1 - (n - 130) / 14 : 1
    g.track!(0, sample('right', t, angle(0, a)), t)
    g.track!(0, sample('right', t - 3, angle(0, -a)), t)
    g.step(0.016)
    if (n === 150) expect(g.frame().entities[0].sword!.guarding).toBe(true)
  }
  expect(g.frame().entities[0].sword!.guarding).toBe(false)
  expect(g.frame().ringside![0].hits).toBe(0)
})
it('ends after two ring-outs with no repeats during intermission', () => {
  const g = game()
  for (let n = 0; n < 40 && !g.frame().finished; n++) {
    g.act(1, action('diagonal'))
    g.step(0.7)
  }
  expect(g.frame().fight!.wins).toEqual([0, 2])
  expect(g.frame().winner).toBe(1)
  expect(g.drainRingSounds!().filter((s) => s.cue === 'down')).toHaveLength(2)
})
it('AI duels finish using the same contact path', () => {
  for (let n = 0; n < 3; n++) {
    const g = game(1)
    for (let i = 0; i < 100 && !g.frame().finished; i++) g.step(1)
    expect(g.frame().winner).toBe(-1)
  }
})
it('reacts to a held guard, releases on input or lease expiry and never scores during guard', () => {
  const g = game()
  g.act(0, action('guardon'))
  g.step(0.016)
  expect(g.frame().entities[0].sword!.guarding).toBe(true)
  g.act(0, action('guardoff'))
  g.step(0.016)
  expect(g.frame().entities[0].sword!.guarding).toBe(false)
  g.act(0, action('guardon'))
  g.step(0.5)
  expect(g.frame().entities[0].sword!.guarding).toBe(false)
})
it('sends one clash for simultaneous opposing cuts', () => {
  const g = game()
  g.act(0, action('slash'))
  g.act(1, { ...action('slash'), aim: -1 })
  g.step(0.6)
  expect(g.drainRingSounds!().filter((e) => e.cue === 'clash')).toHaveLength(1)
  expect(g.frame().ringside!.map((p) => p.hits)).toEqual([0, 0])
})
it('distinguishes soft and fast swings without giving stronger hardware an advantage', () => {
  const result = (speed: number) => {
    const g = game()
    for (let n = 0; n < 100; n++) {
      const t = n / 60
      g.track!(
        0,
        sample('right', t * 1000, angle(0, Math.min(1, Math.max(-1, (t - 0.82) * speed)))),
        t * 1000,
      )
      g.step(1 / 60)
    }
    return g.drainRingSounds!().find((e) => e.cue === 'punch')!.strength
  }
  expect(result(3)).toBeLessThan(result(11))
})
it('scores simultaneous body contacts symmetrically', () => {
  const g = game()
  for (const i of [0, 1]) g.act(i, action('slash'))
  g.step(0.6)
  expect(g.frame().ringside!.map((p) => p.hits)).toEqual([1, 1])
})
it('does not score for withdrawing the tip from a stationary forward pose', () => {
  const g = game()
  for (let n = 0; n < 60; n++) {
    const t = n / 60
    g.track!(0, sample('right', 1000 * t, angle(0, Math.min(1, Math.max(0, (t - 0.5) * 8)))), 1000 * t)
    g.step(1 / 60)
  }
  expect(g.frame().ringside![0].hits).toBe(0)
})

it('intercepts a diagonal cut with a perpendicular phone guard and leaves a counter window', () => {
  const g = game()
  for (let n = 0; n < 40; n++) {
    g.track!(1, sample('right', n * 16, angle(-Math.PI / 4, 1.51)), n * 16)
    if (n % 12 === 0) g.act(1, action('guardon'))
    if (n === 14) g.act(0, action('diagonal'))
    g.step(0.016)
  }
  expect(g.frame().ringside![1].points).toBe(1)
  g.act(0, action('guardon'))
  g.step(0.016)
  expect(g.frame().entities[0].sword!.guarding).toBe(false)
  expect(g.frame().entities[0].sword!.lift).toBeGreaterThan(0.04)
  g.step(0.6)
  expect(g.frame().ringside![0].hits).toBe(0)
})
it('charges missed attempts, never idle preparation, and replenishes energy in guard', () => {
  const g = game()
  for (let n = 0; n < 90; n++) {
    const t = n / 60
    const a = angle(0, 1.01 + 0.36 * Math.sin(Math.max(0, t - 0.4) * 18))
    g.track!(0, sample('right', t * 1000, a), t * 1000)
    g.step(1 / 60)
    if (n === 22) expect(g.frame().ringside![0].stamina).toBe(100)
  }
  const spent = g.frame().ringside![0]
  expect(spent.hits).toBe(0)
  expect(spent.stamina).toBeLessThan(62)
  for (let n = 0; n < 4; n++) {
    g.act(0, action('guardon'))
    g.step(0.4)
  }
  expect(g.frame().ringside![0].stamina).toBeGreaterThan(spent.stamina + 24)
})
function rim(g: ReturnType<typeof game>, attacker: number) {
  for (let n = 0; n < 10 && !g.frame().fight!.duel!.danger[1 - attacker]; n++) {
    g.act(attacker, action('diagonal'))
    g.step(0.7)
  }
  expect(g.frame().fight!.duel!.danger[1 - attacker]).toBe(true)
}
it('recovers inward without a second hit and awards no points for wobbling', () => {
  const g = game()
  rim(g, 0)
  const before = g.frame()
  g.step(3.2)
  expect(g.frame().fight!.duel!.danger).toEqual([false, false])
  expect(g.frame().entities[1].z).toBeGreaterThan(before.entities[1].z + 0.4)
  expect(g.frame().ringside![0].points).toBe(before.ringside![0].points)
})
it('scores after splash, then shrinks only the deciding round and resets both stances', () => {
  const g = game()
  const main = g.frame().fight!.duel!.radius
  expect(main / 3.12).toBeGreaterThan(1.25)
  for (const i of [0, 1]) {
    rim(g, i)
    g.act(i, action('slash'))
    g.step(0.7)
    expect(g.frame().fight!.duel!.falling).toEqual([1 - i])
    expect(g.frame().fight!.wins![i]).toBe(0)
    g.step(0.7)
    expect(g.frame().entities[1 - i].y).toBeLessThan(-3.2)
    expect(g.drainRingSounds!().filter((s) => s.cue === 'splash')).toHaveLength(1)
    expect(g.frame().fight!.wins![i]).toBe(0)
    g.step(2.85)
    expect(g.frame().fight!.wins![i]).toBe(1)
    if (i === 1) {
      expect(g.frame().fight!.notice?.en).toContain('Tiebreak')
      expect(g.frame().fight!.duel!.radius).toBeLessThan(main)
    }
    g.step(1.4)
  }
  expect(g.frame().fight!.round).toBe(3)
  expect(g.frame().fight!.duel!.radius).toBeCloseTo(2.18)
  expect(g.frame().entities[0].z).toBeCloseTo(-g.frame().entities[1].z)
})
it('plays two concurrent splashes, keeps the score tied and repeats a double fall', () => {
  const g = game()
  for (let n = 0; n < 8 && !g.frame().fight!.duel!.falling.length; n++) {
    g.act(1, action('slash'))
    g.act(0, action('slash'))
    g.step(0.7)
    const [a, b] = g.frame().ringside!
    expect(a.hits).toBe(b.hits)
    expect(a.hp).toBeCloseTo(b.hp)
  }
  expect(g.frame().fight!.duel!.falling).toEqual([0, 1])
  g.step(0.78)
  expect(g.frame().fight!.duel!.splashes).toHaveLength(2)
  g.step(0.9)
  expect(g.frame().fight!.notice?.en).toContain('Draw')
  g.step(2)
  expect(g.frame().fight!.round).toBe(1)
  expect(g.frame().fight!.wins).toEqual([0, 0])
  expect(g.frame().fight!.duel!.falling).toEqual([])
})
it('anchors each thigh to the pivoting torso at constant bone lengths through a fall', async () => {
  const { solveTennisLegs, TennisLocomotion, thighLength, calfLength } = await import(
    '../src/render/tennisLocomotion'
  )
  const g = game(),
    walk = new TennisLocomotion()
  for (let n = 0; n < 246; n++) {
    if (n % 42 === 0) g.act(0, action('diagonal'))
    g.step(1 / 60)
    const e = g.frame().entities[1],
      rig = e.boxing!
    walk.update(e, 1 / 60, true)
    solveTennisLegs(e, walk).legs.forEach(({ hip, knee, ankle }, i) => {
      const socket = new V((i - 0.5) * 0.24, 0.775, 0).applyQuaternion(rig.rotation).add(rig.pivot)
      expect(socket.distanceTo(hip)).toBeCloseTo(0)
      expect(hip.distanceTo(knee)).toBeCloseTo(thighLength)
      expect(ankle.distanceTo(knee)).toBeCloseTo(calfLength)
    })
  }
  expect(g.frame().entities[1].fall).toBeGreaterThan(0.9)
})

it('stops the rendered blade outside the target while the phone remains pointed forward', () => {
  const g = game()
  for (let n = 0; n < 80; n++) {
    g.track!(0, sample('right', n * 16, angle(0, 0)), n * 16)
    g.step(0.016)
  }
  const [player, rival] = g.frame().entities
  const p = new V().copy(player.gloves![0])
  const tip = p.add(new V(0, 0, 1.23).applyQuaternion(player.sword!.rotation))
  expect(player.z - tip.z).toBeGreaterThan(rival.z + 0.22)
  expect(g.frame().ringside![0].hits).toBe(0)
})

it('keeps impact feedback inside the controller protocol over repeated duels', async () => {
  const { swordPulse } = await import('../src/core/swordFeedback')
  const { readPacket } = await import('../src/net/wire')
  for (let seq = 0; seq <= 100; seq++) {
    const packet = { t: 'volley-contact', seq, pulse: swordPulse(seq / 100) }
    expect(readPacket(JSON.stringify(packet))).toEqual(packet)
  }
})
it('records both rails of a fading cut, suppresses guard and clears the trail', async () => {
  const { bladeSamples, bladeFade } = await import('../src/core/swordFeedback')
  expect(bladeFade(0.16, 1)).toBeGreaterThan(0)
  expect(bladeFade(0.16, 0.05)).toBe(0)
  expect(bladeFade(0.21, 1)).toBe(0)
  const g = game()
  g.act(1, action('guardon'))
  g.act(0, action('slash'))
  let longest = 0
  for (let i = 0; i < 120; i++) {
    g.step(1 / 120)
    const paths = g.frame().fight!.trails
    expect(paths[0]).toHaveLength(paths[1].length)
    longest = Math.max(longest, paths[0].length)
    expect(paths[2]).toHaveLength(0)
  }
  expect(longest).toBeGreaterThan(1)
  expect(longest).toBeLessThanOrEqual(bladeSamples)
  expect(g.frame().fight!.trails[0]).toHaveLength(0)
})
