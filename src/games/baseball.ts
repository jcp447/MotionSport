import type { Action, Entity, GameConfig, GameEngine, GameFrame } from '../core/types'
import { avatar, clamp, Events, opposite, skill, teams, words, type Side } from './sportTools'

export function advanceOnHit(bases: boolean[], distance: number) {
  let runs = 0
  for (let i = 2; i >= 0; i--) {
    if (!bases[i]) continue
    bases[i] = false
    if (i + distance >= 3) runs++
    else bases[i + distance] = true
  }
  if (distance === 4) runs++
  else bases[distance - 1] = true
  return runs
}
export function forcedWalk(bases: boolean[]) {
  for (let i = 0; i < 3; i++) {
    if (!bases[i]) { bases[i] = true; return 0 }
  }
  return 1
}
export function createGame(config: GameConfig): GameEngine {
  const slots = teams(config), events = new Events(), runs = [0, 0]
  const bases = [false, false, false], level = skill(config.difficulty)
  const innings = config.mode === 'training' ? 1 : 3
  let batter: Side = 0, inning = 1, outs = 0, strikes = 0, balls = 0
  let phase: 'ready' | 'pitch' | 'flight' | 'dead' = 'ready'
  let time = 0, length = 1, curve = 0, destination = 0, high = 0, cpuSwing = false, cpuDelay = 0
  let contact = 0, bearing = 0, flightRange = 0, flightHeight = 0, pending = 0, flyOut = false, foul = false
  let flightTime = 0, carryX = 0, carryZ = 0, launchY = 0
  let batterPose = 0, pitchPose = 0
  let trackHit = false
  let finished = false, winner: number | undefined, swung = false
  let message = words('Al bate', 'Play ball')
  const ball = { x: 0, y: 1.2, z: -2.5 }
  function finish() {
    finished = true; winner = slots[runs[0] > runs[1] ? 0 : 1].human
    message = words('Final del partido', 'Final score'); events.emit('win')
  }
  function newBatter() {
    strikes = 0; balls = 0
    if (batter === 1 && inning >= innings && runs[1] > runs[0]) { finish(); return }
    if (outs < 3) return
    if (inning >= innings && ((batter === 1 && runs[0] !== runs[1]) || (batter === 0 && runs[1] > runs[0]))) { finish(); return }
    if (batter === 1) inning++
    batter = opposite(batter); outs = 0; bases.fill(false)
    message = words('Cambio de lado', 'Side retired')
  }
  function dead() { phase = 'dead'; time = 0 }
  function strike(isFoul = false) {
    if (strikes < 2 || !isFoul) strikes++
    message = isFoul ? words('Bola de foul', 'Foul ball') : words('Strike', 'Strike')
    events.emit('miss')
    if (strikes >= 3) { outs++; message = words('Ponche', 'Strikeout'); newBatter() }
    dead()
  }
  function pitch(a: Action) {
    if (phase !== 'ready') return
    phase = 'pitch'; time = 0; swung = false; trackHit = false; events.emit('hit')
    pitchPose = .48
    const baseDuration = a.kind === 'changeup' ? 1.9 : a.kind === 'fastball' ? 1.4 : 1.61
    length = baseDuration - clamp(a.power) * 0.63
    if (config.mode === 'training') length += 0.22
    curve = clamp(a.spin, -1, 1) * (a.kind === 'curve' ? 1.3 : 0.45)
    destination = clamp(a.aim, -1, 1) * 1.12; high = 1.18 - Math.abs(curve) * .17
    cpuSwing = Math.abs(destination) < 0.8 || Math.random() > (0.50 + level * 0.4)
    cpuDelay = 0.94 + (Math.random() - 0.5) * (0.4 - level * 0.26)
    Object.assign(ball, { x: 0, y: 1.36, z: -2.5 })
    message = words('Lanzamiento', 'Pitch')
  }
  function bat(a: Action) {
    if (phase !== 'pitch' || swung) return
    swung = true
    batterPose = .42
    const t = time / length, timing = Math.abs(t - 0.97)
    const reach = 0.195 + (config.mode === 'training' ? 0.065 : 0)
    if (timing > reach || Math.abs(ball.x) > 1.08) { strike(); return }
    const p = clamp(a.power), bunt = a.kind === 'bunt'
    contact = clamp(1 - timing / reach)
    bearing = clamp(a.aim, -1, 1) * 0.7 + (t - 0.97) * 2.8 + curve * 0.15
    flightRange = bunt ? 2.6 + contact * 2 : 3.2 + p * (5 + contact * (a.kind === 'power' ? 15 : 12))
    flightHeight = bunt ? 0.76 : 0.95 + (p + contact) * 2.25 + a.spin * .68
    launchY = ball.y
    const verticalSpeed = Math.sqrt(2 * 9.81 * Math.max(.18, flightHeight - launchY))
    flightTime = (verticalSpeed + Math.sqrt(verticalSpeed ** 2 + 2 * 9.81 * (launchY - .1))) / 9.81
    carryX = ball.x
    carryZ = ball.z
    foul = Math.abs(bearing) > Math.PI / 4
    flyOut = !bunt && !foul && flightRange < 16 && flightHeight > 4.3 && Math.abs(Math.abs(bearing) - 0.37) < (0.08 + 0.11 * level)
    pending = flightRange >= 17 ? 4 : flightRange >= 13.7 ? 3 : flightRange >= 9.5 ? 2 : 1
    phase = 'flight'; time = 0; trackHit = true; events.emit('hit')
    message = words('¡Contacto!', 'Ball in play!')
  }
  function resolveFlight() {
    if (foul) { strike(true); return }
    if (flyOut) {
      outs++; events.emit('miss'); message = words('Atrapada · eliminado', 'Caught · out')
    } else {
      runs[batter] += advanceOnHit(bases, pending); events.emit('score')
      message = [words('', ''), words('Sencillo', 'Single'), words('Doble', 'Double'), words('Triple', 'Triple'), words('¡Jonrón!', 'Home run!')][pending]
    }
    newBatter(); dead()
  }
  function step(dt: number) {
    if (finished) return
    time += dt
    batterPose = Math.max(0, batterPose - dt); pitchPose = Math.max(0, pitchPose - dt)
    if (phase === 'dead') {
      if (time > 1.0) { phase = 'ready'; time = 0; trackHit = false; Object.assign(ball, { x: 0, y: 1.36, z: -2.5 }) }
    } else if (phase === 'ready') {
      if (slots[opposite(batter)].human < 0 && time >= 1.0) {
        pitch({ kind: Math.random() < 0.45 ? 'curve' : 'fastball', aim: (Math.random() - 0.5) * 1.85, spin: Math.random() * 2 - 1, power: 0.36 + level * 0.62 })
      }
    } else if (phase === 'pitch') {
      const t = time / length
      ball.z = -2.5 + 8.5 * t; ball.x = destination * t + Math.sin(Math.PI * t) * curve
      ball.y = 1.36 + (high - 1.36) * t + (0.75 + length * .35) * t * (1 - t)
      if (slots[batter].human < 0 && cpuSwing && t >= cpuDelay) {
        bat({ kind: 'swing', power: 0.36 + level * 0.42 + Math.random() * 0.24, aim: Math.random() * 1.7 - 0.85, spin: 0 })
      } else if (t > 1.19) {
        if (Math.abs(destination) <= 0.72) strike()
        else {
          balls++; events.emit('miss'); message = words('Bola', 'Ball')
          if (balls === 4) { runs[batter] += forcedWalk(bases); message = words('Base por bolas', 'Walk'); newBatter() }
          dead()
        }
      }
    } else {
      const progress = Math.min(1, time / flightTime)
      ball.x = carryX + Math.sin(bearing) * flightRange * progress
      ball.z = carryZ - Math.cos(bearing) * flightRange * progress
      const verticalSpeed = Math.sqrt(2 * 9.81 * Math.max(.18, flightHeight - launchY))
      ball.y = Math.max(0.1, launchY + verticalSpeed * time - 4.905 * time * time)
      if (progress === 1) resolveFlight()
    }
  }
  function frame(): GameFrame {
    const pitcher = opposite(batter), batting = phase === 'pitch'
    const entities: Entity[] = [
      { id: 'ball', kind: 'ball', ...ball },
      avatar('batter', slots[batter], -0.83, 6, batterPose > 0 ? 'swing' : 'stance'),
      avatar('pitcher', slots[pitcher], 0, -2.5, pitchPose > 0 ? 'pitch' : ''),
      avatar('fielder', slots[pitcher], 1.8 + (phase === 'flight' ? ball.x * 0.37 : 0), -6),
    ]
    const coordinates = [[4, 2], [0, -2], [-4, 2]]
    bases.forEach((on, i) => { if (on) entities.push(avatar('r' + (i + 1), slots[batter], ...coordinates[i] as [number, number])) })
    return {
      entities, view: trackHit ? 'field' : 'bat', scores: slots.map((s, i) => ({ label: s.name, character:s.character, value: '' + runs[i] })),
      status: words('Entrada ' + inning + (batter === 0 ? ' ↑' : ' ↓') + ' · ' + outs + ' out · ' + balls + '–' + strikes,
        'Inning ' + inning + (batter === 0 ? ' ↑' : ' ↓') + ' · ' + outs + ' out · ' + balls + '–' + strikes),
      hint: finished || phase === 'dead' || phase === 'flight' ? message : batting ? words(slots[batter].name + ' · Batea al llegar la bola al plato', slots[batter].name + ' · Swing as the pitch reaches home') :
        words(slots[pitcher].name + ' · Lanza hacia el centro del plato', slots[pitcher].name + ' · Pitch toward the plate'),
      activePlayer: slots[batting ? batter : pitcher].human, finished, winner, event: events.current,
    }
  }
  return { frame, step, act(index, a) {
    if (index < 0 || finished) return
    if (phase === 'ready' && slots[opposite(batter)].human === index) pitch(a)
    else if (phase === 'pitch' && slots[batter].human === index) bat(a)
  } }
}
