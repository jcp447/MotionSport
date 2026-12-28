import { Vector3 } from 'three'
import type { MotionPose, Quat } from '../motion/types'
import type { Action, GameConfig, GameEngine, GameFrame, LocalText, RingSound } from '../core/types'
import { avatar, clamp, Events, opposite, sideSign, skill, teams, words, type Side } from './sportTools'
import {
  fighter,
  hands,
  sides,
  punches,
  position,
  local,
  solveGlove,
  stance,
  sweep,
  ease,
  gloveRadius,
  type Stroke,
  type Punch,
  type Fighter,
} from './boxingRig'

// Replays use structuredClone, which drops the accessors on THREE.Quaternion.
const snapshot = ({ x, y, z, w }: Quat) => ({ x, y, z, w })

// Arcade clock: three displayed minutes in 70 seconds of active fighting.
const roundSeconds = 70
const radii = [0.251, 0.204, 0.212]
const labels = {
  jab: words('Jab', 'Jab'),
  straight: words('Directo', 'Cross'),
  hook: words('Crochet', 'Hook'),
  uppercut: words('Uppercut', 'Uppercut'),
}
export function createGame(config: GameConfig): GameEngine {
  const slots = teams(config),
    fighters = [fighter(), fighter()],
    events = new Events()
  const difficulty = skill(config.difficulty) * (config.mode === 'training' ? 0.56 : 1)
  const sounds: RingSound[] = []
  let round = 1,
    clock = roundSeconds,
    interval = 0,
    down: Side | undefined,
    count = 0,
    rise = 0
  let finished = false,
    winner: number | undefined,
    champion: Side | undefined,
    notice = 0
  let flash: NonNullable<GameFrame['fight']>['impact']
  const traces = Array.from({ length: 4 }, () => [] as NonNullable<GameFrame['fight']>['trails'][number])
  let message = words('Al centro del cuadrilátero', 'Meet in the ring')
  function show(text: LocalText, seconds = 0.65) {
    message = text
    notice = seconds
  }
  function sound(cue: RingSound['cue'], strength = 1, call?: string, player?: number) {
    if (sounds.length >= 32) sounds.shift()
    sounds.push({ cue, strength, call, player })
  }
  function bell() {
    sound('bell', 1, 'Round ' + round)
    events.emit('score', undefined, 'bell')
  }
  bell()
  function reset() {
    for (const f of fighters) {
      f.restTime = 1
      f.repetition = 0
      f.drive.setScalar(0)
      f.defense = ''
      f.cover = f.stride = f.stagger = f.offset = f.combo = f.nod = f.twist = f.kick = 0
      for (const h of f.hands) {
        h.stroke = null
        h.depth = h.extension = 0
        h.sample = -1
        h.returning = false
        h.seen = h.ready = false
        h.cooldown = 0
        h.velocity.setScalar(0)
      }
    }
  }
  function finish(side?: Side, method = '') {
    finished = true
    champion = side
    winner = side === undefined ? undefined : slots[side].human
    if (side === undefined) show(words('Empate', 'Draw'))
    else {
      const name = slots[side].name
      show(words((method || 'Puntos') + ' · Gana ' + name, (method || 'Points') + ' · ' + name + ' wins'))
    }
    const focus = Math.max(
      0,
      config.players.findIndex((p) => p.id === 'local'),
    )
    const call = side === undefined ? undefined : side === focus ? 'YOU WIN' : 'YOU LOSE'
    events.emit('win', undefined, 'win', call)
    sound('win', 1, call)
    reset()
  }
  function getUp(i: Side) {
    const f = fighters[i]
    if (down !== i || count >= 10 || count < 0.65 || f.recovery > 0) return
    f.recovery = 0.42
    rise += 0.47
  }
  function start(
    i: Side,
    j: number,
    kind: Punch,
    source: Stroke['source'],
    power: number,
    aim: number,
    low: boolean,
  ) {
    const f = fighters[i],
      h = f.hands[j],
      spec = punches[kind]
    if (finished || interval > 0) return
    if (down !== undefined) {
      getUp(i)
      return
    }
    if (h.stroke || h.cooldown > 0 || f.stagger > 0.18) return
    power = clamp(power)
    const repeated = f.lastHand === j && f.lastKind === kind && f.restTime < 0.63
    const rush = f.restTime < 0.14
    const streak = repeated || rush ? Math.min(4, f.repetition + 1) : Math.max(0, f.repetition - 1)
    const costScale = spec.cost * (1 + streak * 0.29)
    const cost = costScale * (0.65 + 0.45 * power)
    if (f.stamina < cost) return
    f.stamina -= cost
    f.repetition = streak
    f.lastHand = j
    f.lastKind = kind
    f.restTime = 0
    // Aim into the selected zone, never pull a dodging target back into reach.
    // The target stays in the boxer's lane; only small stance errors are corrected.
    const lateral = clamp(aim, -1, 1) * 0.102 + (j ? 1 : -1) * (kind === 'hook' ? 0.085 : 0.032)
    const target = new Vector3(
      lateral + sideSign(i) * clamp(f.x, -0.16, 0.16),
      (low ? 1.055 : 1.635) - f.duck * 0.25,
      0.89,
    )
    f.attacks++
    if (!low) f.high++
    traces[i * 2 + j].length = 0
    h.stroke = {
      kind,
      source,
      power: clamp(power),

      low,
      age: 0,
      duration: spec.duration * (1.14 - 0.28 * power),
      origin: h.point.clone(),
      target,
      costScale,
      spent: false,
    }
    h.ready = false
    sound('air', 0.28 + power * 0.54)
  }
  // The peak often arrives after gesture onset. Charge only the incremental
  // effort and preserve elapsed phase when shortening the strike.
  function strengthen(f: Fighter, a: Stroke, effort: number) {
    if (a.spent || a.source === 'button' || a.age >= a.duration || effort <= a.power) return
    f.stamina = Math.max(0, f.stamina - a.costScale * 0.45 * (effort - a.power))
    const duration = punches[a.kind].duration * (1.14 - 0.28 * effort)
    a.age *= duration / a.duration
    a.duration = duration
    a.power = effort
  }
  function command(i: Side, a: Action, hand?: number, low = false) {
    if (finished || interval > 0) return
    if (down !== undefined) {
      getUp(i)
      return
    }
    const f = fighters[i],
      k = a.kind
    if (k === 'advance' || k === 'retreat') {
      if (f.stepWait > 0) return
      f.stepWait = 0.34
      f.stride = k === 'advance' ? -0.105 : 0.39
      sound('step', 0.65)
    } else if (['block', 'lowguard', 'dodge'].includes(k)) {
      const dodge = k === 'dodge',
        cost = dodge ? 10 : 3
      if (f.stamina < cost || f.stagger > 0.19 || f.cover > 0.37) return
      f.cover = dodge ? 0.44 : 0.68
      f.defense = k
      f.stamina -= cost
      f.offset = dodge ? (a.aim < 0 ? -0.67 : 0.67) : 0
      if (dodge) sound('step', 0.43)
    } else if (['jab', 'straight', 'swing', 'body', 'hook', 'uppercut'].includes(k)) {
      const lead = (f.phone?.hand ?? config.body?.get(i)?.hand) === 'left' ? 0 : 1
      const j = hand ?? (k === 'jab' || k === 'body' ? lead : 1 - lead)
      const kind = k === 'hook' || k === 'uppercut' ? k : j === lead ? 'jab' : 'straight'
      start(i, j, kind, 'button', a.power, a.aim, low || k === 'body')
    }
  }

  // Integrate only contiguous samples from the calibrated, dominant grip.
  function track(i: number, p: MotionPose | null) {
    if ((i !== 0 && i !== 1) || finished || !slots[i] || slots[i].human !== i) return
    const f = fighters[i],
      prev = f.phone
    if (p && prev && prev.epoch === p.epoch && p.time <= prev.time) return
    f.phone = p
    f.phoneAge = 0
    if (!prev || !p || prev.epoch !== p.epoch || p.hand !== prev.hand || p.time - prev.time > 125) {
      f.drive.setScalar(0)
      f.phoneReady = true
      f.retract = 0
      return
    }
    const dt = Math.min(0.06, (p.time - prev.time) * 0.001)
    const accel = new Vector3().copy(p.acceleration).clampLength(0, 27)
    const decay = Math.exp(-dt * 8)
    f.drive.multiplyScalar(decay)
    // Only integrate intervals with consistent direction. An isolated sample
    // does not establish how long the acceleration has been acting.
    const sustained = accel.dot(prev.acceleration) > 0
    if (sustained) f.drive.addScaledVector(accel, (1 - decay) / 8)
    const { x, y, z } = f.drive
    const impulse = Math.hypot(x, Math.max(0, y), Math.max(0, z))
    const spin = Math.min(10, new Vector3().copy(p.omega).length())
    // Braking at the end of a retraction can look like a second cross.
    // Wait for the return impulse to settle before rearming the phone.
    f.retract = z < -0.15 ? 0.115 : Math.max(0, f.retract - dt)
    if (impulse < 0.105 && !f.retract) f.phoneReady = true
    const j = p.hand === 'right' ? 0 : 1,
      h = f.hands[j]
    const b = config.body?.get(i)
    const visible = b && b.weight * b.confidence[p.hand] > 0.56
    const effort = clamp(0.17 + impulse * 0.89 + spin * 0.023)
    if (h.stroke && h.stroke.source !== 'button' && !h.stroke.spent) {
      strengthen(f, h.stroke, effort)
    }
    if (impulse < 0.19 || !f.phoneReady || accel.length() < 2.1 || z < -0.055) return
    if (f.retract || !sustained) return
    if (down !== undefined) {
      getUp(i)
      f.phoneReady = false
      return
    }
    const direct = z > 0.19 && z > Math.max(Math.abs(x), Math.abs(y)) && accel.z > 1.5
    if (visible && h.returning && !direct) return
    if (visible && b[p.hand].z > 0.46 && !h.ready && !h.stroke) return
    f.phoneReady = false
    if (h.stroke) return
    const direction = new Vector3(0, 0, 1).applyQuaternion(p.q)
    // Fuse only the active wrist. Gyro speed alone cannot authorize a punch.
    const motion = f.drive.clone()
    if (visible && h.seen && h.velocity.z >= 0)
      motion.addScaledVector(h.velocity.clone().clampLength(0, 3), 0.055)
    const lateral = Math.abs(motion.x)
    const kind =
      motion.y > Math.max(0.15, motion.z, lateral)
        ? 'uppercut'
        : lateral > Math.max(0.15, motion.z)
          ? 'hook'
          : 'straight'
    const lift = kind === 'uppercut' ? clamp(motion.y * 0.42, 0, 0.24) : 0
    const low = visible ? b[p.hand].y + lift < -0.105 : direction.y < -0.26
    start(i, j, kind, 'phone', effort, direction.x + 0.26 * x, low)
  }
  function camera(i: Side, dt: number) {
    const b = config.body?.get(i),
      f = fighters[i]
    for (const j of sides) {
      const h = f.hands[j],
        hand = hands[j]
      if (!b || b.weight * b.confidence[hand] < 0.52) {
        h.depth = h.extension = 0
        h.sample = -1
        h.returning = false
        h.seen = h.ready = false
        h.velocity.setScalar(0)
        continue
      }
      const wrist = b[hand]
      const track = config.body?.tracks.get(i)
      // Shoulder-relative reach from the elbow angle. Use it only as
      // corroboration of forward travel, never on a new/lost skeleton.
      if (track && track.at !== h.sample) {
        const k = j === 0 ? 12 : 11
        const [shoulder, elbow, fist] = [k, k + 2, k + 4].map((n) => track.world[n])
        const good =
          !track.lost &&
          !track.locked &&
          Math.min(shoulder.visibility, elbow.visibility, fist.visibility) > 0.62
        const upper = new Vector3().copy(elbow).sub(shoulder)
        const lower = new Vector3().copy(fist).sub(elbow)
        const extension = upper.clone().add(lower).length() / Math.max(0.15, upper.length() + lower.length())
        const dtSample = (track.at - h.sample) / 1000
        if (good && h.sample >= 0 && dtSample > 0 && dtSample < 0.24 && wrist.z > 0.12 && lower.z < -0.035) {
          const opening = extension - h.extension
          const depth = Math.sqrt(Math.max(0, (0.65 * extension) ** 2 - wrist.x ** 2 - wrist.y ** 2))
          h.depth = clamp(h.depth + opening * 0.85, 0, Math.min(0.19, Math.max(0, depth - wrist.z)))
        } else h.depth = 0
        h.extension = extension
        h.sample = good ? track.at : -1
      }
      const v = wrist.clone()
      v.z += h.depth
      if (h.seen) {
        const delta = v.clone().sub(h.camera)
        if (delta.length() > 0.55) h.ready = false
        h.velocity.lerp(delta.divideScalar(dt).clampLength(0, 9), 1 - Math.exp(-dt * 36))
        const vel = h.velocity,
          speed = vel.length()
        if (vel.z < -0.36) h.returning = true
        if (v.z < 0.37 && speed < 0.58 && !h.stroke) {
          h.ready = true
          h.returning = false
          h.guardX = v.x
          h.guardY = v.y
          h.rest = v.z
        }
        if (h.returning && v.z < 0.34 && vel.z > 0.24 && !h.stroke) {
          h.returning = false
          h.ready = true
        }
        if (h.returning) h.rest = Math.min(h.rest, v.z)
        const arc = Math.max(vel.y, Math.abs(vel.x))
        // An inward sweep or rising fist may travel almost entirely in
        // the image plane. Require travel from guard as well as velocity.
        const inward = j === 0 ? vel.x : -vel.x
        const shortArc =
          (inward > 1.05 || (vel.y > 1.05 && v.z - h.rest > 0.035)) &&
          vel.z > -0.08 &&
          Math.hypot(v.x - h.guardX, v.y - h.guardY) > 0.085
        if (
          h.ready &&
          !h.returning &&
          ((shortArc && v.z > 0.19) ||
            (v.z > 0.245 &&
              ((vel.z > 0.42 && v.z - h.rest > 0.052) || (arc > 1.15 && vel.z > -0.12 && v.z > 0.34))))
        ) {
          h.ready = false
          const kind =
            vel.y > Math.max(0.9, vel.z * 0.8, Math.abs(vel.x))
              ? 'uppercut'
              : Math.abs(vel.x) > Math.max(0.88, vel.z * 0.78)
                ? 'hook'
                : hand === b.hand
                  ? 'straight'
                  : 'jab'
          start(
            i,
            j,
            kind,
            'camera',
            clamp(0.13 + speed * 0.19),
            v.x * 2 + vel.x * 0.1,
            v.y + (kind === 'uppercut' ? Math.min(0.25, vel.y * 0.13) : 0) < -0.105,
          )
        }
        if (h.stroke && h.stroke.source !== 'button' && !h.stroke.spent)
          strengthen(f, h.stroke, clamp(speed * 0.19))
      } else {
        h.ready = v.z < 0.35
        h.guardX = v.x
        h.guardY = v.y
        h.rest = v.z
      }
      h.seen = true
      h.camera.copy(v)
    }
  }

  let think = 0.75,
    react = -1,
    counter = 0,
    combo = 0,
    nextHand = 1
  function cpu(dt: number) {
    const f = fighters[1],
      user = fighters[0]
    think -= dt
    if (react > 0) react = Math.max(0, react - dt)
    counter -= dt
    const threat = user.hands.find((h) => h.stroke && !h.stroke.spent)
    if (!threat) react = -1
    else if (react === -1) react = 0.037 + (1 - difficulty) * 0.18
    else if (react === 0) {
      react = -2
      if (Math.random() < 0.24 + 0.73 * difficulty) {
        const high = user.high / Math.max(1, user.attacks)
        const low = Math.random() < difficulty ? threat.stroke!.low : high < 0.43
        const dodge = Math.random() < 0.33
        command(1, {
          kind: dodge ? 'dodge' : low ? 'lowguard' : 'block',
          aim: Math.random() - 0.5,
          power: 0,
          spin: 0,
        })
        counter = 0.125 + 0.19 * (1 - difficulty)
        think = counter
        combo = 0
      }
    }
    if (think > 0 || f.stagger > 0.12 || counter > 0) return
    if (f.stamina < 23) {
      command(1, { kind: Math.random() < 0.5 ? 'retreat' : 'block', power: 0, aim: 0, spin: 0 })
      think = 0.85
      return
    }
    // A proactive guard occasionally anticipates a recurring head/body pattern.
    if (!combo && f.cover <= 0 && !threat && Math.random() < 0.14) {
      command(1, { kind: user.high * 2 >= user.attacks ? 'block' : 'lowguard', aim: 0, power: 0, spin: 0 })
    }
    const guard = user.hands.filter((h) => h.guarding)
    const low = guard.length && Math.random() < difficulty ? guard[0].point.y > 1.32 : Math.random() < 0.27
    const r = Math.random()
    const kind = r < 0.53 ? 'jab' : r < 0.82 ? 'hook' : 'uppercut'
    const aim = clamp(
      ((low ? user.zones[1] : user.zones[0]).x - f.x) / 0.48 + (Math.random() - 0.5) * (1.55 - difficulty),
      -1,
      1,
    )
    command(1, { kind, power: 0.38 + 0.57 * Math.random(), aim, spin: 0 }, nextHand, low)
    nextHand = 1 - nextHand
    if (combo < 2 && Math.random() < 0.08 + 0.54 * difficulty) {
      combo++
      think = 0.23 + Math.random() * 0.15
    } else {
      combo = 0
      think = 0.59 + (1 - difficulty) * 0.83 + Math.random() * 0.48
    }
  }
  function impact(
    i: Side,
    h: Fighter['hands'][number],
    zone: number,
    speed: number,
    normal: Vector3,
    contact: Vector3,
  ) {
    const a = h.stroke!,
      f = fighters[i],
      other = opposite(i),
      target = fighters[other]
    a.spent = true
    a.contact = local(f, i, h.world)
    a.age = a.duration - 0.026
    const blocked = zone < 0,
      head = zone === 0
    const energy = clamp(0.79 + speed * 0.038, 0.76, 1.04)
    const force = (0.38 + 0.62 * a.power) * (0.76 + (0.24 * f.stamina) / 100) * energy
    let damage = punches[a.kind].damage * force
    flash = {
      age: 0,
      attacker: i,
      strength: force,
      position: contact.addScaledVector(normal, -gloveRadius),
      blocked,
    }
    if (blocked) {
      damage *= (a.kind === 'hook' ? 0.155 : 0.135) + 0.2 * clamp((20 - target.stamina) / 20)
      target.stamina = Math.max(0, target.stamina - 2 - force * 5)
      show(words('Guardia', 'Guard'), 0.36)
    } else {
      f.chain = f.combo > 0 ? f.chain + 1 : 1
      f.combo = 0.97
      f.hits++
      f.points += head ? 2 : 1
      if (!head) {
        target.stamina = Math.max(0, target.stamina - damage * 1.15)
        target.wind = 0.31 + 0.17 * force
      }
      target.stagger = 0.13 + 0.135 * force
      target.nod = (head ? -0.39 : 0.22) * force * (a.kind === 'uppercut' ? 1.25 : 1)
      target.twist =
        (clamp(normal.x * sideSign(i), -0.75, 0.75) * 0.59 + (h === f.hands[0] ? 0.21 : -0.21)) *
        force *
        (a.kind === 'hook' ? 1.45 : 0.8)
      show(f.chain > 1 ? words('Combo ×' + f.chain, 'Combo ×' + f.chain) : labels[a.kind], 0.42)
      if (f.chain === 3 || force > 0.93) sound('crowd', 0.5)
    }
    target.kick = (blocked ? 0.047 : head ? 0.18 : 0.125) * force
    target.hp = Math.max(0, target.hp - damage)
    events.emit('hit', i, blocked ? 'guard' : 'punch')
    sound(blocked ? 'guard' : 'punch', force, undefined, i)
    if (target.hp <= 0) {
      down = other
      count = rise = 0
      target.falls++
      target.stamina = Math.max(0, target.stamina - 6)
      f.points += 5
      reset()
      events.emit('score', undefined, 'down', 'Down')
      sound('crowd', 0.9, 'Down')
      show(words('¡Derribo!', 'Down!'))
    }
  }

  function collide(i: Side, j: number, dt: number) {
    const f = fighters[i],
      h = f.hands[j],
      t = fighters[opposite(i)]
    const a = h.stroke
    const move = h.world.clone().sub(h.previous)
    let first = Infinity,
      zone = 0,
      from = t.oldZones[0],
      to = t.zones[0],
      radius = 0
    function test(k: number, old: Vector3, next: Vector3, r: number) {
      const hit = sweep(h.previous, h.world, old, next, r)
      if (hit < first) {
        first = hit
        zone = k
        from = old
        to = next
        radius = r
      }
    }
    for (const g of t.hands) if (g.guarding) test(-1, g.previous, g.world, 2 * gloveRadius)
    for (let k = 0; k < 3; k++) test(k, t.oldZones[k], t.zones[k], gloveRadius + radii[k])
    if (first === Infinity) {
      // A separating glove can start a step inside a moving target.
      // Resolve penetration without awarding an impact on the way out.
      for (let k = 0; k < 3; k++) {
        const limit = radii[k] + gloveRadius
        if (h.world.distanceToSquared(t.zones[k]) >= limit * limit) continue
        const axis = h.world.clone().sub(t.zones[k])
        if (axis.lengthSq() < 1e-8) axis.set(0, 0, sideSign(i))
        h.world.copy(t.zones[k]).addScaledVector(axis.normalize(), limit)
      }
      return
    }
    const normal = h.previous.clone().lerp(h.world, first).sub(from.clone().lerp(to, first)).normalize()
    h.world.copy(to).addScaledVector(normal, radius)
    if (!a || a.spent || a.age > a.duration || a.age < 0.08 * a.duration) return
    const relative = move.clone().sub(to.clone().sub(from))
    const speed = -relative.dot(normal) / dt
    if (speed < 0.1 || -move.dot(normal) / dt < 0.08) return
    impact(
      i,
      h,
      zone,
      Math.max(0, speed),
      normal,
      from.clone().lerp(to, first).addScaledVector(normal, radius),
    )
  }
  function update(i: Side, dt: number) {
    const f = fighters[i]
    f.phoneAge += dt
    if (f.phoneAge > 0.045) f.drive.multiplyScalar(Math.exp(-dt * 13))
    f.combo -= dt
    f.stepWait -= dt
    f.stagger -= dt
    f.wind -= dt
    f.cover -= dt
    f.stride *= Math.exp(-dt * (f.stride > 0 ? 1.55 : 1.83))
    f.kick *= Math.exp(-dt * 6)
    f.twist *= Math.exp(-dt * 6.2)
    f.nod *= Math.exp(-dt * 7)
    for (const h of f.hands) {
      h.cooldown -= dt
      const a = h.stroke
      if (!a) continue
      a.age += dt
      if (a.age > a.duration + 0.165) {
        h.stroke = null
        h.cooldown = 0.062
        if (!a.spent) {
          events.emit('miss')
          sound('whiff', 0.32 + 0.55 * a.power)
          show(words('Al aire', 'Miss'), 0.25)
        }
      }
    }
    f.restTime += dt
    if (f.restTime > 0.72) f.repetition = 0
    if (f.stagger <= 0 && f.wind <= 0 && !f.hands.some((h) => h.stroke))
      f.stamina = Math.min(100, f.stamina + dt * (f.cover > 0 ? 11 : f.restTime > 0.62 ? 24 : 16))
    const b = config.body?.get(i)
    stance(f, i, b, dt)
    for (const j of sides) position(f, i, j, b, dt)
  }
  function countDown(dt: number) {
    const i = down!,
      f = fighters[i]
    const before = count
    count += dt
    // Let both boxers settle back into position instead of freezing the final punch.
    for (const k of sides) {
      const actor = fighters[k]
      actor.phoneAge += dt
      stance(actor, k, undefined, dt)
      for (const j of sides) {
        position(actor, k, j, undefined, dt)
        solveGlove(actor, k, j)
      }
    }
    f.recovery -= dt
    if (before < 0.52 && count >= 0.52) sound('down')
    const n = Math.floor(count)
    if (slots[i].human >= 0 && count > 0.8) {
      const b = config.body?.get(i)
      if (b && b.weight > 0.55 && hands.some((key) => b.confidence[key] > 0.55 && b[key].y > 0.22)) getUp(i)
    }
    // Recovery has the same passive rate for both corners. The CPU tries to
    // raise its guard during the count, but may be too tired to try twice.
    if (slots[i].human < 0 && n > Math.floor(before) && (n === 2 || (n === 4 && f.stamina > 30))) getUp(i)
    const recoveryRate = 0.85
    rise += dt * recoveryRate
    const needed = 3 + 3 * f.falls
    // Only begin the rise once there is enough time to finish before ten.
    const recoverable = rise + (10 - count) * recoveryRate >= needed
    f.fall = ease(count / 0.59) * (f.falls >= 3 || !recoverable ? 1 : ease((needed - rise) / 1.3))
    if (count >= 10.74 || (f.falls >= 3 && count > 1.2)) {
      f.fall = 1
      finish(opposite(i), f.falls >= 3 ? 'TKO' : 'KO')
    } else if (count < 10 && rise >= needed) {
      f.hp = 54
      f.stamina = 68
      f.fall = 0
      down = undefined
      interval = 1.1
      think = 0.65
      show(words('¡En pie!', 'Up!'))
      sound('crowd', 0.52)
    } else if (n >= 1) {
      if (n > Math.floor(before) && n <= 10) sound('count', 0.46, String(n))
      show(
        words(
          slots[i].name + (slots[i].human >= 0 ? ' · Eleva la guardia o pulsa' : ''),
          slots[i].name + (slots[i].human >= 0 ? ' · Raise guard or tap' : ''),
        ),
      )
    }
  }

  function step(seconds: number) {
    if (finished || seconds <= 0) return
    if (flash) flash = flash.age + seconds > 0.32 ? undefined : { ...flash, age: flash.age + seconds }
    for (const trace of traces) {
      for (let k = trace.length - 1; k >= 0; k--) {
        const point = trace[k]
        if (point.age + seconds > 0.19 + 0.13 * point.strength) {
          trace.splice(k, 1)
          continue
        }
        trace[k] = { ...point, age: point.age + seconds }
      }
    }
    notice -= seconds
    if (down !== undefined) {
      countDown(seconds)
      return
    }
    if (interval > 0) {
      for (const i of sides) {
        update(i, seconds)
        for (const j of sides) solveGlove(fighters[i], i, j)
      }
      interval -= seconds
      if (interval <= 0 && clock === roundSeconds) bell()
      return
    }
    for (const i of sides) if (slots[i].human >= 0) camera(i, seconds)
    if (slots[1].human < 0) cpu(seconds)
    const steps = Math.ceil(seconds * 120),
      dt = seconds / steps
    for (let n = 0; n < steps; n++) {
      for (const i of sides) update(i, dt)
      for (const i of sides)
        for (const j of sides) {
          const swing = fighters[i].hands[j].stroke
          const moving = swing && !swing.spent && swing.age <= swing.duration
          collide(i, j, dt)
          solveGlove(fighters[i], i, j)
          const h = fighters[i].hands[j]
          if (moving) {
            const speed = h.world.distanceTo(h.previous) / dt
            const trace = traces[i * 2 + j]
            if (
              speed > 0.65 &&
              (trace.length === 0 || trace[trace.length - 1].age > seconds - (n + 1) * dt + 0.007)
            ) {
              trace.push({
                position: h.world.clone(),
                age: seconds - (n + 1) * dt,
                strength: clamp(0.34 + 0.33 * swing.power + speed / 18),
              })
              if (trace.length > 40) trace.shift()
            }
          }
          if (down !== undefined) return
        }
    }
    clock = Math.max(0, clock - seconds)
    if (clock <= 0) {
      reset()
      if (round === (config.mode === 'training' ? 1 : 3)) {
        const delta = fighters[0].points - fighters[1].points
        finish(!delta ? undefined : delta > 0 ? 0 : 1)
      } else {
        round++
        interval = 2.6
        clock = roundSeconds
        show(words('Descanso', 'Break'), interval)
        sound('bell')
        for (const f of fighters) f.stamina = Math.min(100, f.stamina + 30)
      }
    }
  }
  for (const i of sides) {
    update(i, 0)
    for (const j of sides) solveGlove(fighters[i], i, j)
  }
  function frame(): GameFrame {
    const seconds = Math.ceil((clock * 180) / roundSeconds)
    const time = Math.floor(seconds / 60) + ':' + String(seconds % 60).padStart(2, '0')
    return {
      fight: {
        round,
        seconds,
        down,
        count: Math.min(10, Math.floor(count)),
        notice: notice > 0 || finished ? message : undefined,
        impact: flash,
        trails: traces.map((t) => t.slice()),
      },
      ringside: fighters.map(({ hp, stamina, falls, points, hits }) => ({
        hp,
        stamina,
        falls,
        points,
        hits,
      })),
      entities: fighters.map((f, i) => {
        const win = champion === i
        const action =
          finished && champion !== undefined
            ? win
              ? 'boxing-victory'
              : 'boxing-defeat'
            : f.stagger > 0
              ? 'recoil'
              : (f.hands.find((h) => h.stroke)?.stroke?.kind ?? (f.cover > 0 ? f.defense : ''))
        return {
          ...avatar('p' + i, slots[i], f.x, sideSign(i as Side) * f.z, action),
          gloves: f.hands.map((h) => h.point.clone()),
          body: config.body?.get(i),
          fall: f.fall,
          crouch: f.duck,
          boxing: {
            champion: win,
            ghost: i === 0 && slots[1].human < 0,
            pivot: f.pivot.clone(),
            rotation: snapshot(f.rotation),
            nod: f.nod,
            twist: f.twist,
            arms: f.hands.map((h) => ({
              shoulder: h.shoulder.clone(),
              elbow: h.elbow.clone(),
              wrist: h.wrist.clone(),
              rotation: snapshot(h.rotation),
            })),
          },
          expression: win ? 'celebrate' : f.fall ? 'frustrated' : f.stagger > 0 ? 'surprised' : 'focus',
        }
      }),
      scores: fighters.map((f, i) => ({
        label: slots[i].name,
        character: slots[i].character,
        value: '♥ ' + Math.ceil(f.hp) + ' · ⚡ ' + Math.round(f.stamina) + ' · ' + f.points + ' pts',
      })),
      status: words('Asalto ' + round + ' · ' + time, 'Round ' + round + ' · ' + time),
      hint:
        notice > 0 || finished
          ? message
          : words(
              'Alterna guantes. Protege la cara o baja la guardia para cubrir el cuerpo.',
              'Alternate hands. Cover your face or lower your guard to protect your body.',
            ),
      activePlayer: down ?? 0,
      finished,
      winner,
      event: events.current,
    }
  }
  return {
    track,
    step,
    frame,
    drainRingSounds: () => sounds.splice(0),
    act: (index, a) => {
      if (slots[index]?.human === index) command(index as Side, a)
    },
  }
}
