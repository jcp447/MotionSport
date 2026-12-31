import { bladeSamples } from '../core/swordFeedback'
import { Vector3 as V } from 'three'
import type { GameConfig, GameFrame, GameEngine, RingSound, LocalText } from '../core/types'
import type { Quat } from '../motion/types'
import { teams, avatar, clamp, sideSign, opposite, skill, words, Events, type Side } from './sportTools'
import { sides, ease } from './boxingRig'
import {
  armCut,
  intercept,
  constrainWrist,
  blade,
  contact,
  duelist,
  edge,
  radius,
  trackBlade,
  updateBlade,
  type Duelist,
} from './swordRig'

const snapshot = ({ x, y, z, w }: Quat) => ({ x, y, z, w })
const half = Math.PI / 2
const cuts: Record<string, number> = { slash: 0, chop: -half, diagonal: -half / 2 }
type Fight = NonNullable<GameFrame['fight']>

function collision(a: Duelist, b: Duelist, clash: boolean) {
  const u = blade(a)
  const target = (j: number, k: number, r: number) =>
    contact(u, { a: b.oldZones[j], b: b.oldZones[k], c: b.zones[j], d: b.zones[k] }, r + radius)
  const head = target(0, 0, 0.252),
    torso = target(1, 2, 0.225)
  const body = !head || (torso && torso.t < head.t) ? torso : head
  if (b.guarding) {
    const block = intercept(a, b)
    if (block && block.t <= (body?.t ?? 1)) return block
  } else if (clash) {
    const cross = contact(u, blade(b), 2 * radius)
    if (cross && cross.t <= (body?.t ?? 1)) return { ...cross, kind: 'clash' }
  }
  // A blade resting against the body cannot score as it pulls away.
  if (body && body.separation >= -0.002) return { ...body, kind: 'hit' }
}

export function createGame(config: GameConfig): GameEngine {
  const slots = teams(config),
    fighters = [duelist(), duelist()],
    events = new Events()
  const level = skill(config.difficulty) * (config.mode === 'training' ? 0.52 : 1)
  const sounds: RingSound[] = []
  const wins = [0, 0],
    trails: Fight['trails'] = [[], [], [], []]
  // Keep the approach hidden until the swing is confirmed. Short cuts can
  // otherwise finish before the trail has enough samples to show their arc.
  const approach = sides.map(() =>
    Array.from({ length: 3 }, () => ({
      tip: new V(),
      base: new V(),
      strength: 0,
      age: Infinity,
    })),
  )
  function trace(i: Side, cutting: boolean, dt: number) {
    const f = fighters[i],
      recent = approach[i]
    for (const p of recent) p.age += dt
    if (f.guarding || f.speed < 1.32) {
      for (const p of recent) p.age = Infinity
    } else {
      const current = recent.shift()!
      if (cutting && !f.chain) {
        trails[i * 2].length = trails[i * 2 + 1].length = 0
        for (const p of [current, ...recent]) if (p.age <= dt * 3.1) append(p)
      }
      const offset = f.base.clone().sub(f.tip).setLength(f.pull)
      current.tip.copy(f.tip).add(offset)
      current.base.copy(f.base).add(offset)
      current.age = 0
      current.strength = clamp(f.speed / 10)
      if (cutting) append(current)
      recent.push(current)
    }
    f.chain = Number(cutting)
    function append({ tip, base, age, strength }: (typeof recent)[number]) {
      for (const k of sides) {
        const trail = trails[i * 2 + k]
        if (trail.length === bladeSamples) trail.shift()
        trail.push({ position: tip.clone().lerp(base, k * 0.45), age, strength })
      }
    }
  }
  const sparks: NonNullable<Fight['impact']>[] = []
  let round = 1,
    clock = 45,
    center = 0,
    lane = 0,
    slide = 0,
    intro = 0,
    fromRadius = edge,
    arena = edge,
    fallAge = 0,
    retreat = 0,
    drift = 0,
    interval = 0,
    over = false,
    notice = 1.15
  let victor: Side | undefined
  const falling = new Set<Side>()
  const splashes: { x: number; z: number; age: number }[] = []
  const waterTime = 0.94
  function beginFall() {
    notice = 0
    fallAge = 0
    for (const f of fighters) f.danger = 0
    sound('down')
  }
  function fallStep(dt: number) {
    fallAge += dt
    for (const i of falling) {
      const f = fighters[i]
      const outward = (dt * 2.15) / Math.max(0.5, Math.hypot(f.x, f.z))
      f.x += f.x * outward
      f.z += f.z * outward
      f.fall = ease(fallAge / waterTime)
    }
    if (fallAge >= waterTime && !splashes.length) {
      for (const i of falling) {
        const { x, z } = fighters[i]
        splashes.push({ x, z: sideSign(i) * z, age: 0 })
      }
      sound('splash')
    }
    if (fallAge < waterTime + 0.68) return
    if (falling.size === 2) {
      interval = 1.75
      show(words('Empate · Repetimos ronda', 'Draw · Replay round'), interval)
      sound('bell')
    } else score(falling.has(0) ? 1 : 0, true)
  }
  let message = words('Ronda 1', 'Round 1')
  function show(m: LocalText, d = 0.55) {
    message = m
    notice = d
  }
  function sound(cue: RingSound['cue'], strength = 1, player?: number, call?: string) {
    if (sounds.length >= 32) sounds.shift()
    sounds.push({ cue, strength, player, call })
  }
  sound('bell')
  function cpu(i: Side, dt: number) {
    const f = fighters[i],
      other = fighters[opposite(i)]
    f.aiDelay -= dt
    if (f.cut || f.stagger > 0 || f.guardTime > 0 || f.cool > 0) return
    const hint =
      other.cut?.line ?? Math.atan2(Math.sin(other.lastLine), sideSign(i) * Math.cos(other.lastLine))
    if (other.attacks > f.read) {
      f.read = other.attacks
      if (Math.random() < level * 0.68) f.aiDelay = Math.min(f.aiDelay, 0.24 - level * 0.205)
    }
    if (f.aiDelay > 0) return
    if (f.stamina < 22) {
      f.guardAngle = half - hint
      f.guardTime = 0.68
      f.comboLeft = 0
      return
    }
    const r = Math.random()
    if (!f.comboLeft && !other.guarding && r < 0.18 + 0.31 * level) {
      f.guardAngle = half - hint + (Math.random() - 0.5) * (2.95 - 2.25 * level)
      f.guardTime = 0.33 + Math.random() * 0.49
      f.aiDelay = f.guardTime + 0.24 - 0.21 * level
      f.comboLeft = 1
    } else {
      const axis = other.tip.clone().sub(other.base)
      const line =
        other.guarding && Math.random() < level
          ? Math.atan2(axis.y, -axis.x)
          : [0, -half, half, half / 2, -half / 2, Math.PI][Math.floor(Math.random() * 6)]
      const fake = !f.comboLeft && r > 0.91
      armCut(f, line + (Math.random() - 0.5) * (0.86 - 0.55 * level), 0.36 + Math.random() * 0.55, fake)
      f.comboLeft = f.comboLeft ? f.comboLeft - 1 : fake || Math.random() < level * 0.54 ? 1 : 0
      f.aiDelay = f.comboLeft ? 0.51 : 1.55 - level * 0.97 + Math.random() * 0.65
    }
  }
  function score(i: Side, out: boolean) {
    victor = i
    wins[i]++
    interval = 1.85
    sound('crowd', 0.72)
    sound('bell')
    show(
      words(
        (out ? '¡Fuera! · ' : 'Tiempo · ') + slots[i].name,
        (out ? 'Ring out! · ' : 'Time · ') + slots[i].name,
      ),
      interval,
    )
    events.emit('score', i)
  }
  type Contact = NonNullable<ReturnType<typeof collision>>
  function intensity(a: Duelist, c: Contact, dt: number) {
    const speed = Math.min(c.relativeSpeed / dt, a.phone ? a.effort * 1.52 + 0.85 : 24)
    const quality = (0.7 + 0.3 * c.l) * (0.72 + 0.28 * clamp(a.charge / 0.94))
    return clamp((0.13 + 0.87 * clamp((speed - 1) / 18) ** 0.81 * quality) * a.fatigue)
  }
  function resolve(i: Side, c: Contact, power: number, push: number) {
    const j = opposite(i),
      a = fighters[i],
      b = fighters[j]
    const blocked = c.kind !== 'hit'
    sparks.push({ position: c.point, age: 0, strength: power, attacker: i, blocked })
    events.emit('hit', i)
    a.spent = true
    a.cool = 0.165
    a.recoil = blocked ? 0.14 : 0.042
    if (blocked) {
      sound('clash', power, i)
      sound('guard', power * 0.46, j)
      a.lock = c.kind === 'guard' ? 0.135 : 0.082
      a.stagger = 0.13
      a.cut = null
      a.kick = 0.094
      if (c.kind === 'clash') {
        b.spent = true
        b.cool = 0.165
        b.cut = null
        b.lock = 0.082
        b.stagger = 0.13
        b.kick = 0.094
        show(words('Cruce', 'Clash'))
      } else if (c.kind === 'guard') {
        a.stagger = a.exposed = 0.41
        a.cool = 0.46
        a.kick = 0.15
        a.twist = a.line.x * 0.28
        a.hp = Math.max(0, a.hp - 9)
        b.points++
        b.guardTime = Math.min(b.guardTime, 0.09)
        b.aiDelay = 0.095
        drift += sideSign(i) * 0.78
        show(words('¡Parada!', 'Parry!'))
      } else {
        drift += sideSign(j) * power * 1.35
        b.hp = Math.max(0, b.hp - power * 12)
        show(words('Desvío parcial', 'Glancing block'))
      }
      return
    }
    drift += sideSign(j) * push * 4.05
    a.hits++
    a.points += Math.round(2 + power * 3)
    b.hp = Math.max(0, b.hp - 34 * power)
    b.stagger = Math.max(b.stagger, 0.085 + 0.17 * power)
    b.kick = power * 0.2
    b.nod = -power * 0.41
    b.twist = -sideSign(j) * a.line.x * power * 0.47
    b.cut = null
    b.spent = true
    a.lock = 0.045
    sound('punch', power, i)
    sound('step', power, j)
    if (power > 0.72) sound('crowd', 0.42)
  }
  function tick(dt: number) {
    notice -= dt
    for (const spark of sparks) spark.age += dt
    while (sparks[0]?.age > 0.18) sparks.shift()
    for (const trail of trails) {
      for (const p of trail) p.age += dt
      while (trail.length && trail[0].age >= 0.21) trail.shift()
    }
    for (const p of splashes) p.age += dt
    if (falling.size && interval <= 0) {
      fallStep(dt)
      return
    }
    if (interval > 0) {
      interval -= dt
      if (interval > 0) return
      if (victor !== undefined && wins[victor] === 2) {
        over = true
        events.emit('win', victor)
        sound('win', 1, undefined, victor ? 'YOU LOSE' : 'YOU WIN')
        show(words('Victoria · ' + slots[victor].name, 'Victory · ' + slots[victor].name))
        return
      }
      round = 1 + wins[0] + wins[1]
      falling.clear()
      splashes.length = 0
      fallAge = slide = lane = retreat = 0
      fromRadius = arena
      intro = round === 3 ? 1.25 : 0.6
      clock = 45
      center = drift = 0
      victor = undefined
      for (const i of sides) {
        const p = fighters[i].phone
        fighters[i] = duelist()
        if (p) trackBlade(fighters[i], p)
        position(i, 0)
      }
      sound('bell')
      show(
        round === 3
          ? words('¡Desempate! · Ronda decisiva', 'Tiebreak · Final round')
          : words('Ronda ' + round, 'Round ' + round),
        intro + 0.35,
      )
      return
    }
    if (intro > 0) {
      intro = Math.max(0, intro - dt)
      if (round === 3) arena = 2.18 + (fromRadius - 2.18) * ease(intro / 1.25)
      for (const i of sides) position(i, dt)
      return
    }
    // Both fighters share the advancing line. Trades also push the pair
    // sideways, so both feet can reach the same circular rim together.
    center += drift * dt
    lane += slide * dt
    slide *= Math.exp(-dt * 5.2)
    if (retreat > 0) {
      const step = Math.min(retreat, dt * 0.89)
      const scale = 1 - step / Math.max(0.6, Math.hypot(center, lane))
      center *= scale
      lane *= scale
      retreat -= step
    }
    const distance = Math.hypot(lane, Math.abs(center) + 0.823)
    if (distance > arena - 0.16) {
      const scale = (arena - 0.16) / distance
      lane *= scale
      center = Math.sign(center) * Math.max(0, (Math.abs(center) + 0.823) * scale - 0.823)
      drift = slide = 0
    }
    drift *= Math.exp(-dt * 5.2)
    // Slide the wrist a little toward the exposed flank. Never rotate the
    // player's blade for them. Read both tips before moving either fighter.
    for (const i of sides) {
      const f = fighters[i],
        other = fighters[opposite(i)]
      const dx = -sideSign(i) * (other.tip.x - f.x)
      const dy = other.tip.y - 1.25 + f.duck
      const axis = f.tip.clone().sub(f.base).normalize()
      axis.x *= -sideSign(i)
      axis.z *= -sideSign(i)
      const xy = new V(clamp(dx * 0.65, -0.215, 0.215), clamp(dy * 0.65, -0.24, 0.47), 0)
      xy.addScaledVector(axis, -axis.dot(xy))
      f.coverOffset.lerp(xy, 1 - Math.exp(-dt * 30))
    }
    const attacks = sides.map((i) => {
      const f = fighters[i]
      if (slots[i].human < 0) cpu(i, dt)
      const hit = position(i, dt)
      if (!f.stagger) f.hp = Math.min(100, f.hp + dt * 9)
      f.rest = Math.max(0, f.rest - dt)
      f.exposed = Math.max(0, f.exposed - dt)
      if (!f.rest || f.guarding) f.stamina = Math.min(100, f.stamina + dt * (f.guarding ? 22 : 16))
      if (hit && !f.chain) sound('air', clamp(f.speed / 10))
      return hit
    })
    const hits = sides.map((i) =>
      attacks[i] ? collision(fighters[i], fighters[opposite(i)], attacks[opposite(i)]) : undefined,
    )
    // Snapshot both contacts, powers and balance before applying either impulse.
    const strikes = sides.map((i) => {
      const c = hits[i]
      if (!c) return
      const power = intensity(fighters[i], c, dt)
      return { i, c, power, push: power * (1 + (100 - fighters[opposite(i)].hp) * 0.005) }
    })
    const clash = strikes.find((s) => s?.c.kind === 'clash')
    const trade = strikes.every((s) => s?.c.kind === 'hit')
    if (clash && strikes.every((s) => !s || s.c.t >= clash.c.t)) {
      resolve(clash.i, clash.c, clash.power, 0)
    } else {
      for (const s of strikes) if (s && s.c.kind !== 'clash') resolve(s.i, s.c, s.power, s.push)
    }
    for (const i of sides) {
      constrainWrist(fighters[i], i, fighters[opposite(i)], dt)
      trace(i, attacks[i], dt)
    }
    if (trade) {
      const impulse = Math.min(strikes[0]!.push, strikes[1]!.push)
      slide += (Math.sign(lane) || 1) * impulse * 3.85
    }
    for (const i of sides) {
      const f = fighters[i],
        hit = strikes[opposite(i)]?.c.kind === 'hit'
      const radial = Math.hypot(lane, center + sideSign(i) * 0.823)
      if (hit) {
        f.pressure = 0.64
        retreat = 0
      }
      if (f.danger > 0) {
        if (hit) falling.add(i)
        f.danger = Math.max(0, f.danger - dt)
        if (!f.danger) retreat = 0.76
        if (radial < arena - 0.86) f.danger = 0
      } else if (f.pressure > 0 && radial >= arena - 0.4) f.danger = 2.05
      f.pressure = Math.max(0, f.pressure - dt)
    }
    if (falling.size) {
      beginFall()
      return
    }
    clock = Math.max(0, clock - dt)
    if (clock === 0) {
      const delta = fighters[0].points - fighters[1].points
      if (delta) score(delta > 0 ? 0 : 1, false)
      else if (notice <= 0) show(words('Punto de oro', 'Golden point'), 1)
    }
  }
  function position(i: Side, dt: number) {
    const f = fighters[i]
    f.x += lane - f.lane
    f.lane = lane
    f.wobble += (Math.max(ease(f.danger / 0.6), ease(f.exposed / 0.3)) - f.wobble) * (1 - Math.exp(-dt * 13))
    f.twist += f.wobble * Math.sin(clock * 12) * dt * 2.4
    f.stride = 0.263 + sideSign(i) * center
    if (!dt) f.z = 0.56 + f.stride
    return updateBlade(f, i, config.body?.get(i), dt)
  }
  for (const i of sides) position(i, 0)
  function frame(): GameFrame {
    return {
      fight: {
        duel: {
          radius: arena,
          danger: fighters.map((f) => f.danger > 0),
          falling: [...falling],
          splashes: splashes.map((p) => ({ ...p })),
        },
        wins: wins.slice(),
        round,
        seconds: Math.ceil(clock),
        count: 0,
        notice: notice > 0 || over ? message : undefined,
        impact: sparks.length ? { ...sparks[sparks.length - 1] } : undefined,
        sparks: sparks.map((s) => ({ ...s })),
        trails: trails.map((t) => t.map((p) => ({ ...p }))),
      },
      ringside: fighters.map(({ hp, stamina, hits, points, falls }) => ({
        hp,
        stamina,
        hits,
        points,
        falls,
      })),
      entities: fighters.map((f, i) => {
        const champion = victor === i
        return {
          ...avatar(
            'p' + i,
            slots[i],
            f.x,
            sideSign(i as Side) * f.z,
            champion
              ? 'boxing-victory'
              : victor !== undefined
                ? 'boxing-defeat'
                : f.stagger
                  ? 'recoil'
                  : f.guarding
                    ? 'block'
                    : '',
          ),
          yaw: i ? 0 : Math.PI,
          y: falling.has(i as Side) ? Math.max(-5.4, 0.85 * fallAge - 4.1 * (fallAge / waterTime) ** 2) : 0,
          body: config.body?.get(i),
          fall: f.fall,
          crouch: f.duck,
          gloves: f.hands.map((h) => h.point.clone()),
          sword: {
            lift: f.wobble * (0.16 + 0.052 * Math.sin(clock * 13)),
            rotation: snapshot(f.q),
            hand: f.hand,
            guarding: f.guarding,
          },
          boxing: {
            champion,
            ghost: i === 0 && slots[1].human < 0,
            pivot: f.pivot.clone(),
            rotation: snapshot(f.rotation),
            nod: f.nod,
            twist: f.twist,
            arms: f.hands.map((h) => ({
              shoulder: h.shoulder.clone(),
              wrist: h.wrist.clone(),
              elbow: h.elbow.clone(),
              rotation: snapshot(h.rotation),
            })),
          },
          expression: champion ? 'celebrate' : f.fall ? 'frustrated' : f.stagger ? 'surprised' : 'focus',
        }
      }),
      scores: slots.map((p, i) => ({
        label: p.name,
        character: p.character,
        value: wins[i] + ' ◆ · ' + fighters[i].points + ' pts',
      })),
      status: words('Ronda ' + round, 'Round ' + round),
      hint:
        notice > 0 || over
          ? message
          : words('Mantén y cruza la hoja para bloquear', 'Hold and cross the blade to block'),
      activePlayer: 0,
      finished: over,
      winner: over && victor !== undefined ? slots[victor].human : undefined,
      event: events.current,
    }
  }
  return {
    frame,
    drainRingSounds: () => sounds.splice(0),
    step(seconds) {
      const count = Math.ceil(seconds * 120)
      for (let n = 0; n < count && !over; n++) tick(seconds / count)
    },
    track(i, p) {
      if (slots[i]?.human === i) trackBlade(fighters[i], p)
    },
    act(i, a) {
      if (slots[i]?.human !== i || over || interval > 0 || falling.size || intro > 0) return
      const f = fighters[i]
      if (a.kind === 'guardon' || a.kind === 'guardoff') {
        f.lease = a.kind === 'guardon' ? 0.46 : 0
        f.safe = 0.052
      } else if (!f.phone && (a.kind === 'parry' || a.kind === 'brace')) {
        f.guardAngle = a.kind === 'brace' ? half : 0
        f.guardTime = 0.81
      } else if (Object.hasOwn(cuts, a.kind)) armCut(f, cuts[a.kind] + (a.aim < -0.25 ? Math.PI : 0), a.power)
    },
  }
}
