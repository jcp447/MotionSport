import { Vector3 } from 'three'
import type { MotionPose } from '../motion/types'
import type { Action, GameConfig, GameEngine, GameFrame } from '../core/types'
import { avatar, clamp, Events, opposite, sideSign, skill, teams, words, type Side } from './sportTools'

const punches = {
  jab: { lead: 0.21, cost: 8, recovery: 0.32, damage: 6 },
  hook: { lead: 0.34, cost: 15, recovery: 0.53, damage: 12 },
  uppercut: { lead: 0.44, cost: 21, recovery: 0.63, damage: 16 },
}
type Punch = keyof typeof punches
function fighter() {
  return {
    stride: 0,
    x: 0,
    z: 0.54,
    duck: 0,
    falls: 0,
    points: 0,
    chain: 0,
    combo: 0,
    phone: null as MotionPose | null,
    last: [new Vector3(), new Vector3()],
    seen: [false, false],
    guard: 0,
    low: false,
    fall: 0,
    rest: 0,
    impulse: 0,
    hp: 100,
    stamina: 100,
    hits: 0,
    cooldown: 0,
    defense: '',
    cover: 0,
    offset: 0,
    anim: 0,
    recoil: 0,
    pose: '',
    attack: null as {
      kind: Punch
      hand: number
      low: boolean
      lead: number
      delay: number
      power: number
      aim: number
    } | null,
  }
}
export function createGame(config: GameConfig): GameEngine {
  const slots = teams(config),
    fighters = [fighter(), fighter()],
    events = new Events()
  const difficulty = skill(config.difficulty) * (config.mode === 'training' ? 0.6 : 1)
  let clock = 40,
    round = 1,
    interval = 0,
    elapsed = 0,
    cpuWait = 1.15
  let down: Side | undefined,
    count = 0,
    rise = 0,
    end = ''
  const hands = ['right', 'left'] as const
  let finished = false,
    winner: number | undefined
  let message = words('Al centro del cuadrilátero', 'Meet in the ring')
  function finish(side?: Side) {
    winner = side === undefined ? undefined : slots[side].human
    finished = true
    message =
      side === undefined
        ? words('Empate', 'Draw')
        : words('Victoria de ' + slots[side].name, slots[side].name + ' wins')
    if (end) message = words(end + ' · ' + message.es, end + ' · ' + message.en)
    events.emit('win', undefined, 'bell', end || 'Decision')
  }
  events.emit('score', undefined, 'bell', 'Round one')
  function command(side: Side, a: Action, hand?: number) {
    if (down !== undefined) {
      if (side === down && !finished && fighters[side].rest <= 0) {
        rise += 0.37
        fighters[side].rest = 0.45
      }
      return
    }
    const f = fighters[side]
    if (finished || interval > 0 || f.cooldown > 0 || f.attack) return
    if (a.kind === 'advance' || a.kind === 'retreat') {
      f.stride = a.kind === 'advance' ? -0.11 : 0.31
      f.cooldown = 0.18
      return
    }
    const action = a.kind === 'lowguard' ? 'block' : a.kind === 'body' || a.kind === 'swing' ? 'jab' : a.kind
    if (action === 'block' || action === 'dodge') {
      const dodge = action === 'dodge',
        cost = dodge ? 14 : 6
      if (f.stamina < cost) return
      f.low = a.kind === 'lowguard'
      f.stamina -= cost
      f.defense = action
      f.cover = dodge ? 0.57 : 0.8
      f.offset = dodge ? (a.aim < 0 ? -0.65 : 0.65) : 0
      f.cooldown = f.cover + 0.18
      f.anim = f.cover
      f.pose = action
      return
    }
    const kind: Punch = action === 'hook' || action === 'uppercut' ? action : 'jab'
    const spec = punches[kind],
      p = clamp(a.power)
    if (f.stamina < spec.cost) {
      message = words('Recupera resistencia', 'Recover stamina')
      return
    }
    f.stamina -= spec.cost
    const lead = spec.lead * (1.1 - p * 0.28)
    f.attack = {
      kind,
      hand: hand ?? (kind === 'jab' ? 1 : 0),
      low: a.kind === 'body',
      lead,
      delay: lead,
      aim: clamp(a.aim, -1, 1),
      power: p,
    }
    f.pose = kind
    f.anim = lead + 0.21
    f.cooldown = lead + spec.recovery * 0.7
    f.defense = ''
    f.cover = 0
  }
  // The drawing and the hit test consume the same athlete-local glove centres.
  function glove(side: Side, i: number) {
    const f = fighters[side],
      b = config.body?.get(side),
      h = hands[i],
      s = i ? 1 : -1
    const v = new Vector3(0.21 * s, 1.37, 0.27)
    if (f.phone?.hand === h) {
      v.x += clamp(f.phone.q.y, -0.32, 0.32) * 0.45
      v.y -= clamp(f.phone.q.x, -0.45, 0.6) * 0.52
    }
    if (b) v.lerp(b[h].clone().add(new Vector3(0.205 * s, 1.29, 0)), b.confidence[h] * b.weight)
    if (f.cover && f.defense === 'block') v.set(0.13 * s, f.low ? 1.06 : 1.55, 0.29)
    const a = f.attack
    if (a && a.hand === i) {
      const t = clamp(a.delay < 0 ? 1 + a.delay / 0.16 : 1 - a.delay / a.lead),
        arc = Math.sin(Math.PI * t)
      v.lerp(
        new Vector3(0.4 * a.aim + s * 0.055, a.low ? 1.05 : 1.56, 0.84 + 0.04 * a.power),
        t * t * (3 - 2 * t),
      )
      if (a.kind === 'hook') v.x += s * 0.27 * arc
      if (a.kind === 'uppercut') v.y -= arc * 0.34
    }
    v.y -= f.duck
    return v
  }
  function impact(side: Side) {
    const f = fighters[side],
      other = opposite(side),
      target = fighters[other],
      a = f.attack!
    a.delay = 0
    const point = glove(side, a.hand),
      sign = sideSign(side)
    const dx = f.x - sign * point.x - target.x,
      dz = f.z + target.z - point.z
    const guards = [glove(other, 0), glove(other, 1)]
    const blocked =
      (target.guard > 0 || (target.cover > 0 && target.defense === 'block')) &&
      guards.some((g) => Math.hypot(dx - sign * g.x, point.y - g.y, dz - g.z) < 0.312)
    const miss =
      !blocked && Math.hypot(dx, point.y - (a.low ? 1.05 : 1.56) + target.duck, dz) > (a.low ? 0.425 : 0.38)
    const speed = 0.62 / a.lead
    let damage = miss
      ? 0
      : punches[a.kind].damage *
        (0.45 + 0.55 * a.power) *
        (0.82 + f.stamina / 560) *
        clamp(speed / 2, 0.84, 1.08)
    if (blocked) {
      damage *= 0.12
      target.stamina = Math.max(0, target.stamina - 5)
    }
    if (!miss && !blocked) {
      f.chain = f.combo > 0 ? f.chain + 1 : 1
      f.combo = 1.08
      damage *= 1 + Math.min(3, f.chain - 1) * 0.055
      f.hits++
      f.points += a.low ? 1 : 2
      if (a.low) target.stamina = Math.max(0, target.stamina - damage)
      target.recoil = Math.min(0.29, 0.11 + damage * 0.013)
      target.anim = 0.32
      if (!target.attack) target.pose = 'recoil'
    }
    target.hp = Math.max(0, target.hp - damage)
    message = miss ? words('Esquiva', 'Dodge') : blocked ? words('Guardia', 'Guard') : words('Impacto', 'Hit')
    if (f.chain > 1 && !miss && !blocked) message = words('Combo ×' + f.chain, 'Combo ×' + f.chain)
    events.emit(miss ? 'miss' : 'hit', miss ? undefined : side, miss ? 'air' : blocked ? 'guard' : 'punch')
    if (!target.hp) {
      down = other
      count = 0
      rise = 0
      target.falls++
      f.points += 5
      fighters.forEach((x) => {
        x.attack = null
        x.cover = 0
        x.cooldown = 0
        x.combo = 0
      })
      events.emit('score', other, 'down', 'Down')
    }
  }
  function track(i: number, p: MotionPose | null) {
    const f = fighters[i]
    if (!f) return
    const prev = f.phone
    f.phone = p
    if (!p || !prev || prev.epoch !== p.epoch || p.time - prev.time > 120) {
      f.impulse = 0
      return
    }
    if (p.time <= prev.time) return
    const dt = clamp((p.time - prev.time) / 1000, 0, 0.06),
      { x, y, z } = p.acceleration
    const thrust = Math.hypot(x, y, Math.max(0, z))
    f.impulse = f.impulse * Math.exp(-dt * 12) + dt * thrust
    if (f.impulse > 0.24 && thrust > 3 && f.rest <= 0) {
      const w = p.omega
      command(
        i as Side,
        {
          kind:
            y > Math.max(3, Math.abs(x), z)
              ? 'uppercut'
              : Math.abs(x) > Math.max(3, z)
                ? 'hook'
                : p.q.x > 0.23
                  ? 'body'
                  : 'jab',
          aim: clamp(p.q.y, -0.75, 0.75),
          spin: 0,
          power: clamp(0.19 + thrust * 0.05 + Math.hypot(w.x, w.y, w.z) * 0.035),
        },
        p.hand === 'right' ? 0 : 1,
      )
      f.rest = 0.29
      f.impulse = 0
    }
  }
  function observe(i: Side, dt: number) {
    const f = fighters[i],
      b = config.body?.get(i)
    f.rest = Math.max(0, f.rest - dt)
    f.guard = Math.max(0, f.guard - dt)
    f.combo -= dt
    const alpha = 1 - Math.exp(-dt * 17)
    f.x += (f.offset + (b ? clamp(b.tilt + b.shift, -0.48, 0.48) * b.weight : 0) - f.x) * alpha
    f.stride *= Math.exp(-dt * 1.6)
    f.z +=
      (0.54 +
        f.stride +
        f.recoil -
        (f.attack ? 0.08 : 0) -
        (b ? clamp(b.lean * 0.32, -0.18, 0.16) * b.weight : 0) -
        f.z) *
      alpha
    f.duck += ((b ? b.crouch * b.weight : 0) - f.duck) * alpha
    for (const [j, h] of hands.entries()) {
      if (!b || b.weight * b.confidence[h] < 0.48) {
        f.seen[j] = false
        continue
      }
      const v = b[h],
        prev = f.last[j]
      if (v.y > -0.22 && v.z < 0.34 && v.z > 0.05) f.guard = 0.1
      if (f.seen[j] && dt > 0 && v.z > 0.29 && v.z - prev.z > dt * 0.62) {
        const vel = v.clone().sub(prev).divideScalar(dt)
        command(
          i,
          {
            kind: v.y < -0.12 ? 'body' : vel.y > 1.3 ? 'uppercut' : Math.abs(vel.x) > 1.4 ? 'hook' : 'jab',
            aim: clamp(v.x, -0.75, 0.75),
            spin: 0,
            power: clamp(0.28 + vel.length() * 0.21),
          },
          j,
        )
      }
      f.seen[j] = true
      prev.copy(v)
    }
  }
  function cpu() {
    const caution = Math.random(),
      other = fighters[0],
      f = fighters[1]
    if (other.attack && caution < difficulty) {
      command(1, { kind: caution < 0.4 ? 'block' : 'dodge', power: 0.6, aim: Math.random() - 0.5, spin: 0 })
    } else if (f.stamina > 25) {
      const r = Math.random()
      command(1, {
        kind: r < 0.45 ? 'jab' : r < 0.82 ? 'hook' : 'uppercut',
        power: 0.45 + difficulty * Math.random(),
        aim: Math.random() - 0.5,
        spin: 0,
      })
    }
    cpuWait = 0.34 + (1 - difficulty) * 0.54 + Math.random() * 0.36
  }
  function step(dt: number) {
    if (finished || dt <= 0) return
    elapsed += dt
    if (down !== undefined) {
      const f = fighters[down]
      f.rest -= dt
      const old = Math.floor(count)
      count += dt
      if (old !== Math.floor(count)) events.emit('score', undefined, 'guard', String(Math.floor(count)))
      rise += dt * (slots[down].human < 0 ? 0.78 + difficulty * 0.34 : 0.84)
      const needed = 3 + 3 * f.falls
      f.fall = clamp(count * 3) * clamp((needed - rise) * 1.5)
      message = words(
        '¡Pulsa para levantarte! · ' + Math.floor(count),
        'Tap to get up · ' + Math.floor(count),
      )
      if (count >= 10 || (f.falls >= 3 && count > 1)) {
        end = f.falls >= 3 ? 'TKO' : 'KO'
        finish(opposite(down))
      } else if (rise >= needed) {
        f.fall = 0
        f.hp = 58
        f.stamina = 65
        down = undefined
        interval = 1
        message = words('¡En pie!', 'Up!')
      }
      return
    }
    if (interval > 0) {
      interval -= dt
      return
    }
    clock = Math.max(0, clock - dt)
    for (const side of [0, 1] as Side[]) {
      observe(side, dt)
      const f = fighters[side]
      f.cooldown = Math.max(0, f.cooldown - dt)
      f.cover = Math.max(0, f.cover - dt)
      f.anim = Math.max(0, f.anim - dt)
      f.recoil *= Math.exp(-6 * dt)
      if (!f.cover) {
        f.defense = ''
        f.offset *= Math.exp(-9 * dt)
      }
      if (!f.attack && !f.cover) f.stamina = Math.min(100, f.stamina + 12 * dt)
      if (f.attack) {
        const a = f.attack,
          prev = a.delay
        a.delay -= dt
        if (prev > 0 && a.delay <= 0) impact(side)
        if (down !== undefined) return
        if (a.delay < -0.16) f.attack = null
      }
    }
    if (slots[1].human < 0) {
      cpuWait -= dt
      if (cpuWait <= 0) cpu()
    }
    if (!clock) {
      if (round === (config.mode === 'training' ? 1 : 3)) {
        const points = fighters.map((f) => f.points)
        finish(points[0] === points[1] ? undefined : points[0] > points[1] ? 0 : 1)
      } else {
        round++
        events.emit('score', undefined, 'bell', 'Round ' + round)
        interval = 2
        clock = 40
        message = words('Descanso', 'Round break')
        fighters.forEach((f) => {
          f.stamina = Math.min(100, f.stamina + 30)
          f.attack = null
          f.cover = 0
        })
      }
    }
  }
  function frame(): GameFrame {
    const time = String(Math.ceil(clock)).padStart(2, '0')
    return {
      ringside: fighters.map(({ hp, stamina, falls }) => ({ hp, stamina, falls })),
      entities: fighters.map((f, i) => ({
        ...avatar(
          'p' + i,
          slots[i],
          f.x,
          sideSign(i as Side) * f.z,
          finished && winner !== slots[i].human ? 'boxing-defeat' : f.anim > 0 ? f.pose : '',
        ),
        gloves: [glove(i as Side, 0), glove(i as Side, 1)],
        body: config.body?.get(i),
        fall: f.fall,
        crouch: f.duck,
        expression: f.fall ? ('frustrated' as const) : ('focus' as const),
      })),
      scores: fighters.map((f, i) => ({
        label: slots[i].name,
        character: slots[i].character,
        value: '♥ ' + Math.ceil(f.hp) + ' · ⚡ ' + Math.round(f.stamina),
      })),
      status: words('Asalto ' + round + ' · 0:' + time, 'Round ' + round + ' · 0:' + time),
      hint:
        down !== undefined || interval > 0 || finished || events.current
          ? message
          : words(
              'Jab rápido, gancho potente. Bloquea o esquiva para recuperar tiempo.',
              'Jab for speed, hook for power. Block or dodge to buy time.',
            ),
      activePlayer: 0,
      finished,
      winner,
      event: events.current,
    }
  }
  return {
    track,
    act: (index, a) => {
      if (index >= 0 && index < slots.length && slots[index].human === index) command(index as Side, a)
    },
    frame,
    step,
  }
}
