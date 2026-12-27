import { Vector3 as V } from 'three'
import type { GameConfig, GameFrame, GameEngine, RingSound, LocalText } from '../core/types'
import type { Quat } from '../motion/types'
import { teams, avatar, clamp, sideSign, opposite, skill, words, Events, type Side } from './sportTools'
import { sides, ease } from './boxingRig'
import {
  armCut,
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
  if (b.guarding || clash) {
    const bladeHit = contact(u, blade(b), 2 * radius)
    if (bladeHit && bladeHit.t <= (body?.t ?? 1)) {
      const axis = b.tip.clone().sub(b.base).normalize()
      // Compare the guard to the actual sweep in the defender's frontal plane.
      const across = Math.abs(axis.x * a.line.y - axis.y * a.line.x)
      if (clash || across > 0.39)
        return { ...bladeHit, kind: clash ? 'clash' : across > 0.73 ? 'guard' : 'partial' }
    }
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
  let impact: Fight['impact'],
    round = 1,
    clock = 45,
    center = 0,
    drift = 0,
    interval = 0,
    over = false,
    notice = 1.15
  let victor: Side | undefined, fallen: Side | undefined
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
    const hint = other.cut?.line ?? other.lastLine
    if (other.attacks > f.read) {
      f.read = other.attacks
      if (Math.random() < level * 0.68) f.aiDelay = Math.min(f.aiDelay, 0.24 - level * 0.205)
    }
    if (f.aiDelay > 0) return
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
    interval = 2.45
    if (out) {
      fallen = opposite(i)
      sound('down')
    }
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
  function resolve(i: Side, c: NonNullable<ReturnType<typeof collision>>, dt: number) {
    const j = opposite(i),
      a = fighters[i],
      b = fighters[j]
    // Never infer a power spike from catching up with a late phone packet.
    const speed = a.phone ? Math.min(c.relativeSpeed / dt, a.effort * 1.52 + 0.85) : c.relativeSpeed / dt
    const power = clamp(0.19 + 0.81 * (1 - Math.exp(-Math.max(0, speed - 1) * 0.178)) * (0.69 + 0.31 * c.l))
    const blocked = c.kind !== 'hit'
    impact = { position: c.point, age: 0, strength: power, attacker: i, blocked }
    events.emit('hit', i)
    a.spent = true
    a.cool = 0.165
    a.stamina = Math.max(0, a.stamina - 10)
    if (blocked) {
      sound('clash', power, i)
      sound('guard', power * 0.46, j)
      a.lock = 0.082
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
        b.points++
        b.aiDelay = 0.14
        drift += sideSign(i) * 0.78
        show(words('¡Parada!', 'Parry!'))
      } else {
        drift += sideSign(j) * power * 1.35
        b.hp = Math.max(0, b.hp - power * 12)
        show(words('Desvío parcial', 'Glancing block'))
      }
      return
    }
    const push = power * (1 + (100 - b.hp) * 0.006) * (0.72 + 0.0028 * a.stamina)
    drift += sideSign(j) * push * 4.75
    a.hits++
    a.points += Math.round(2 + power * 3)
    b.hp = Math.max(0, b.hp - 34 * power)
    b.stagger = 0.105 + 0.139 * power
    b.kick = power * 0.18
    b.nod = -power * 0.41
    b.twist = a.line.x * power * 0.47
    b.cut = null
    b.spent = true
    a.lock = 0.032
    sound('punch', power, i)
    sound('step', power, j)
    if (power > 0.72) sound('crowd', 0.42)
  }
  function tick(dt: number) {
    notice -= dt
    if (impact && (impact.age += dt) > 0.18) impact = undefined
    for (const trail of trails) {
      for (const p of trail) p.age += dt
      while (trail.length && trail[0].age >= 0.15) trail.shift()
    }
    if (interval > 0) {
      interval -= dt
      if (fallen !== undefined) fighters[fallen].fall = ease((2.45 - interval) / 0.62)
      if (interval > 0) return
      if (victor !== undefined && wins[victor] === 2) {
        over = true
        events.emit('win', victor)
        sound('win', 1, undefined, victor ? 'YOU LOSE' : 'YOU WIN')
        show(words('Victoria · ' + slots[victor].name, 'Victory · ' + slots[victor].name))
        return
      }
      round++
      clock = 45
      center = drift = 0
      victor = fallen = undefined
      for (const i of sides) {
        const p = fighters[i].phone
        fighters[i] = duelist()
        if (p) trackBlade(fighters[i], p)
        position(i, 0)
      }
      sound('bell')
      show(words('Ronda ' + round, 'Round ' + round), 0.88)
      return
    }
    center += drift * dt
    drift *= Math.exp(-dt * 5.2)
    // Slide the wrist a little toward the exposed flank. Never rotate the
    // player's blade for them. Read both tips before moving either fighter.
    for (const i of sides) {
      const f = fighters[i],
        other = fighters[opposite(i)]
      const dx = -sideSign(i) * (other.tip.x - f.x)
      const dy = other.tip.y - 1.25 + f.duck
      const axis = f.tip.clone().sub(f.base).normalize()
      const xy = new V(clamp(dx * 0.65, -0.215, 0.215), clamp(dy * 0.65, -0.24, 0.47), 0)
      xy.addScaledVector(axis, -axis.dot(xy))
      f.coverOffset.lerp(xy, 1 - Math.exp(-dt * 30))
    }
    const attacks = sides.map((i) => {
      const f = fighters[i]
      if (slots[i].human < 0) cpu(i, dt)
      const hit = position(i, dt)
      if (!f.stagger) f.hp = Math.min(100, f.hp + dt * 9)
      f.stamina = Math.min(100, f.stamina + dt * 13)
      if (hit) {
        if (!f.chain) sound('air', clamp(f.speed / 10))
        for (const k of sides) {
          const trail = trails[i * 2 + k]
          if (trail.length === 12) trail.shift()
          trail.push({
            position: f.tip.clone().lerp(f.base, k * 0.33),
            age: 0,
            strength: clamp(f.speed / 12),
          })
        }
      }
      f.chain = Number(hit)
      return hit
    })
    for (const i of sides) {
      const f = fighters[i]
      if (Math.hypot(f.z, f.x) >= edge) {
        score(opposite(i), true)
        return
      }
    }
    const hits = sides.map((i) =>
      attacks[i] ? collision(fighters[i], fighters[opposite(i)], attacks[opposite(i)]) : undefined,
    )
    const first = (hits[1]?.t ?? 2) < (hits[0]?.t ?? 2) ? 1 : 0
    const hit = hits[first]
    if (hits[0]?.kind === 'hit' && hits[1]?.kind === 'hit' && Math.abs(hits[0].t - hits[1].t) < 0.001) {
      // A true simultaneous trade must not favour the first seat.
      resolve(0, hits[0], dt)
      resolve(1, hits[1], dt)
    } else if (hit) resolve(first, hit, dt)
    clock = Math.max(0, clock - dt)
    if (clock === 0) {
      const delta = fighters[0].points - fighters[1].points
      if (delta) score(delta > 0 ? 0 : 1, false)
      else if (notice <= 0) show(words('Punto de oro', 'Golden point'), 1)
    }
  }
  function position(i: Side, dt: number) {
    const f = fighters[i]
    f.stride = 0.263 + sideSign(i) * center
    if (!dt) f.z = 0.56 + f.stride
    return updateBlade(f, i, config.body?.get(i), dt)
  }
  for (const i of sides) position(i, 0)
  function frame(): GameFrame {
    return {
      fight: {
        wins: wins.slice(),
        round,
        seconds: Math.ceil(clock),
        count: 0,
        notice: notice > 0 || over ? message : undefined,
        impact: impact && { ...impact },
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
          y: -f.fall * f.fall * 2,
          body: config.body?.get(i),
          fall: f.fall,
          crouch: f.duck,
          gloves: f.hands.map((h) => h.point.clone()),
          sword: { rotation: snapshot(f.q), hand: f.hand, guarding: f.guarding },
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
      if (slots[i]?.human !== i || over || interval > 0) return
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
