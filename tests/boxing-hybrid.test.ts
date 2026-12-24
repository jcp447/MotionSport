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
