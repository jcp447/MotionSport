import type { Action, GameConfig, GameEngine, GameFrame } from '../core/types'
import { avatar, clamp, Events, opposite, sideName, sideSign, sideWinner, skill, teams, words, type Side } from './sportTools'

export function badmintonGameWon(score: number, against: number) {
  return score === 30 || (score >= 21 && score - against >= 2)
}
export function createGame(config: GameConfig): GameEngine {
  const slots = teams(config, config.doubles || config.players.length > 2)
  const events = new Events(), score = [0, 0], level = skill(config.difficulty)
  const wide = slots.length === 4 ? 3.05 : 2.59
  const positions = slots.map((s, i) => ({ x: slots.length === 4 ? (i < 2 ? -1.32 : 1.32) : 0, z: sideSign(s.side) * 4.65 }))
  let serviceSlot = 0, lastServiceSlot = [0, 1], receiver = 1, hitter = 0
  let phase: 'serve' | 'air' | 'point' = 'serve'
  let time = 0, swingTime = 0, stroke = 'serve', flightTime = 0, cpuMiss = false, finished = false, winner: number | undefined
  let targetX = 0, targetZ = 0, vx = 0, vy = 0, vz = 0
  const drag = 1.18, terminal = 9.81 / drag
  const ball = { x: 0, y: 1, z: 4 }
  let pending: Action | null = null, pendingTime = 0, notice = words('Saque', 'Serve')
  function ready() {
    phase = 'serve'; time = 0; pending = null
    const s = sideSign(slots[serviceSlot].side)
    positions[serviceSlot].x = (score[slots[serviceSlot].side] % 2 === 0 ? 1 : -1) * s * 1.05
    positions[serviceSlot].z = s * 3.4
    Object.assign(ball, { x: positions[serviceSlot].x, z: positions[serviceSlot].z, y: 1.08 })
  }
  ready()
  function award(side: Side, reason: 'net' | 'out' | 'floor') {
    score[side]++; phase = 'point'; time = 0; pending = null
    const won = config.mode === 'training' ? score[side] >= 7 && score[side] - score[opposite(side)] >= 2 : badmintonGameWon(score[side], score[opposite(side)])
    const why = { net: words('Red', 'Net'), out: words('Fuera', 'Out'), floor: words('Volante al suelo', 'Shuttle down') }[reason]
    notice = words(why.es + ' · Punto para ' + sideName(slots, side), why.en + ' · Point to ' + sideName(slots, side))
    if (won) { finished = true; winner = sideWinner(slots, side); events.emit('win'); return }
    if (slots[serviceSlot].side !== side) {
      const pair = slots.map((s, i) => s.side === side ? i : -1).filter(i => i >= 0)
      const last = pair.indexOf(lastServiceSlot[side])
      serviceSlot = pair[(last + 1) % pair.length]
      lastServiceSlot[side] = serviceSlot
    }
    events.emit('score')
  }
  function launch(slot: number, a: Action) {
    const isServe = phase === 'serve', side = slots[slot].side, s = sideSign(side), p = clamp(a.power)
    const smash = !isServe && a.kind === 'smash' && ball.y > 1.58
    const drop = !isServe && a.kind === 'drop'
    stroke = isServe ? 'serve' : smash ? 'smash' : drop ? 'drop' : 'clear'
    targetX = isServe ? -Math.sign(positions[slot].x) * (0.65 + p * 1.18) + clamp(a.aim, -1, 1) * 0.39 :
      clamp(a.aim, -1, 1) * (wide - 0.3 + p * 0.37) + clamp(a.spin, -1, 1) * 0.16
    targetZ = -s * (isServe ? 2.45 + p * 3.25 : drop ? 1.32 + p * 1.46 : smash ? 2.6 + p * 2.3 : 3.28 + p * 3.32)
    const duration = smash ? 0.8 - p * 0.15 : drop ? 1.15 : isServe ? 1.45 + p * 0.18 : 1.58 + p * 0.38
    const travel = -Math.expm1(-drag * duration) / drag
    vx = (targetX - ball.x) / travel; vz = (targetZ - ball.z) / travel
    vy = (0.04 - ball.y + terminal * duration) / travel - terminal
    if (smash && ball.y < 1.93) vy -= 0.55
    const opponents = slots.map((other, i) => other.side !== side ? i : -1).filter(i => i >= 0)
    receiver = opponents.reduce((best, i) => Math.abs(positions[i].x - targetX) < Math.abs(positions[best].x - targetX) ? i : best)
    hitter = slot; phase = 'air'; swingTime = 0.35; pending = null; time = flightTime = 0
    cpuMiss = Math.random() < 0.025 + (1 - level) * (smash ? 0.34 : 0.16)
    events.emit('hit')
  }
  function eligible() {
    const p = positions[receiver], side = sideSign(slots[receiver].side)
    return ball.z * side > 0.65 && ball.y < 3.8 && ball.y > 0.2 && Math.hypot(p.x - ball.x, p.z - ball.z) < (config.mode === 'training' ? 2.5 : 1.9)
  }
  function step(dt: number) {
    if (finished) return
    time += dt; swingTime = Math.max(0, swingTime - dt)
    if (phase === 'point') { if (time > 1.05) ready(); return }
    if (phase === 'serve') {
      if (slots[serviceSlot].human < 0 && time >= 0.85) launch(serviceSlot, { kind: 'serve', aim: 0, power: 0.45 + Math.random() * 0.45, spin: 0 })
      return
    }
    flightTime += dt
    if (pending) { pendingTime -= dt; if (pendingTime <= 0) pending = null }
    const lastZ = ball.z, travel = -Math.expm1(-drag * dt) / drag, scale = Math.exp(-drag * dt)
    ball.x += vx * travel; ball.z += vz * travel
    ball.y += (vy + terminal) * travel - terminal * dt
    vx *= scale; vz *= scale; vy = (vy + terminal) * scale - terminal
    positions.forEach((p, i) => {
      const receiving = i === receiver, s = sideSign(slots[i].side)
      const x = receiving ? clamp(targetX, -wide, wide) : slots.length > 2 ? (i < 2 ? -1.3 : 1.3) : 0
      const z = receiving ? targetZ * 0.78 : s * 4.5
      const speed = slots[i].human >= 0 ? 5.5 : 3.7 + 1.8 * level
      p.x += clamp(x - p.x, -dt * speed, dt * speed); p.z += clamp(z - p.z, -dt * speed, dt * speed)
    })
    if (ball.z * lastZ < 0 && ball.y < 1.55 && Math.abs(ball.x) <= 3.2) { award(slots[receiver].side, 'net'); return }
    if (ball.y <= 0.04) {
      ball.y = 0.04
      const inside = Math.abs(ball.x) <= wide && Math.abs(ball.z) <= 6.7 && ball.z * sideSign(slots[receiver].side) > 0
      award(inside ? slots[hitter].side : slots[receiver].side, inside ? 'floor' : 'out'); return
    }
    if (!eligible() || flightTime < 0.25) return
    if (pending) launch(receiver, pending)
    else if (slots[receiver].human < 0 && !cpuMiss && vy < -0.8) {
      const r = Math.random()
      launch(receiver, { kind: r < 0.33 && ball.y > 2 ? 'smash' : r < 0.55 ? 'drop' : 'clear', power: 0.42 + Math.random() * 0.55, aim: Math.random() * 1.8 - 0.9, spin: 0 })
    }
  }
  function frame(): GameFrame {
    const active = phase === 'serve' ? serviceSlot : receiver
    return {
      entities: [{ id: 'shuttle', kind: 'shuttle', ...ball, tilt: Math.atan2(-vz, -vy) }, ...slots.map((s, i) => avatar('p' + i, s, positions[i].x, positions[i].z, swingTime > 0 && i === hitter ? stroke : ''))],
      scores: ([0, 1] as Side[]).map(side => ({ label: sideName(slots, side), character:slots[side].character, value: '' + score[side] })),
      status: words((phase === 'serve' ? 'Servicio · ' : 'Volante · ') + slots[active].name, (phase === 'serve' ? 'Service · ' : 'Shuttle · ') + slots[active].name),
      hint: phase === 'point' ? notice : phase === 'serve' ? words('Saca en diagonal al otro cuadro', 'Serve diagonally into the opposite court') : words('Despeja alto o remata por encima del hombro', 'Lift a clear or smash a high shuttle'),
      activePlayer: slots[active].human, finished, winner, event: events.current,
    }
  }
  return { frame, step, act(player, a) {
    if (player < 0 || finished) return
    if (phase === 'serve' && slots[serviceSlot].human === player) launch(serviceSlot, a)
    else if (phase === 'air' && slots[receiver].human === player) {
      if (eligible()) launch(receiver, a)
      else { pending = a; pendingTime = 0.25 }
    }
  } }
}
