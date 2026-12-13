import { makeOpponentPicker } from './courtRoster'
import type { Action, Entity, GameConfig, GameEngine, GameFrame } from '../core/types'
import { avatar, clamp, Events, skill, words } from './sportTools'

const pickGolfers=makeOpponentPicker()
const holes = [
  { x: -2, z: -6, par: 3, wind: 0.26 },
  { x: 3, z: -9, par: 3, wind: -0.5 },
  { x: -1, z: -11, par: 4, wind: 0.72 },
]
const clubs = [words('Driver', 'Driver'), words('Hierro', 'Iron'), words('Putter', 'Putter')]
const tee = () => ({ x: 0, z: 8 })
export function golfSurface(x: number, z: number, cup: { x: number; z: number }) {
  if (Math.hypot(x - cup.x, z - cup.z) < 2.45) return 'green'
  if (x > 2 && x < 5 && Math.abs(z) < 2) return 'sand'
  return Math.abs(x) > 4.5 ? 'rough' : 'fairway'
}
const surfaceNames = {
  green: words('Green', 'Green'), sand: words('Búnker', 'Bunker'),
  rough: words('Hierba alta', 'Rough'), fairway: words('Calle', 'Fairway'),
}

export function createGame(config: GameConfig): GameEngine {
  const players = config.players.slice(0, 4)
  if (players.length === 1 && config.mode !== 'training') players.push({...pickGolfers(config,2)[0],id:'cpu'})
  const scores = players.map(() => 0)
  const positions = players.map(tee)
  const holed = players.map(() => false)
  const events = new Events()
  let hole = 0, turn = 0, club = 0, y = 0, vx = 0, vy = 0, vz = 0, spin = 0, time = 0
  let moving = false, airborne = false, finished = false
  let wait = 0, start = tee(), winner: number | undefined
  let notice = words('Salida', 'Tee off')
  const active = () => turn < config.players.length ? turn : -1
  const distance = () => Math.hypot(positions[turn].x - holes[hole].x, positions[turn].z - holes[hole].z)
  function next() {
    if (holed.every(Boolean)) {
      if (hole + 1 === (config.mode === 'training' ? 1 : holes.length)) {
        finished = true
        const best = Math.min(...scores), index = scores.indexOf(best)
        winner = scores.filter(n => n === best).length > 1 ? undefined : index < config.players.length ? index : -1
        notice = words('Tarjeta completada', 'Scorecard complete')
        events.emit('win')
        return
      }
      hole++
      for (let i = 0; i < players.length; i++) { positions[i] = tee(); holed[i] = false }
      turn = 0
    } else {
      do { turn = (turn + 1) % players.length } while (holed[turn])
    }
    const remaining = distance()
    club = remaining < 3.2 ? 2 : remaining < 9 ? 1 : 0
    time = 0
  }
  function stop(sunk: boolean, penalty = false) {
    moving = false; airborne = false; y = 0; vx = vy = vz = 0
    if (penalty) { scores[turn]++; positions[turn] = { ...start } }
    if (sunk) { holed[turn] = true; positions[turn] = { x: holes[hole].x, z: holes[hole].z } }
    notice = sunk ? words('¡Dentro!', 'In the cup!') : penalty ? words('Fuera de límites · +1', 'Out of bounds · +1') : words('Bola en reposo', 'Ball at rest')
    events.emit(sunk ? 'score' : penalty ? 'miss' : 'hit')
    wait = 0.9
  }
  function strike(power: number, aim: number, curve: number) {
    start = { ...positions[turn] }
    const target = holes[hole], ground = golfSurface(start.x, start.z, target)
    const angle = Math.atan2(target.x - start.x, target.z - start.z) + clamp(aim, -1, 1) * 0.62
    const loft = [0.38, 0.84, 0][club]
    const terrain = ground === 'sand' ? (club === 1 ? 0.9 : 0.53) : ground === 'rough' ? 0.8 : 1
    const strength = clamp(power, 0.055, 1)
    const speed = [13.1, 9.1, 4.3][club] * strength ** (club === 2 ? 1.18 : 0.91) * terrain
    vx = Math.sin(angle) * speed * Math.cos(loft); vz = Math.cos(angle) * speed * Math.cos(loft)
    vy = speed * Math.sin(loft); y = 0.04; spin = clamp(curve, -1, 1)
    scores[turn]++; moving = true; airborne = club !== 2; time = 0
    notice = words('Golpe en juego', 'Shot in play'); events.emit('hit')
  }
  function cpuShot() {
    const d = distance(), precision = skill(config.difficulty)
    // Pick a club whose carry and roll cover this lie; normal puts never exceed 4 m.
    club = d < 3.4 ? 2 : d < 8 ? 1 : 0
    let p = club === 2 ? (Math.sqrt(2 * 1.65 * d) / 4.3) ** (1 / 1.18) : Math.sqrt(d / (club === 1 ? 10.1 : 25)) ** (1 / .91)
    if (golfSurface(positions[turn].x, positions[turn].z, holes[hole]) === 'rough') p /= 0.8
    strike(p * (0.985 + (Math.random() - 0.5) * 0.14 * (1 - precision)), (Math.random() - 0.5) * 0.32 * (1 - precision), 0)
  }
  function step(dt: number) {
    if (finished) return
    if (wait > 0) { wait -= dt; if (wait <= 0) next(); return }
    time += dt
    if (!moving) { if (active() < 0 && time >= 1.0) cpuShot(); return }
    const p = positions[turn], target = holes[hole]
    const prev = { ...p }
    if (airborne) {
      vx += (target.wind + spin * 1.2 - vx * 0.08) * dt
      vz *= Math.exp(-0.08 * dt)
      y += vy * dt - 4.905 * dt * dt
      vy -= 9.81 * dt
      if (y <= 0.035 && vy < 0) {
        const surface = golfSurface(p.x, p.z, target)
        const bounce = surface === 'sand' ? .06 : surface === 'rough' ? .12 : .24
        const grip = surface === 'sand' ? .39 : surface === 'rough' ? .56 : .76
        y = 0.035; vy *= -bounce; vx *= grip; vz *= grip
        if (vy < 1.05) { airborne = false; vy = 0 }
      }
    } else {
      const ground = golfSurface(p.x, p.z, target)
      const brake = ground === 'sand' ? 8.5 : ground === 'rough' ? 5.3 : ground === 'green' ? 1.65 : 3.5
      const speed = Math.hypot(vx, vz)
      const factor = Math.max(0, speed - brake * dt) / (speed || 1)
      vx *= factor; vz *= factor
    }
    p.x += vx * dt; p.z += vz * dt
    const dx = p.x - prev.x, dz = p.z - prev.z
    const t = clamp(((target.x - prev.x) * dx + (target.z - prev.z) * dz) / (dx * dx + dz * dz || 1))
    const cupDist = Math.hypot(prev.x + dx * t - target.x, prev.z + dz * t - target.z)
    if (y < 0.17 && cupDist < 0.24 && Math.hypot(vx, vz) < 3.15) stop(true)
    else if (Math.abs(p.x) > 8 || p.z > 11 || p.z < -15) stop(false, true)
    else if (!airborne && Math.hypot(vx, vz) < 0.04) stop(distance() < 0.24)
  }
  function act(index: number, a: Action) {
    if (index !== active() || index < 0 || moving || wait > 0 || finished) return
    if (a.kind === 'club') { club = (club + 1) % 3; return }
    const chosen = ['drive', 'iron', 'putt'].indexOf(a.kind)
    if (chosen >= 0) club = chosen
    strike(a.power, a.aim, a.spin)
  }
  function frame(): GameFrame {
    const p = positions[turn], target = holes[hole], lie = surfaceNames[golfSurface(p.x, p.z, target)]
    const entities: Entity[] = [
      { id: 'cup', kind: 'flag', x: target.x, y: 0, z: target.z },
      { id: 'ball', kind: 'ball', x: p.x, y: Math.max(0.09, y), z: p.z },
      avatar('p0', players[turn], start.x - 0.55, start.z + 0.2, moving && time < 0.46 ? (club === 2 ? 'putt' : 'swing') : ''),
    ]
    const stance = moving ? start : p
    const facing = Math.atan2(target.x - stance.x, target.z - stance.z)
    entities[2].yaw = facing + 0.82
    if (!moving) { entities[2].x = p.x - 0.55; entities[2].z = p.z + 0.2 }
    return {
      entities, view: moving && club !== 2 ? 'flight' : club === 2 ? 'putt' : 'address', scores: players.map((player, i) => ({ label: player.name, character: player.character, value: String(scores[i]) })),
      activePlayer: active(), finished, winner, event: events.current,
      status: words('Hoyo ' + (hole + 1) + ' · Par ' + target.par + ' · ' + players[turn].name, 'Hole ' + (hole + 1) + ' · Par ' + target.par + ' · ' + players[turn].name),
      hint: moving || wait > 0 || finished ? notice : words(
        clubs[club].es + ' · ' + distance().toFixed(1) + ' m · ' + lie.es + ' · Viento ' + (target.wind > 0 ? '→' : '←'),
        clubs[club].en + ' · ' + distance().toFixed(1) + ' m · ' + lie.en + ' · Wind ' + (target.wind > 0 ? '→' : '←')),
    }
  }
  return { step, act, frame }
}
