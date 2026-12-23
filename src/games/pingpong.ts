import type { Action, GameConfig, GameEngine, GameFrame } from '../core/types'
import { avatar, clamp, Events, opposite, sideSign, skill, teams, words, type Side } from './sportTools'

import { Vector3, Quaternion } from 'three'
import { table as T } from '../core/table'
import { solveArmReach } from '../motion/arm'
import { fuseArm } from '../motion/body'
import type { MotionPose, ArmPose } from '../motion/types'

export function tableServer(a: number, b: number): Side {
  const total = a + b
  return ((a >= 10 && b >= 10 ? total - 20 : Math.floor(total / 2)) % 2) as Side
}

const sides = [0, 1] as const
const axis = new Vector3(0, 0, 1)
const radius = T.ball,
  floor = T.top + radius,
  serveLine = T.end + 0.055
type Stroke = Action & {
  remaining: number
  lift: number
  slice: number
  measured: boolean
  served: boolean
  spent: boolean
}
function player() {
  return {
    x: 0,
    phone: null as MotionPose | null,
    age: 0,
    impulse: 0,
    cool: 0,
    swing: null as Stroke | null,
    center: new Vector3(),
    previous: new Vector3(),
    normal: axis.clone(),
    arm: null as ArmPose | null,
  }
}

// Sweep both objects in relative space, testing the face and the rounded rim.
export function crossesPaddle(a: Vector3, b: Vector3, n: Vector3, assist: number) {
  const da = a.dot(n),
    db = b.dot(n)
  // In a grazing sweep the centre can enter and leave the rim while
  // its normal distance remains unchanged. Minimize radial distance only
  // over the fraction for which the sphere overlaps the contact slab.
  const closing = da - db,
    margin = radius + 0.035
  if (Math.min(da, db) > margin || Math.max(da, db) < -radius) return false
  const t0 = closing === 0 ? 0 : (da - margin) / closing
  const t1 = closing === 0 ? 1 : (da + radius) / closing
  const tangent = b.clone().sub(a).addScaledVector(n, closing)
  const u = clamp(
    -a.dot(tangent) / (tangent.lengthSq() || 1),
    clamp(Math.min(t0, t1)),
    clamp(Math.max(t0, t1)),
  )
  const h = a.clone().lerp(b, u)
  const depth = h.dot(n)
  const radial = h.addScaledVector(n, -depth).length()
  return radial < T.rubber + radius + assist
}

export function createGame(config: GameConfig): GameEngine {
  const slots = teams(config),
    events = new Events(),
    score = [0, 0],
    players = [player(), player()]
  const level = skill(config.difficulty)
  const ball = new Vector3(),
    velocity = new Vector3(),
    omega = new Vector3(),
    orientation = new Quaternion()
  let server: Side = 0,
    hitter: Side = 0,
    phase: 'serve' | 'rally' | 'point' = 'serve',
    timer = 0
  let own = false,
    landed = false,
    tape = false,
    finished = false,
    winner: number | undefined,
    rally = 0
  let notice = words('Saque', 'Serve')
  function reset() {
    server = tableServer(score[0], score[1])
    hitter = server
    phase = 'serve'
    timer = rally = 0
    own = landed = tape = false
    velocity.set(0, 0, 0)
    omega.set(0, 0, 0)
    for (const p of players) {
      p.swing = null
      p.impulse = 0
      p.cool = 0
    }
    ball.set(0, 1.36, serveLine * sideSign(server))
  }
  function point(side: Side, why: string) {
    if (phase === 'point') return
    phase = 'point'
    timer = 0
    score[side]++
    notice = words(why + ' · ' + slots[side].name, 'Point · ' + slots[side].name)
    finished =
      score[side] >= (config.mode === 'training' ? 5 : 11) && score[side] - score[opposite(side)] >= 2
    if (finished) winner = slots[side].human
    events.emit(
      finished ? 'win' : 'score',
      undefined,
      finished ? 'bell' : why === 'Red' ? 'net' : 'cup',
      finished ? 'Game' : score.join(' to '),
    )
  }
  function request(i: Side, a: Action, measured = false, lift = 0, slice = 0) {
    const p = players[i]
    if (
      finished ||
      phase === 'point' ||
      (phase === 'serve' ? server !== i : hitter === i) ||
      p.cool > 0 ||
      p.swing
    )
      return
    const power =
      a.kind === 'drop' ? 0.16 : a.kind === 'block' ? 0.23 : a.kind === 'smash' ? 1 : clamp(a.power)
    const spin = clamp(a.spin + (a.kind === 'topspin' ? 0.62 : a.kind === 'backspin' ? -0.62 : 0), -1, 1)
    p.swing = {
      ...a,
      power,
      spin,
      lift,
      slice,
      measured,
      served: phase === 'serve',
      spent: false,
      remaining: 0.32,
    }
    p.cool = 0.26
  }
  function track(index: number, m: MotionPose | null) {
    const p = players[index]
    if (!p || slots[index].human !== index) return
    const last = p.phone
    if (m && last && last.epoch === m.epoch && m.time <= last.time) return
    p.phone = m
    p.age = 0
    if (!last || !m || m.epoch !== last.epoch || m.time - last.time > 140) {
      p.impulse = 0
      if (p.swing?.measured) p.swing = null
      return
    }
    const dt = (m.time - last.time) / 1000
    if (dt <= 0) return
    const { x, y, z } = m.acceleration
    const wrist = Math.hypot(m.omega.x, m.omega.y, m.omega.z)
    const drive = Math.hypot(0.68 * x, 0.55 * y, Math.max(0, z)) + 0.57 * wrist
    p.impulse = p.impulse * Math.exp(-dt * 13) + dt * drive
    const blocking = phase === 'rally' && hitter !== index && drive < 2.8
    if (p.impulse < (blocking ? 0.105 : 0.205) || drive < (blocking ? 1.5 : 2.8)) return
    const sign = m.hand === 'right' ? -1 : 1
    const brush = clamp(y * 0.075 - m.omega.x * 0.09, -1, 1)
    request(
      index as Side,
      {
        kind: blocking ? 'block' : x * sign < 0 ? 'backhand' : 'forehand',
        power: clamp(0.15 + drive * 0.064),
        aim: clamp(x * 0.048, -1, 1),
        spin: brush,
      },
      true,
      clamp(y * 0.06, -1, 1),
      clamp(m.omega.y * 0.1, -1, 1),
    )
    p.impulse = 0
  }
  function updatePaddle(i: Side, dt: number) {
    const p = players[i],
      side = sideSign(i),
      body = config.body?.get(i),
      m = p.age < 0.35 ? p.phone : null
    const hand = m?.hand ?? body?.hand ?? 'right',
      sign = hand === 'right' ? -1 : 1
    const s = p.swing
    const stroke = s ? Math.sin(Math.PI * clamp((0.32 - s.remaining) / 0.32)) : 0
    const q = m ? new Quaternion().copy(m.q).normalize() : new Quaternion()
    const shoulder = new Vector3(0.238 * sign, 1.29, 0)
    const receive = phase === 'rally' && hitter !== i
    const reach = new Vector3(0.11 * sign, -0.13, 0.34).applyQuaternion(q)
    const serving = phase === 'serve' && i === server
    // Leave the toss visible in front of the rubber, then swing through it.
    if (serving || s?.served) {
      reach.z = clamp(0.17 + 0.235 * stroke + (reach.z - 0.34) * 0.34, 0.1, 0.51)
      reach.y += 0.1 * stroke
    } else reach.z = clamp(reach.z + 0.15 * stroke, 0.22, 0.52)
    const move = receive ? clamp((side * ball.z + 0.4) / 1.45) : 0
    const rotation = q
      .clone()
      .multiply(new Quaternion().setFromAxisAngle(axis, sign === 1 ? 0.24 : Math.PI - 0.24))
    const shaft = new Vector3(T.grip, 0, 0).applyQuaternion(rotation)
    reach.y += clamp(ball.y - (shoulder.y + reach.y + shaft.y), -0.32, 0.38) * move * (m ? 0.56 : 0.95)
    if (s) reach.x += stroke * (s.kind === 'backhand' ? -0.26 : 0.08) * sign
    const { wrist, elbow } = solveArmReach(shoulder, reach, sign)
    const center = wrist.clone().add(shaft)
    p.arm = fuseArm({ shoulder, elbow, wrist, center, hand, rotation }, body, 0.48, [0.338, 0.306])
    const want = clamp(
      (receive || (phase === 'serve' && i === server) ? ball.x + velocity.x * 0.055 : ball.x * 0.28) +
        side * p.arm.center.x,
      -1.46,
      1.46,
    )
    // Let sharp cross-court balls beat a late read. The CPU moves within
    // the same reach envelope and must actually intercept the bounce.
    const reacting = slots[i].human < 0 && receive && timer < 0.26 * (1 - level)
    const stride = reacting ? 0 : (slots[i].human < 0 ? 0.78 + level * 3.12 : 4.7) * dt
    p.x += clamp(want - p.x, -stride, stride)
    p.previous.copy(p.center)
    p.center.set(p.x - side * p.arm.center.x, p.arm.center.y, side * (T.stance - p.arm.center.z))
    p.normal.copy(axis).applyQuaternion(q)
    if (p.normal.z < 0) p.normal.negate()
    p.normal.x *= -side
    p.normal.z *= -side
  }
  function hit(i: Side, s: Stroke) {
    const sign = sideSign(i),
      p = players[i],
      serve = phase === 'serve'
    const n = p.normal.clone()
    const along = Math.abs(n.z)
    const speed = s.power
    const sideSpin = clamp(s.slice + 0.3 * s.aim, -1, 1)
    const old = velocity.clone()
    if (serve) {
      // Downstroke into the server's half. Its bounce supplies all subsequent lift.
      velocity.set(
        -sign * (s.aim * 1.14 + 0.62 * sideSpin) + n.x * 1.65,
        -1.08 - speed * 0.65 + clamp(n.y, -0.35, 0.35),
        -sign * (3.25 + speed * 2.12),
      )
      own = true
    } else {
      // Relative impulse against a moving rubber face plus a tangential brush.
      const push = 1.48 + speed * 2.26
      const incoming = old.dot(n)
      const slip = old.clone().addScaledVector(n, -incoming)
      const spinAtFace = omega.clone().cross(n).multiplyScalar(-radius)
      const rebound = clamp(push * 1.48 - incoming * 0.43, 2.65, 8.35)
      const kick = clamp(n.y, -0.8, 0.8)
      const horizontal = clamp(rebound * (0.8 + 0.2 * along), 2.6, 8.2)
      velocity.z = -sign * horizontal
      velocity.x =
        0.17 * slip.x +
        0.085 * spinAtFace.x +
        0.88 * n.x * horizontal -
        sign * (s.aim * 1.96 + 0.36 * sideSpin)
      velocity.y =
        2.44 -
        0.92 * speed +
        0.18 * slip.y +
        0.06 * spinAtFace.y +
        kick * 2.45 +
        s.lift * 0.68 +
        0.41 * s.spin
      if (s.kind === 'drop') velocity.y -= 0.53
      if (s.kind === 'smash') velocity.y -= clamp(ball.y - 1.42) * 2.65
      if (along < 0.23) velocity.multiplyScalar(0.63)
    }
    omega.set(-sign * 64 * s.spin, -sign * 49 * sideSpin, sign * 10 * s.aim)
    // Consume the contact, not the follow-through.
    s.spent = true
    p.cool = 0.18
    hitter = i
    phase = 'rally'
    landed = false
    timer = 0
    rally++
    events.emit('hit', i, 'paddle')
  }
  function tick(dt: number) {
    if (finished) return
    timer += dt
    if (phase === 'point') {
      if (timer > 1.3) reset()
      return
    }
    const active = phase === 'serve' ? server : opposite(hitter)
    for (const i of sides) {
      const p = players[i]
      p.age += dt
      p.cool -= dt
      if (p.swing && (p.swing.remaining -= dt) <= 0) p.swing = null
      updatePaddle(i, dt)
    }
    const receiver = players[active]
    if (slots[active].human < 0 && !receiver.swing) {
      const close = landed && sideSign(active) * ball.z > 0.92 + (1 - level) * 0.48
      if (phase === 'serve' ? timer > 0.86 : close) {
        // Harder players recover to centre earlier. Long exchanges and a
        // stretched stance cost precision, never an automatic point.
        const pressure = clamp((rally - 3) / (9 + 12 * level)) + 0.38 * Math.abs(ball.x)
        const drift = Math.sin(rally * 1.81 + score[1] * 0.64) * pressure * (0.95 - 0.48 * level)
        const aim = clamp(
          drift +
            sideSign(active) * ball.x * (0.25 + 0.34 * level) +
            Math.sin(rally * 2.36 + score[0]) * (0.2 + level * 0.44),
          -1,
          1,
        )
        request(
          active,
          {
            kind: phase === 'rally' && sideSign(active) * ball.x < -0.13 ? 'backhand' : 'forehand',
            power: 0.36 + level * 0.45 + 0.075 * Math.cos(score[1] + rally),
            aim,
            spin: 0.42 * Math.sin(rally * 1.7),
          },
          false,
          clamp(Math.sin(2.84 * rally + score[0]) * pressure * (1.79 - level * 1.35), -1, 1),
        )
      }
    }
    const stroke = receiver.swing
    if (phase === 'serve') {
      if (!stroke) {
        ball.y = 1.36
        return
      }
      const elapsed = 0.32 - stroke.remaining
      const old = ball.clone()
      ball.y = 1.36 + 1.65 * elapsed - 12 * elapsed ** 2
      // A whiff leaves service with the same player. Never launch from an
      // unconnected gesture (for instance with the paddle above the toss).
      if (
        elapsed > 0.072 &&
        elapsed < 0.215 &&
        crossesPaddle(old.sub(receiver.previous), ball.clone().sub(receiver.center), receiver.normal, 0.155)
      ) {
        hit(active, stroke)
      }
      return
    }
    const before = ball.clone()
    const speed = velocity.length()
    const accel = new Vector3().crossVectors(omega, velocity).multiplyScalar(0.008)
    accel.y -= 9.81
    velocity.addScaledVector(accel, dt).multiplyScalar(Math.exp(-0.029 * speed * dt))
    ball.addScaledVector(velocity, dt)
    if (omega.lengthSq() > 0.01)
      orientation
        .premultiply(new Quaternion().setFromAxisAngle(omega.clone().normalize(), omega.length() * dt))
        .normalize()
    omega.multiplyScalar(Math.exp(-dt * 0.32))
    if (
      before.z * ball.z <= 0 &&
      before.z !== 0 &&
      Math.abs(ball.x) < T.half + 0.11 &&
      ball.y < floor + T.net
    ) {
      if (ball.y > floor + T.net - 0.032 && !own) {
        velocity.z *= 0.68
        velocity.y = Math.abs(velocity.y) * 0.3 + 0.49
        tape = rally === 1
        events.emit('hit', undefined, 'net')
      } else {
        velocity.z *= -0.13
        velocity.y *= 0.18
        point(active, 'Red')
        return
      }
    }
    const onTable = Math.abs(ball.x) <= T.half + radius * 0.45 && Math.abs(ball.z) <= T.end + radius * 0.45
    if (velocity.y < 0 && ball.y <= floor && before.y >= floor && onTable) {
      const near = ball.z * sideSign(hitter) > 0
      if (landed) {
        point(hitter, 'Doble bote')
        return
      }
      if (own !== near) {
        point(active, 'Fuera')
        return
      }
      if (tape && !near) {
        reset()
        events.emit('miss', undefined, 'net', 'Let')
        return
      }
      own = false
      landed = !near
      ball.y = floor
      velocity.y *= -0.88
      const slipX = velocity.x + omega.z * radius,
        slipZ = velocity.z - omega.x * radius
      velocity.x -= 0.1 * slipX
      velocity.z -= 0.1 * slipZ
      omega.x += (0.22 * slipZ) / radius
      omega.z -= (0.22 * slipX) / radius
      events.emit('hit', undefined, 'table')
    }
    if (landed && stroke && !stroke.spent) {
      const a = before.sub(receiver.previous),
        b = ball.clone().sub(receiver.center)
      if (crossesPaddle(a, b, receiver.normal, config.mode === 'training' ? 0.26 : 0.17)) hit(active, stroke)
    }
    if (ball.y < 0.34 || Math.abs(ball.z) > 3.6 || Math.abs(ball.x) > 2.35)
      point(landed ? hitter : active, landed ? 'Sin devolución' : 'Fuera')
  }
  function frame(): GameFrame {
    const active = phase === 'serve' ? server : opposite(hitter)
    const entities: GameFrame['entities'] = [
      { id: 'ball', kind: 'ball', x: ball.x, y: ball.y, z: ball.z, rotation: orientation.clone() },
    ]
    for (const i of sides) {
      const p = players[i]
      entities.push({
        ...avatar('p' + i, slots[i], p.x, T.stance * sideSign(i), p.swing?.kind),
        body: config.body?.get(i),
        arm: p.arm ?? undefined,
        ...(finished ? { action: score[i] > score[opposite(i)] ? 'bowl-celebrate' : 'defeat' } : {}),
      })
    }
    if (Math.abs(ball.x) < T.half && Math.abs(ball.z) < T.end)
      entities.push({ kind: 'target', id: 'shadow', x: ball.x, y: T.top + 0.01, z: ball.z })
    return {
      entities,
      table: { serving: phase === 'serve', point: phase === 'point', rally },
      activePlayer: slots[active].human,
      finished,
      winner,
      event: events.current,
      scores: slots.map((s, i) => ({ label: s.name, character: s.character, value: String(score[i]) })),
      status: words(
        (phase === 'serve' ? 'Saque · ' : 'Mesa · ') + slots[active].name,
        (phase === 'serve' ? 'Serve · ' : 'Table · ') + slots[active].name,
      ),
      hint:
        phase === 'point'
          ? notice
          : phase === 'serve'
            ? words('Saca con un golpe corto', 'Serve with a short swing')
            : words('Intercambio · ' + rally, 'Rally · ' + rally),
    }
  }
  reset()
  for (const i of sides) updatePaddle(i, 1)
  return {
    frame,
    step(dt) {
      for (let left = dt; left > 1e-8; left -= 1 / 180) tick(Math.min(left, 1 / 180))
    },
    track,
    act(i, a) {
      if (i === 0 || i === 1) if (slots[i].human === i) request(i, a)
    },
  }
}
