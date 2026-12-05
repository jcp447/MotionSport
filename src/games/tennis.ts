import type { Action, Entity, GameConfig, GameEngine, GameFrame, LocalText } from '../core/types'
import { opposite, TennisScore, type Side } from './tennisScore'

const halfLength = 11.885
const serviceLine = 6.4
const gravity = 9.81
const fixedStep = 1 / 120
const text = (es: string, en: string): LocalText => ({ es, en })
const clamp = (n: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, n))
const sideOf = (slot: number) => (slot % 2) as Side
const signOf = (side: Side) => side === 0 ? 1 : -1
type Ball = { x: number; y: number; z: number; vx: number; vy: number; vz: number; spin: number; lift: number }
type Avatar = Entity & { flash: number }
type Phase = 'ready' | 'flight' | 'between' | 'finished'

export function createGame(config: GameConfig): GameEngine {
  const count = config.doubles || config.players.length > 2 ? 4 : 2
  const width = count === 4 ? 5.485 : 4.115
  const score = new TennisScore()
  const colors = ['#d3fa5c', '#ff8152', '#4ad5bc', '#efbe69']
  const avatars: Avatar[] = Array.from({ length: count }, (_, n) => ({
    id: 'p' + n, kind: 'player', x: 0, y: 0, z: 0, yaw: sideOf(n) ? 0 : Math.PI,
    color: config.players[n]?.color || colors[n], flash: 0
  }))
  const name = (slot: number) => config.players[slot]?.name ?? 'CPU ' + String(slot + 1)
  const teamName = (side: Side) => count === 2 ? name(side) : name(side) + ' / ' + name(side + 2)
  const human = (slot: number) => Boolean(config.players[slot])
  const ball: Ball = { x: 0, y: 1.4, z: 0, vx: 0, vy: 0, vz: 0, spin: 0, lift: 0 }
  let phase: Phase = 'ready', hitter = 0, receiver = 1, faults = 0, bounces = 0
  let serveInFlight = false, netTouch = false, timer = 0, accumulator = 0, practice = 0
  let expectedX = 0, cpuWillSwing = true, cue = text('Primer servicio', 'First serve')
  let pending: { player: number; command: Action; time: number } | null = null
  let event: GameFrame['event']
  const emit = (kind: NonNullable<GameFrame['event']>['kind']) => { event = { id: (event?.id ?? 0) + 1, kind } }
  const scatter = () => Math.random() * 2 - 1
  const nextSide = () => opposite(sideOf(hitter))

  function ready() {
    phase = 'ready'
    timer = 0
    pending = null
    hitter = score.server(count)
    const s = signOf(sideOf(hitter))
    const deuce = score.pointNumber % 2 === 0
    const boxSign = s * (deuce ? 1 : -1)
    receiver = (count === 4 && !deuce ? 2 : 0) + opposite(sideOf(hitter))
    avatars.forEach((p, i) => {
      const team = sideOf(i)
      const serverTeam = team === sideOf(hitter)
      const deep = i === hitter || i === receiver
      p.x = deep ? (serverTeam ? boxSign * 2.5 : -boxSign * 2.6) : (serverTeam ? -boxSign : boxSign) * 2.1
      p.z = signOf(team) * (deep ? halfLength + (i === hitter ? 0.4 : 0.65) : 3.8)
    })
    ball.x = avatars[hitter].x
    ball.z = avatars[hitter].z - s * 0.25
    ball.y = 1.4
    cue = faults === 0 ? text('Primer servicio', 'First serve') : text('Segundo servicio', 'Second serve')
  }

  function point(side: Side, reason: LocalText) {
    score.award(side)
    faults = 0
    pending = null
    if (score.winner !== null) {
      phase = 'finished'
      cue = text('Set para ' + teamName(side), 'Set to ' + teamName(side))
      emit('win')
      return
    }
    phase = 'between'
    cue = text(reason.es + ' · ' + teamName(side), reason.en + ' · ' + teamName(side))
    timer = 1.35
    emit('score')
  }

  function fault() {
    if (faults === 1) {
      point(nextSide(), text('Doble falta', 'Double fault'))
      return
    }
    faults++
    phase = 'between'
    cue = text('Falta de servicio', 'Service fault')
    timer = 1.1
    pending = null
    emit('miss')
  }

  function nearestSlot(side: Side, x: number, z: number) {
    if (count === 2) return side
    const cost = (i: number) => Math.abs(avatars[i].x - x) + Math.abs(avatars[i].z - z) * 0.32
    return cost(side) < cost(side + 2) ? side : side + 2
  }

  function strike(player: number, command: Action) {
    const serving = phase === 'ready'
    const s = signOf(sideOf(player))
    const power = clamp(command.power, 0, 1)
    const aim = clamp(command.aim, -1, 1)
    const spin = clamp(command.spin, -1, 1)
    const volley = !serving && bounces === 0
    const contact = (avatars[player].z - ball.z) * s
    // Hit in front of the hip to pull the ball. Late contact sends it the other way.
    const timing = serving ? 0 : clamp((contact - 0.85) / 2.0, -1, 1)
    const clean = 1 - Math.abs(timing)
    const backhand = command.kind === 'backhand'
    let targetX: number, targetZ: number
    if (serving) {
      ball.x = avatars[player].x
      ball.y = 2.58
      ball.z = avatars[player].z
      const boxSign = Math.sign(ball.x)
      targetX = -boxSign * 2.1 + aim * 2.45
      targetZ = -s * (2.4 + power * 3.9)
    } else {
      const pull = timing * (backhand ? 1 : -1) * s
      targetX = aim * (width - 0.32) + pull * (1.14 + power * 1.24)
      targetZ = -s * (volley ? 3.4 + power * 7.4 : 5.2 + power * 7.0) * (0.73 + clean * 0.27)
    }
    // Ballistic launch to the selected depth. Spin bends its path before and after the bounce.
    const distance = Math.hypot(targetX - ball.x, targetZ - ball.z)
    const pace = serving ? 13 + power * 8 : (10 + 12 * power) * (0.73 + 0.27 * clean)
    const duration = Math.max(volley ? 0.59 : 0.71, distance / pace)
    const lift = serving ? 0 : (volley ? -0.5 : spin * 1.1)
    ball.vx = (targetX - ball.x) / duration - spin * duration * 0.70
    ball.vz = (targetZ - ball.z) / duration
    ball.vy = (0.065 - ball.y + (gravity + lift) * duration * duration / 2) / duration
    ball.spin = spin
    ball.lift = lift
    expectedX = targetX
    hitter = player
    bounces = 0
    netTouch = false
    serveInFlight = serving
    if (!serving) receiver = nearestSlot(nextSide(), targetX, targetZ)
    phase = 'flight'
    pending = null
    const missChance = { easy: 0.27, normal: 0.14, hard: 0.055 }[config.difficulty]
    cpuWillSwing = config.mode === 'training' || Math.random() >= missChance * (0.65 + power * 0.6)
    avatars[player].action = serving ? 'serve' : volley ? 'volley' : backhand ? 'backhand' : 'forehand'
    avatars[player].flash = 0.4
    cue = serving ? text('Saque', 'Serve') : volley ? text('Volea', 'Volley') :
      backhand ? text('Revés', 'Backhand') : text('Derecha', 'Forehand')
    if (!serving && human(player) && Math.abs(timing) > 0.49) {
      cue = timing > 0 ? text(cue.es + ' · Temprano', cue.en + ' · Early') : text(cue.es + ' · Tarde', cue.en + ' · Late')
    }
    emit('hit')
    if (!serving && human(player) && config.mode === 'training' && ++practice >= 8) {
      phase = 'finished'
      cue = text('Entrenamiento completado', 'Training complete')
      emit('win')
    }
  }

  function reachable(player: number) {
    if (sideOf(player) !== nextSide() || (serveInFlight && (player !== receiver || !bounces))) return false
    const p = avatars[player]
    const facing = signOf(sideOf(player))
    if (ball.z * facing < 1 || ball.y < 0.13 || ball.y > 3.0) return false
    return Math.abs(ball.x - p.x) <= 1.95 && Math.abs(ball.z - p.z) <= 3.45
  }

  function act(player: number, command: Action) {
    if (player < 0 || !Number.isInteger(player) || player >= count || !human(player)) return
    if (phase === 'ready' && player === hitter) {
      strike(player, command)
    } else if (phase === 'flight' && sideOf(player) === nextSide()) {
      if (reachable(player)) strike(player, command)
      else pending = { player, command, time: config.mode === 'training' ? 0.27 : 0.18 }
    }
  }

  function ground() {
    const localZ = ball.z * signOf(nextSide())
    if (bounces === 0) {
      if (serveInFlight) {
        const boxSign = signOf(sideOf(hitter)) * (score.pointNumber % 2 === 0 ? 1 : -1)
        if (localZ <= 0 || localZ > serviceLine + 0.033 || Math.abs(ball.x) > 4.148 || ball.x * boxSign > 0.033) {
          fault()
          return
        }
        if (netTouch) {
          phase = 'between'
          cue = text('Let · Repite el saque', 'Let · Serve again')
          timer = 1
          return
        }
      } else if (localZ <= 0 || localZ > halfLength + 0.033 || Math.abs(ball.x) > width + 0.033) {
        point(nextSide(), text('Fuera', 'Out'))
        return
      }
    } else {
      point(sideOf(hitter), text('Segundo bote', 'Double bounce'))
      return
    }
    bounces++
    ball.y = 0.066
    ball.vy = -ball.vy * (0.70 + ball.spin * 0.13)
    ball.vz *= 0.77 + ball.spin * 0.13
    ball.vx = ball.vx * 0.79 + ball.spin * 0.9
    ball.lift *= 0.46
  }

  function tick(dt: number) {
    avatars.forEach(p => { if ((p.flash -= dt) <= 0) p.action = undefined })
    if (phase === 'finished') return
    if (phase === 'between') {
      if ((timer -= dt) <= 0) ready()
      return
    }
    if (phase === 'ready') {
      timer += dt
      if (!human(hitter) && timer >= 1.35) {
        strike(hitter, { kind: 'serve', power: 0.64 + Math.random() * 0.2, aim: scatter() * 0.65, spin: scatter() * 0.22 })
      }
      return
    }
    const previousZ = ball.z, previousY = ball.y
    const sideways = ball.spin * 1.40
    const down = gravity + ball.lift
    ball.x += ball.vx * dt + .5 * sideways * dt * dt
    ball.y += ball.vy * dt - .5 * down * dt * dt
    ball.vx += sideways * dt
    ball.vy -= down * dt
    ball.z += ball.vz * dt
    // Net height increases toward the posts. A clipped service may still land for a let.
    if (previousZ * ball.z < 0 && Math.abs(ball.x) <= width + 0.91) {
      const crossingY = previousY + (ball.y - previousY) * previousZ / (previousZ - ball.z)
      const netHeight = 0.914 + 0.156 * Math.abs(ball.x) / (width + 0.91)
      if (crossingY <= netHeight + 0.033) {
        if (serveInFlight && crossingY > netHeight - 0.06) {
          netTouch = true
          ball.vz *= 0.76
          ball.vy *= 0.72
        } else {
          if (serveInFlight) fault()
          else point(nextSide(), text('Red', 'Net'))
          return
        }
      }
    }
    if (ball.y <= 0.065 && ball.vy < 0) {
      ground()
      if (phase !== 'flight') return
    }
    const side = nextSide(), s = signOf(side)
    avatars.forEach((p, i) => {
      if (sideOf(i) !== side) return
      const closest = i === receiver
      const desiredX = clamp(closest ? (bounces ? ball.x : expectedX) : -expectedX * 0.45, -width - 1, width + 1)
      const desiredZ = s * (closest ? (serveInFlight ? 8.7 : count === 4 && Math.abs(p.z) < 6 ? 4.3 : 9.6) : 4)
      p.x += clamp(desiredX - p.x, -6.0 * dt, 6.0 * dt)
      p.z += clamp(desiredZ - p.z, -3.4 * dt, 3.4 * dt)
    })
    if (pending) {
      pending.time -= dt
      if (reachable(pending.player)) { strike(pending.player, pending.command); return }
      if (pending.time <= 0) pending = null
    }
    if (!human(receiver) && cpuWillSwing && reachable(receiver) && (bounces > 0 || Math.abs(ball.z - avatars[receiver].z) < 1.8)) {
      strike(receiver, { kind: scatter() < 0 ? 'backhand' : 'forehand', power: 0.48 + Math.random() * 0.43, aim: scatter() * 0.85, spin: scatter() * 0.6 })
    }
  }

  ready()
  return {
    step(dt) {
      accumulator += clamp(dt, 0, 0.25)
      while (accumulator >= fixedStep) { tick(fixedStep); accumulator -= fixedStep }
    },
    act,
    frame() {
      const active = phase === 'ready' ? hitter : receiver
      const nearBall = phase === 'flight' && reachable(receiver)
      const status = nearBall && human(receiver) ? text('¡Golpea ahora!', 'Swing now!') : cue
      const hint = phase === 'ready' ? text(name(hitter) + ' al saque · Apunta en diagonal', name(hitter) + ' to serve · Aim diagonally') :
        phase === 'flight' ? text('Devuelve la pelota delante del cuerpo, antes del segundo bote', 'Return the ball in front of your body, before the second bounce') :
        phase === 'finished' ? text('Partida terminada', 'Match complete') : text('Próximo servicio en un momento', 'Next serve in a moment')
      const frame: GameFrame = {
        entities: [...avatars.map(({flash: _flash, ...p}) => p), { id: 'ball', kind: 'ball', x: ball.x, y: Math.max(0.07, ball.y), z: ball.z }],
        scores: ([0, 1] as Side[]).map(side => ({ label: teamName(side), value: score.games[side] + ' · ' + score.label(side) })),
        activePlayer: human(active) ? active : -1, status, hint, finished: phase === 'finished', event
      }
      if (config.mode === 'training') frame.scores.push({ label: '🎯', value: practice + '/8' })
      if (score.winner !== null) frame.winner = config.players.findIndex((_, i) => sideOf(i) === score.winner)
      else if (frame.finished) frame.winner = hitter
      return frame
    }
  }
}
