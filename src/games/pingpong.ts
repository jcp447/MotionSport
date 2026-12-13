import type { Action, GameConfig, GameEngine, GameFrame } from '../core/types'
import { avatar, clamp, Events, opposite, sideSign, skill, teams, words, type Side } from './sportTools'

export function tableServer(a: number, b: number): Side {
  const total = a + b
  return ((a >= 10 && b >= 10 ? total - 20 : Math.floor(total / 2)) % 2) as Side
}

export function createGame(config: GameConfig): GameEngine {
  const slots = teams(config), events = new Events(), pts = [0, 0], px = [0, 0]
  const level = skill(config.difficulty), g = 8.6
  let phase: 'serve' | 'flight' | 'point' = 'serve'
  const ball = { x: 0, y: 1.55, z: 3.28 }
  let vx = 0, vy = 0, vz = 0, spin = 0, hitter: Side = 0, server: Side = 0
  let ownBounce = false, landed = false, cpuMiss = false, t = 0, pose = 0, stroke = ''
  let queued: Action | null = null, queueTime = 0, finished = false, winner: number | undefined
  let notice = words('Saque', 'Serve')
  function reset() {
    server = tableServer(pts[0], pts[1]); hitter = server
    phase = 'serve'; t = 0; queued = null; ownBounce = false; landed = false
    Object.assign(ball, { x: px[server], y: 1.65, z: 3.28 * sideSign(server) })
  }
  function point(side: Side, why: 'net' | 'out' | 'bounce') {
    pts[side]++; queued = null; phase = 'point'; t = 0
    const reason = { net: words('Red', 'Net'), out: words('Fuera', 'Out'), bounce: words('Doble bote', 'Double bounce') }[why]
    notice = words(reason.es + ' · ' + slots[side].name + ' puntúa', reason.en + ' · Point to ' + slots[side].name)
    const target = config.mode === 'training' ? 5 : 11
    if (pts[side] >= target && pts[side] - pts[opposite(side)] >= 2) {
      finished = true; winner = slots[side].human; events.emit('win')
    } else events.emit('score')
  }
  function launch(side: Side, a: Action) {
    const s = sideSign(side), p = clamp(a.power)
    const serve = phase === 'serve'
    hitter = side; phase = 'flight'; landed = false; t = 0; queued = null
    cpuMiss = Math.random() < 0.28 * (1 - level) + 0.025 + p * 0.036
    stroke = serve ? 'serve' : a.kind === 'backhand' ? 'backhand' : 'forehand'
    pose = 0.34; spin = clamp(a.spin + (a.kind === 'topspin' ? 0.45 : a.kind === 'backspin' ? -0.45 : 0), -1, 1)
    const aim = clamp(a.aim, -1, 1)
    if (serve) {
      ownBounce = true
      Object.assign(ball, { x: px[side], y: 1.65, z: 3.28 * s })
      const duration = 0.32
      vx = aim * 1.6; vz = -s * (3.28 - 1.72) / duration; vy = (1.03 - ball.y) / duration + g * duration / 2
    } else {
      ownBounce = false
      // More pace shortens the opponent's window. Spin bends the lateral path.
      const duration = 1.02 - 0.28 * p
      const targetZ = -s * (1.52 + 1.33 * p)
      const targetX = aim * (1.64 + p * 0.38)
      vx = (targetX - ball.x) / duration - spin * duration * 0.38
      vz = (targetZ - ball.z) / duration
      vy = (1.03 - ball.y) / duration + g * duration / 2 + spin * 0.055
    }
    events.emit('hit')
  }
  function eligible() {
    const receiver = opposite(hitter)
    return phase === 'flight' && landed && sideSign(receiver) * ball.z > 1.45 && sideSign(receiver) * ball.z < 4.65 && ball.y > 0.7 &&
      Math.abs(px[receiver] - ball.x) < (config.mode === 'training' ? 1.7 : 1.25)
  }
  function step(dt: number) {
    if (finished) return
    t += dt; pose = Math.max(0, pose - dt)
    if (phase === 'point') { if (t >= 1.15) reset(); return }
    if (phase === 'serve') {
      if (slots[server].human < 0 && t > 1.0) launch(server, { kind: 'serve', power: level, aim: Math.random() * 1.4 - 0.7, spin: Math.random() - 0.5 })
      return
    }
    if (queued) { queueTime -= dt; if (queueTime < 0) queued = null }
    const lastZ = ball.z, receiver = opposite(hitter)
    vx += spin * dt * 0.75
    ball.x += vx * dt; ball.z += vz * dt; ball.y += vy * dt - g * dt * dt / 2; vy -= g * dt
    for (const i of [0, 1] as Side[]) {
      const desire = i === receiver ? clamp(ball.x, -2.35, 2.35) : clamp(ball.x * 0.35, -1, 1)
      px[i] += clamp(desire - px[i], -dt * 4.7, dt * 4.7)
    }
    if (lastZ * ball.z < 0 && ball.y < 1.48) { point(receiver, 'net'); return }
    if (vy < 0 && ball.y <= 1.03) {
      if (Math.abs(ball.x) <= 2 && Math.abs(ball.z) <= 3.5) {
        const onHitter = ball.z * sideSign(hitter) > 0
        if (ownBounce && onHitter) {
          ownBounce = false; ball.y = 1.032
          vy = 3.32; vz = -sideSign(hitter) * 5.0; vx *= 0.78
        } else if (onHitter || ownBounce) { point(receiver, 'out'); return }
        else if (landed) { point(hitter, 'bounce'); return }
        else { landed = true; ball.y = 1.032; vy = -vy * (0.78 - spin * 0.07); vz *= 0.9 + spin * 0.06 }
      } else if (ball.y <= 0.44 || !landed) { point(landed ? hitter : receiver, landed ? 'bounce' : 'out'); return }
    }
    if (eligible()) {
      if (queued) launch(receiver, queued)
      else if (slots[receiver].human < 0 && !cpuMiss && Math.abs(ball.z) > 2.45) {
        launch(receiver, { kind: ball.x < 0 ? 'backhand' : 'forehand', power: level + (Math.random() - 0.5) * 0.38, aim: (Math.random() - 0.5) * (1.2 + level * 0.6), spin: Math.random() * 1.4 - 0.7 })
      }
    }
    if (Math.abs(ball.z) > 6 || ball.y < -0.3) point(landed ? hitter : receiver, landed ? 'bounce' : 'out')
  }
  function frame(): GameFrame {
    const active = phase === 'serve' ? server : opposite(hitter)
    return { entities: [{ id: 'ball', kind: 'ball', ...ball }, ...slots.map((s, i) => avatar('p' + i, s, px[i], sideSign(s.side) * 3.92, pose && i === hitter ? stroke : ''))],
      scores: slots.map((s, i) => ({ label: s.name, character:s.character, value: '' + pts[i] })),
      status: words((phase === 'serve' ? 'Saque · ' : 'Mesa · ') + slots[active].name, (phase === 'serve' ? 'Serve · ' : 'Table · ') + slots[active].name),
      hint: phase === 'point' ? notice : phase === 'serve' ? words('Saca con un golpe corto', 'Serve with a short swing') : words('Golpea después del primer bote', 'Return after the first bounce'),
      activePlayer: slots[active].human, finished, winner, event: events.current,
    }
  }
  return { frame, step, act(player, a) {
    if (player < 0 || finished) return
    if (phase === 'serve' && slots[server].human === player) launch(server, a)
    else if (phase === 'flight' && slots[opposite(hitter)].human === player) {
      if (eligible()) launch(opposite(hitter), a)
      else { queued = a; queueTime = 0.22 }
    }
  } }
}
