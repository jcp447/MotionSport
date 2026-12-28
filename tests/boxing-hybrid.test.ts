import { Quaternion } from 'three'
import { BoxingGrip } from '../src/motion/boxingGrip'
import { stringsToPhone } from '../src/motion/grip'
import { describe, expect, it, vi } from 'vitest'
import { Vector3 } from 'three'
import { createGame } from '../src/games/boxing'
import { sweep } from '../src/games/boxingRig'
import { BodyFusion, type BodyPose } from '../src/motion/body'
import type { GameConfig, GameEngine } from '../src/core/types'
import type { MotionPose } from '../src/motion/types'

const cfg: GameConfig = {
  sport: 'boxing',
  mode: 'quick',
  difficulty: 'normal',
  doubles: false,
  players: ['local', 'blue'].map((id) => ({ id, name: id, color: '#223388' })),
}
const action = (kind: string, power = 0.85, aim = 0) => ({ kind, power, aim, spin: 0 })
function advance(g: GameEngine, n: number) {
  for (let i = 0; i < n; i++) g.step(1 / 60)
}
function neutral(): BodyPose {
  return {
    left: new Vector3(0.135, 0, 0.2),
    right: new Vector3(-0.12, 0.1, 0.2),
    hand: 'right',
    weight: 1,
    confidence: { left: 1, right: 1 },
    head: 0,
    pitch: 0,
    roll: 0,
    legs: 1,
    rapid: 0,
    range: 1,
    tilt: 0,
    turn: 0,
    shift: 0,
    lean: 0,
    crouch: 0,
    hipTurn: 0,
  }
}
function withBodies(...b: (BodyPose | undefined)[]) {
  const body = new BodyFusion(2)
  vi.spyOn(body, 'get').mockImplementation((i) => b[i])
  return createGame({ ...cfg, body })
}
function phone(time: number, hand: MotionPose['hand'], z: number): MotionPose {
  return {
    time,
    hand,
    epoch: 1,
    q: { x: 0, y: 0, z: 0, w: 1 },
    omega: { x: 0, y: 0, z: 0 },
    acceleration: { x: 0, y: 0, z },
  }
}
function stroke(rate: number, src: string, power: number, hand: MotionPose['hand'] = 'right') {
  const b = neutral()
  b.hand = hand
  const g = withBodies(src === 'phone' ? undefined : b)
  for (let n = 0; n < rate * 1.5; n++) {
    const t = n / rate - 0.4,
      w = Math.min(1, Math.max(0, t / 0.205))
    b[hand].set((hand === 'right' ? 1 : -1) * 0.14 * w, 0.11 + 0.14 * w, 0.2 + 0.39 * w)
    if (src !== 'camera')
      g.track!(0, phone((n * 1000) / rate, hand, t >= 0 && t < 0.17 ? power : 0), (n * 1000) / rate)
    g.step(1 / rate)
  }
  expect(g.frame().ringside![0].hits).toBe(1)
  expect(g.drainRingSounds!().filter((x) => x.player !== undefined)).toHaveLength(1)
  return 100 - g.frame().ringside![1].hp
}

describe('boxing · shared glove contacts', () => {
  it('finds the first entry between frames in relative coordinates and ignores separation', () => {
    const v = (x: number) => new Vector3(x, 0, 0)
    expect(sweep(v(-1), v(1), v(1), v(-1), 0.3)).toBeCloseTo(0.425)
    expect(sweep(v(0), v(-1), v(0.2), v(0.3), 0.3)).toBe(Infinity)
  })
  it.each(['phone', 'camera', 'both'])('scores each extension once at 30, 60 and 120 Hz · %s', (src) => {
    const totals = [3.5, 6, 9, 13].map((power) => {
      const damages = [30, 60, 120].map((rate) => stroke(rate, src, power))
      expect(Math.max(...damages) - Math.min(...damages)).toBeLessThan(0.85)
      return damages.reduce((a, b) => a + b) / 3
    })
    if (src !== 'camera') expect(totals.at(-1)!).toBeGreaterThan(totals[0] + 0.5)
  })
  it.each(['left', 'right'] as const)('uses the %s glove with and without a phone', (hand) => {
    for (const mode of ['phone', 'camera', 'both']) expect(stroke(60, mode, 8, hand)).toBeGreaterThan(1)
  })
  it('ignores a disappearing arm, its return at full extension and a new phone epoch', () => {
    const b = neutral(),
      g = withBodies(b)
    advance(g, 20)
    b.confidence.right = 0.05
    advance(g, 3)
    b.right.set(0.15, 0.26, 0.61)
    b.confidence.right = 1
    advance(g, 6)
    g.track!(0, phone(12, 'right', 0), 12)
    g.track!(0, { ...phone(48, 'right', 20), epoch: 2 }, 48)
    advance(g, 80)
    expect(g.frame().ringside![1].hp).toBe(100)
  })
  it('lets a single glove defend high without shielding the body', () => {
    for (const kind of ['jab', 'body']) {
      const b = neutral()
      b.right.set(0.1, 0.3, 0.275)
      b.left.set(0.2, -0.35, 0.04)
      const g = withBodies(undefined, b)
      advance(g, 22)
      g.act(0, action(kind))
      advance(g, 16)
      expect(g.frame().event?.cue).toBe(kind === 'jab' ? 'guard' : 'punch')
    }
  })
  it('returns to centre after slipping, then takes a hit', () => {
    const g = createGame(cfg)
    g.act(1, action('dodge'))
    g.act(0, action('jab'))
    advance(g, 52)
    expect(g.frame().ringside![1].hp).toBe(100)
    expect(Math.abs(g.frame().entities[1].x)).toBeLessThan(0.01)
    g.act(0, action('jab'))
    advance(g, 20)
    expect(g.frame().ringside![1].hp).toBeLessThan(100)
  })
  it('tracks slips and knee bends without invoking a dodge animation', () => {
    for (const posture of [{ tilt: 0.47 }, { tilt: -0.47 }, { crouch: 0.29 }, { lean: -0.35 }]) {
      const g = withBodies(undefined, Object.assign(neutral(), posture))
      advance(g, 30)
      g.act(0, action('jab'))
      advance(g, 23)
      expect(g.frame().ringside![0].hits, JSON.stringify(posture)).toBe(0)
    }
  })
  it('accepts a quick one-two from different hands and charges only one strike for each', () => {
    const g = createGame(cfg)
    g.act(0, action('jab'))
    advance(g, 12)
    g.act(0, action('straight'))
    advance(g, 32)
    expect(g.frame().ringside![0].hits).toBe(2)
    expect(g.frame().ringside![0].points).toBe(4)
  })
  it.each([0, 1])('awards the decision once with the English result for seat %i', (i) => {
    const g = createGame({ ...cfg, mode: 'training' })
    g.act(i, action('body'))
    advance(g, 4300)
    expect(g.frame().winner).toBe(i)
    expect(
      g.drainRingSounds!()
        .filter((x) => x.cue === 'win')
        .map((x) => x.call),
    ).toEqual([i ? 'YOU LOSE' : 'YOU WIN'])
    advance(g, 10)
    expect(g.drainRingSounds!()).toHaveLength(0)
  })
  it('keeps joint rotations intact in the replay buffer', () => {
    const g = createGame(cfg)
    g.act(1, action('hook'))
    advance(g, 9)
    const rig = structuredClone(g.frame()).entities[1].boxing!
    for (const q of [rig.rotation, ...rig.arms.map((a) => a.rotation)])
      expect(Math.hypot(q.x, q.y, q.z, q.w)).toBeCloseTo(1)
  })
  it('counts out a human who stays down without accelerating the count', () => {
    const g = createGame(cfg)
    for (let i = 0; i < 180 && !g.frame().finished; i++) {
      if (g.frame().fight!.down === undefined) g.act(0, action('uppercut', 1))
      advance(g, 40)
    }
    expect(g.frame().hint.en).toContain('KO ·')
    expect(g.frame().fight!.count).toBe(10)
    expect(g.frame().ringside![1].falls).toBe(2)
  })
  it('allows an exhausted CPU to be counted out on the second knockdown', () => {
    const g = createGame({ ...cfg, players: [cfg.players[0]], difficulty: 'easy' })
    let seed = 5
    const dice = vi
      .spyOn(Math, 'random')
      .mockImplementation(() => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296)
    try {
      for (let n = 0; n < 200 && !g.frame().finished; n++) {
        g.act(0, action('body', 1))
        advance(g, 24)
      }
      expect(g.frame().ringside![1].stamina).toBeLessThan(30)
      expect(g.frame().ringside![1].falls).toBe(2)
      expect(g.frame().fight!.count).toBe(10)
      expect(g.frame().winner).toBe(0)
    } finally {
      dice.mockRestore()
    }
  })
  it('gets back up with a raised glove and ends on the third knockdown', () => {
    const b = neutral(),
      g = withBodies(undefined, b)
    for (let i = 0; i < 190 && !g.frame().finished; i++) {
      const down = g.frame().fight!.down === 1
      b.left.y = down ? 0.32 : -0.3
      if (!down) g.act(0, action('uppercut', 1))
      advance(g, 40)
    }
    expect(g.frame().hint.en).toContain('TKO')
    expect(g.frame().ringside![1].falls).toBe(3)
  })
})

describe('boxing · gesture and presentation regressions', () => {
  it.each(['left', 'right'] as const)(
    'uses the leading long edge and keeps world acceleration for %s',
    (hand) => {
      const grip = new BoxingGrip()
      for (const sign of [-1, 1]) {
        const raw = phone(0, hand, 6)
        raw.epoch = sign + 2
        raw.q = new Quaternion()
          .setFromAxisAngle(new Vector3(0, 1, 0), (sign * Math.PI) / 2)
          .multiply(stringsToPhone(hand))
        const pose = grip.read(raw)
        expect(new Vector3(0, 0, 1).applyQuaternion(pose.q).z).toBeCloseTo(1)
        expect(pose.acceleration).toEqual(raw.acceleration)
        const g = createGame(cfg)
        for (let n = 0; n < 65; n++) {
          const sample = {
            ...raw,
            time: n * 16,
            acceleration: { x: 0, y: 0, z: n < 10 ? 0 : n < 21 ? 6 : n < 30 ? -6 : 0 },
          }
          g.track!(0, grip.read(sample), sample.time)
          g.step(0.016)
        }
        expect(g.frame().ringside![0].hits).toBe(1)
      }
    },
  )
  it.each(['left', 'right'] as const)(
    'fills in missing depth with the %s phone without a duplicate on return',
    (hand) => {
      const b = neutral()
      b.hand = hand
      b[hand].set(0, 0.24, 0.17)
      const g = withBodies(b)
      for (let n = 0; n < 90; n++) {
        const sample = phone(n * 16, hand, n < 20 ? 0 : n < 33 ? 7 : n < 43 ? -6 : 0)
        g.track!(0, sample, sample.time)
        g.step(0.016)
      }
      expect(g.frame().ringside![0].hits).toBe(1)
    },
  )
  it('distinguishes dead zone, slip, lean back and crouch', () => {
    const b = neutral(),
      g = withBodies(b)
    b.tilt = 0.02
    advance(g, 20)
    const origin = g.frame().entities[0]
    expect(origin.x).toBeCloseTo(0)
    b.tilt = 0.17
    advance(g, 15)
    expect(Math.abs(g.frame().entities[0].x)).toBeGreaterThan(0.18)
    b.tilt = 0
    b.lean = -0.15
    advance(g, 15)
    expect(g.frame().entities[0].z - origin.z).toBeGreaterThan(0.14)
    b.crouch = 0.2
    advance(g, 15)
    expect(g.frame().entities[0].crouch).toBeGreaterThan(0.24)
    expect(g.drainRingSounds!().some((s) => s.cue === 'air')).toBe(false)
  })
  it.each([0, 1])('keeps the trace of a missed punch from corner %i without a flash', (i) => {
    const g = createGame(cfg)
    g.act(1 - i, action('dodge'))
    g.act(i, action('jab'))
    let seen = false
    for (let j = 0; j < 40; j++) {
      g.step(1 / 60)
      const f = g.frame().fight!
      seen ||= f.trails.slice(i * 2, i * 2 + 2).some((t) => t.length > 1)
      expect(f.impact).toBeUndefined()
    }
    expect(seen).toBe(true)
    expect(g.frame().fight!.trails.flat()).toHaveLength(0)
  })
  it('marks guards distinctly, preserves corner identity and scales strength', () => {
    function hit(i: number, power: number, block = false) {
      const g = createGame(cfg)
      if (block) g.act(1 - i, action('block'))
      g.act(i, action('straight', power))
      for (let j = 0; j < 32; j++) {
        g.step(1 / 60)
        const impact = g.frame().fight!.impact
        if (impact) return impact
      }
      throw Error('missing contact')
    }
    expect(hit(1, 0.9, true)).toMatchObject({ attacker: 1, blocked: true })
    expect(hit(0, 0.7)).toMatchObject({ attacker: 0, blocked: false })
    expect(hit(1, 1).strength).toBeGreaterThan(hit(1, 0.33).strength)
  })
  it('voices each digit exactly once through ten on a KO', () => {
    const g = createGame(cfg)
    let calls: string[] = []
    for (let i = 0; i < 7200 && !g.frame().finished; i++) {
      if (i % 40 === 0 && g.frame().fight!.down === undefined) g.act(0, action('uppercut', 1))
      g.step(1 / 60)
      for (const s of g.drainRingSounds!()) {
        if (s.cue === 'down') calls = []
        if (s.cue === 'count') calls.push(s.call!)
      }
    }
    expect(calls).toEqual('1 2 3 4 5 6 7 8 9 10'.split(' '))
    expect(g.frame().finished).toBe(true)
  })
})

it('rejects isolated acceleration and braking on the way back', () => {
  const g = createGame(cfg)
  const values = [
    0,
    0,
    24,
    ...Array(24).fill(0),
    ...Array(8).fill(-9),
    ...Array(6).fill(9),
    ...Array(25).fill(0),
  ]
  values.forEach((v, n) => {
    g.track!(0, phone(n * 16, 'right', v), n * 16)
    g.step(0.016)
  })
  expect(g.drainRingSounds!().some((s) => s.cue === 'air')).toBe(false)
})

it.each(['right', 'left'] as const)(
  'uses elbow opening for a foreshortened %s direct and ignores retraction',
  (hand) => {
    const body = new BodyFusion(1)
    const g = createGame({ ...cfg, body })
    const point = (x: number, y: number, z = 0) => ({ x, y, z, visibility: 1 })
    const side = hand === 'right' ? -1 : 1
    const k = hand === 'right' ? 12 : 11
    let extended = 0
    for (let n = 0; n < 150; n++) {
      const t = (n * 1000) / 60
      if (n % 2 === 0) {
        const world = Array.from({ length: 33 }, () => point(0, 0))
        for (const j of [11, 12]) {
          const s = j === 11 ? 1 : -1
          world[j] = point(0.18 * s, -0.5)
          world[j + 2] = point(0.21 * s, -0.23)
          world[j + 4] = point(0.23 * s, 0.04)
          world[j + 12] = point(0.1 * s, 0)
          world[j + 14] = point(0.1 * s, 0.4)
          world[j + 16] = point(0.1 * s, 0.82)
        }
        const u = Math.max(0, Math.min(1, (n - 70) / 12, (98 - n) / 12))
        world[k + 2] =
          n < 36
            ? point(0.2 * side, -0.78)
            : point(side * (0.4 - 0.27 * u), -0.32 - 0.27 * u, -0.08 - 0.1 * u)
        world[k + 4] = n < 36 ? point(0.2 * side, -1.06) : point(side * 0.085, -0.68, -0.17 - 0.15 * u)
        body.ingest([{ image: world.map((p) => point(0.5 + 0.4 * p.x, 0.56 + 0.4 * p.y)), world }], t)
      }
      body.step(t)
      g.step(1 / 60)
      if (n >= 70) extended = Math.max(extended, g.frame().entities[0].gloves![k === 12 ? 0 : 1].z)
    }
    expect(extended).toBeGreaterThan(0.6)
    expect(g.frame().ringside![0].hits).toBe(1)
  },
)

describe('boxing · intent and reach', () => {
  it('lands each committed punch at normal range, with both corners and varied aim and power', () => {
    const misses: string[] = []
    for (const seat of [0, 1])
      for (const kind of ['jab', 'straight', 'hook', 'uppercut', 'body'])
        for (const aim of [-1, 0, 1])
          for (const power of [0.18, 0.55, 1]) {
            const g = createGame(cfg)
            g.act(seat, action(kind, power, aim))
            advance(g, 40)
            const r = g.frame().ringside![seat]
            if (r.hits !== 1 || r.points !== (kind === 'body' ? 1 : 2))
              misses.push([seat, kind, aim, power, r.points].join('/'))
          }
    expect(misses).toEqual([])
  })
  it('honours the chosen guard and misses an opponent who steps out', () => {
    for (const kind of ['jab', 'straight', 'hook', 'uppercut', 'body']) {
      const g = createGame(cfg)
      g.act(1, action(kind === 'body' ? 'lowguard' : 'block'))
      g.act(0, action(kind))
      advance(g, 30)
      expect(g.frame().event?.cue, kind).toBe('guard')
      const far = createGame(cfg)
      far.act(1, action('retreat'))
      advance(far, 6)
      far.act(0, action(kind))
      advance(far, 28)
      expect(far.frame().ringside![0].hits, kind).toBe(0)
    }
  })
  it('shows a lateral arc, a rising arc, and stronger shoulder rotation for a cross', () => {
    function path(kind: string) {
      const g = createGame(cfg)
      const j = kind === 'jab' ? 1 : 0
      g.act(0, action(kind))
      return Array.from({ length: 36 }, () => {
        g.step(1 / 60)
        const e = g.frame().entities[0]
        return { ...e.gloves![j], yaw: Math.abs(e.boxing!.rotation.y) }
      })
    }
    const hook = path('hook'),
      upper = path('uppercut')
    expect(Math.min(...hook.map((v) => v.x))).toBeLessThan(-0.7)
    expect(Math.min(...upper.map((v) => v.y))).toBeLessThan(0.9)
    expect(Math.max(...upper.map((v) => v.y))).toBeGreaterThan(1.45)
    expect(Math.max(...path('straight').map((v) => v.yaw))).toBeGreaterThan(
      Math.max(...path('jab').map((v) => v.yaw)),
    )
    expect(hook.at(-1)!.z).toBeLessThan(0.35)
  })
  it('charges heavy and repeated punches more than alternating punches and recovers at rest', () => {
    function series(kinds: string[], power: number) {
      const g = createGame(cfg)
      for (const kind of kinds) {
        g.act(0, action(kind, power))
        advance(g, 24)
      }
      expect(g.frame().ringside![0].hits).toBe(kinds.length)
      const energy = g.frame().ringside![0].stamina
      advance(g, 180)
      expect(g.frame().ringside![0].stamina).toBe(100)
      return energy
    }
    const combo = ['jab', 'straight', 'jab', 'straight', 'jab', 'straight']
    const energy = series(combo, 0.8)
    expect(energy).toBeGreaterThan(60)
    expect(energy).toBeGreaterThan(series(Array(6).fill('jab'), 0.8))
    expect(series(combo, 0.3)).toBeGreaterThan(energy)
  })
  it.each(['left', 'right'] as const)(
    'interprets curved, rising and short gestures from the %s wrist',
    (hand) => {
      for (const source of ['phone', 'camera', 'both'])
        for (const kind of ['hook', 'uppercut', 'straight']) {
          const b = neutral()
          b.hand = hand
          const g = withBodies(source === 'phone' ? undefined : b)
          const sign = hand === 'right' ? 1 : -1
          const dx = kind === 'hook' ? sign * 0.31 : 0,
            dy = kind === 'uppercut' ? 0.31 : 0,
            dz = kind === 'straight' ? 0.16 : 0.17
          const kinds = new Set()
          for (let n = 0; n < 65; n++) {
            const w = Math.min(1, Math.max(0, (n - 12) / 9))
            b[hand].set(-sign * 0.08 + w * dx, 0.04 + w * dy, 0.21 + w * dz)
            if (source !== 'camera') {
              const p = phone(n * 16, hand, 0)
              if (n > 12 && n < 22) p.acceleration = { x: dx * 29, y: dy * 29, z: dz * 29 }
              g.track!(0, p, n * 16)
            }
            g.step(0.016)
            kinds.add(g.frame().entities[0].action)
          }
          expect([...kinds], source).toContain(kind)
          expect(g.frame().ringside![0].hits, source + '/' + kind).toBe(1)
        }
    },
  )
})

it('classifies a short lead hook without measurable depth and preserves body height', () => {
  const b = neutral()
  const g = withBodies(b)
  b.left.set(0.21, -0.19, 0.23)
  advance(g, 20)
  for (let n = 0; n < 9; n++) {
    b.left.x -= 0.035
    g.step(1 / 60)
  }
  expect(g.frame().entities[0].action).toBe('hook')
  advance(g, 40)
  expect(g.frame().ringside![0]).toMatchObject({ hits: 1, points: 1 })
})
it('uses all four strike families with real AI decisions and ordinary contact physics', () => {
  const seen = new Set()
  let seed = 23
  const dice = vi
    .spyOn(Math, 'random')
    .mockImplementation(() => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296)
  try {
    for (const difficulty of ['easy', 'normal', 'hard'] as const) {
      const g = createGame({ ...cfg, difficulty, players: [cfg.players[0]] })
      let attacking = ''
      for (let n = 0; n < 1500 && !g.frame().finished; n++) {
        g.step(1 / 60)
        const f = g.frame()
        if (['jab', 'straight', 'hook', 'uppercut'].includes(f.entities[1].action ?? ''))
          attacking = f.entities[1].action!
        if (f.fight!.impact?.age === 0 && f.fight!.impact.attacker === 1) seen.add(attacking)
      }
      expect(g.frame().ringside![1].hits).toBeGreaterThan(0)
    }
    expect(seen).toEqual(new Set(['jab', 'straight', 'hook', 'uppercut']))
  } finally {
    dice.mockRestore()
  }
})

it('does not throw an uppercut just for bringing the guard up', () => {
  const b = neutral()
  const g = withBodies(b)
  b.left.set(0.1, -0.18, 0.26)
  advance(g, 20)
  for (let n = 0; n < 12; n++) {
    b.left.y += 0.04
    g.step(1 / 60)
  }
  advance(g, 40)
  expect(g.drainRingSounds!().some((s) => s.cue === 'air')).toBe(false)
})

it('lands short calibrated phone gestures at the selected height across sample rates', () => {
  for (const hand of ['right', 'left'] as const)
    for (const kind of ['straight', 'hook', 'uppercut'])
      for (const hz of [30, 60, 120])
        for (const strength of [3.5, 6, 9, 13])
          for (const pitch of [0, 0.45]) {
            const g = createGame(cfg)
            for (let n = 0; n < hz; n++) {
              const a = n / hz > 0.15 && n / hz < 0.32 ? strength : 0
              const p = phone((n * 1000) / hz, hand, kind === 'straight' ? a : 0.25 * a)
              p.acceleration.x = kind === 'hook' ? (hand === 'left' ? -a : a) : 0
              p.acceleration.y = kind === 'uppercut' ? a : 0
              p.omega.y = a * 0.2
              p.q = { x: Math.sin(pitch * 0.5), y: 0, z: 0, w: Math.cos(pitch * 0.5) }
              g.track!(0, p, p.time)
              g.step(1 / hz)
            }
            expect(g.frame().ringside![0], [hand, kind, hz, strength, pitch].join('/')).toMatchObject({
              hits: 1,
              points: pitch ? 1 : 2,
            })
          }
}, 15000)

it.each(['right', 'left'] as const)(
  'sweeps the %s hook from outside into the flank before recovering',
  (hand) => {
    const g = createGame(cfg)
    g.track!(0, phone(0, hand, 0), 0)
    g.act(0, action('hook'))
    const j = hand === 'right' ? 0 : 1
    const side = j ? 1 : -1
    const path = []
    for (let frame = 0; frame < 40; frame++) {
      g.step(1 / 120)
      const f = g.frame()
      const { x, y, z } = f.entities[0].gloves![j]
      path.push({ x: x * side, y, z })
      if (!f.fight!.impact) continue
      const outer = path.reduce((a, b) => (a.x > b.x ? a : b))
      expect(outer.x).toBeGreaterThan(0.7)
      expect(outer.x - x * side).toBeGreaterThan(0.28)
      expect(Math.abs(outer.y - y)).toBeLessThan(0.09)
      expect(z - outer.z).toBeGreaterThan(0.26)
      expect(f.fight!.trails[j].length).toBeGreaterThan(12)
      expect(f.fight!.trails[j].at(-1)!.age).toBeCloseTo(0)
      expect(f.fight!.trails[1 - j]).toHaveLength(0)
      break
    }
    expect(g.frame().ringside![0].hits).toBe(1)
    advance(g, 30)
    expect(g.frame().fight!.trails.flat()).toHaveLength(0)
    expect(g.frame().fight!.impact).toBeUndefined()
  },
)
