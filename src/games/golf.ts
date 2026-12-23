import { makeOpponentPicker } from './courtRoster'
import type { Action, Entity, GameConfig, GameEngine, GameFrame } from '../core/types'
import { avatar, clamp, Events, skill, words } from './sportTools'

const pickGolfers = makeOpponentPicker()
import { holes, elevation, grove, pond } from '../core/linksCourse'
import type { MotionPose } from '../motion/types'
import { Vector3 } from 'three'
const clubs = [words('Driver', 'Driver'), words('Hierro', 'Iron'), words('Putter', 'Putter')]
const tee = (hole: number) => ({ x: holes[hole].teeX, z: 8 })
export function golfSurface(x: number, z: number, cup: { x: number; z: number }) {
  if (Math.hypot(x - cup.x, z - cup.z) < 2.45) return 'green'
  if (pond(x, z)) return 'water'
  if (x > 2 && x < 5 && Math.abs(z) < 2) return 'sand'
  return Math.abs(x) > 4.5 ? 'rough' : 'fairway'
}
const surfaceNames = {
  water: words('Agua', 'Water'),
  green: words('Green', 'Green'),
  sand: words('Búnker', 'Bunker'),
  rough: words('Hierba alta', 'Rough'),
  fairway: words('Calle', 'Fairway'),
}

export function createGame(config: GameConfig): GameEngine {
  const players = config.players.slice(0, 4)
  if (players.length === 1 && config.mode !== 'training')
    players.push({ ...pickGolfers(config, 2)[0], id: 'cpu' })
  const card = players.map(() => holes.map(() => 0))
  let heading = 0,
    angle = 0,
    loaded = 0,
    armed = false,
    prev: MotionPose | null = null,
    face = 0,
    pitch = 0,
    peak = 0,
    backspin = 0
  const scores = players.map(() => 0)
  const positions = players.map(() => tee(0))
  const holed = players.map(() => false)
  const events = new Events()
  let hole = 0,
    turn = 0,
    club = 0,
    y = 0,
    vx = 0,
    vy = 0,
    vz = 0,
    spin = 0,
    time = 0
  let moving = false,
    airborne = false,
    finished = false
  let wait = 0,
    start = tee(0),
    winner: number | undefined
  let notice = words('Salida', 'Tee off')
  const active = () => (turn < config.players.length ? turn : -1)
  const distance = () => Math.hypot(positions[turn].x - holes[hole].x, positions[turn].z - holes[hole].z)
  function next() {
    if (holed.every(Boolean)) {
      if (hole + 1 === (config.mode === 'training' ? 1 : holes.length)) {
        finished = true
        const best = Math.min(...scores),
          index = scores.indexOf(best)
        winner =
          scores.filter((n) => n === best).length > 1 ? undefined : index < config.players.length ? index : -1
        notice = words('Tarjeta completada', 'Scorecard complete')
        events.emit('win', undefined, 'bell', 'Round complete')
        return
      }
      hole++
      for (let i = 0; i < players.length; i++) {
        positions[i] = tee(hole)
        holed[i] = false
      }
      turn = 0
    } else {
      do {
        turn = (turn + 1) % players.length
      } while (holed[turn])
    }
    heading = angle = loaded = face = pitch = peak = 0
    prev = null
    armed = false
    const remaining = distance()
    club = remaining < 3.2 ? 2 : remaining < 9 ? 1 : 0
    time = 0
  }
  function stop(sunk: boolean, penalty = false) {
    const { x: penaltyX, z: penaltyZ } = positions[turn]
    moving = false
    airborne = false
    y = 0
    vx = vy = vz = 0
    if (penalty) {
      scores[turn]++
      card[turn][hole]++
      positions[turn] = { ...start }
    }
    const n = card[turn][hole],
      delta = n - holes[hole].par
    if (n >= holes[hole].par + 5) holed[turn] = true
    if (sunk) {
      holed[turn] = true
      positions[turn] = { x: holes[hole].x, z: holes[hole].z }
    }
    notice = sunk
      ? words('¡Dentro!', 'In the cup!')
      : penalty
        ? words('Fuera de límites · +1', 'Out of bounds · +1')
        : words('Bola en reposo', 'Ball at rest')
    const label =
      n === 1
        ? 'Hole in one'
        : delta <= -2
          ? 'Eagle'
          : delta === -1
            ? 'Birdie'
            : !delta
              ? 'Par'
              : delta === 1
                ? 'Bogey'
                : '+' + delta
    if (sunk) notice = words(label, label)
    else if (holed[turn]) notice = words('Límite de golpes', 'Stroke limit')
    else if (penalty && pond(penaltyX, penaltyZ)) notice = words('Agua · +1', 'Water · +1')
    events.emit(
      sunk ? 'score' : penalty ? 'miss' : 'hit',
      undefined,
      sunk ? 'cup' : penalty ? 'water' : 'sand',
      sunk ? label : undefined,
    )
    wait = 0.9
  }
  function strike(power: number, aim: number, curve: number) {
    start = { ...positions[turn] }
    const target = holes[hole],
      ground = golfSurface(start.x, start.z, target)
    const angle = Math.atan2(target.x - start.x, target.z - start.z) + clamp(aim, -1, 1) * 0.62
    const loft = club === 2 ? 0 : clamp([0.38, 0.84][club] + pitch * 0.21, 0.18, 1.14)
    backspin = club === 2 ? 0 : 0.18 + loft * 0.65
    const terrain = ground === 'sand' ? (club === 1 ? 0.9 : 0.53) : ground === 'rough' ? 0.8 : 1
    const strength = clamp(power, 0.055, 1)
    const speed = [13.1, 9.1, 4.3][club] * strength ** (club === 2 ? 1.18 : 0.91) * terrain
    vx = Math.sin(angle) * speed * Math.cos(loft)
    vz = Math.cos(angle) * speed * Math.cos(loft)
    vy = speed * Math.sin(loft)
    y = elevation(start.x, start.z) + 0.09
    spin = clamp(curve, -1, 1)
    peak = strength
    card[turn][hole]++
    scores[turn]++
    moving = true
    airborne = club !== 2
    time = 0
    notice = words('Golpe en juego', 'Shot in play')
    events.emit('hit', turn, club === 2 ? 'putt' : ground === 'sand' ? 'sand' : 'drive')
  }
  function cpuShot() {
    const d = distance(),
      precision = skill(config.difficulty)
    // Pick a club whose carry and roll cover this lie; normal puts never exceed 4 m.
    club = d < 3.4 ? 2 : d < 8 ? 1 : 0
    let p =
      club === 2
        ? (Math.sqrt(2 * 1.65 * d) / 4.3) ** (1 / 1.18)
        : Math.sqrt(d / (club === 1 ? 10.1 : 25)) ** (1 / 0.91)
    if (golfSurface(positions[turn].x, positions[turn].z, holes[hole]) === 'rough') p /= 0.8
    strike(
      p * (0.985 + (Math.random() - 0.5) * 0.14 * (1 - precision)),
      (Math.random() - 0.5) * 0.32 * (1 - precision),
      0,
    )
  }
  function tick(dt: number) {
    if (finished) return
    if (wait > 0) {
      wait -= dt
      if (wait <= 0) next()
      return
    }
    time += dt
    if (!moving) {
      if (active() < 0 && time >= 1.0) cpuShot()
      return
    }
    const p = positions[turn],
      target = holes[hole]
    const prev = { ...p }
    if (airborne) {
      // Drag opposes flight. Side spin and backspin act normal to velocity.
      const speed = Math.hypot(vx, vy, vz)
      const ax = target.wind - 0.008 * speed * vx - 0.16 * spin * vz
      const az = -0.008 * speed * vz + 0.16 * spin * vx
      vy += (0.11 * backspin * Math.hypot(vx, vz) - 0.008 * speed * vy) * dt
      vx += ax * dt
      vz += az * dt
      spin *= Math.exp(-dt * 0.44)
      y += vy * dt - 4.905 * dt * dt
      vy -= 9.81 * dt
      if (y <= (pond(p.x, p.z) ? 0.295 : elevation(p.x, p.z)) + 0.09 && vy < 0) {
        const surface = golfSurface(p.x, p.z, target)
        if (surface === 'water') {
          stop(false, true)
          return
        }
        events.emit('hit', undefined, surface === 'sand' ? 'sand' : 'putt')
        const bounce = surface === 'sand' ? 0.06 : surface === 'rough' ? 0.12 : 0.24
        const grip = surface === 'sand' ? 0.39 : surface === 'rough' ? 0.56 : 0.76
        y = elevation(p.x, p.z) + 0.09
        vy *= -bounce
        vx *= grip
        vz *= grip
        if (vy < 1.05) {
          airborne = false
          vy = 0
        }
      }
    } else {
      const ground = golfSurface(p.x, p.z, target)
      if (ground === 'water') {
        stop(false, true)
        return
      }
      y = elevation(p.x, p.z) + 0.09
      vx -= ((9.81 * (elevation(p.x + 0.02, p.z) - elevation(p.x - 0.02, p.z))) / 0.04) * dt
      vz -= ((9.81 * (elevation(p.x, p.z + 0.02) - elevation(p.x, p.z - 0.02))) / 0.04) * dt
      const brake = ground === 'sand' ? 8.5 : ground === 'rough' ? 5.3 : ground === 'green' ? 1.65 : 3.5
      const speed = Math.hypot(vx, vz)
      const factor = Math.max(0, speed - brake * dt) / (speed || 1)
      vx *= factor
      vz *= factor
    }
    p.x += vx * dt
    p.z += vz * dt
    for (const [x, z] of grove) {
      const dist = Math.hypot(p.x - x, p.z - z) || 0.001
      const r = y > 1.45 ? 0.77 : 0.22
      if (dist >= r || y > 3.7) continue
      const nx = (p.x - x) / dist,
        nz = (p.z - z) / dist,
        inward = vx * nx + vz * nz
      if (inward < 0) {
        vx = (vx - 1.3 * inward * nx) * 0.61
        vz = (vz - 1.3 * inward * nz) * 0.61
        events.emit('hit', undefined, 'guard')
      }
    }
    const dx = p.x - prev.x,
      dz = p.z - prev.z
    const t = clamp(((target.x - prev.x) * dx + (target.z - prev.z) * dz) / (dx * dx + dz * dz || 1))
    const cupDist = Math.hypot(prev.x + dx * t - target.x, prev.z + dz * t - target.z)
    if (y < elevation(p.x, p.z) + 0.17 && cupDist < 0.24 && Math.hypot(vx, vz) < 3.15) stop(true)
    else if (Math.abs(p.x) > 8 || p.z > 11 || p.z < -15) stop(false, true)
    else if (!airborne && Math.hypot(vx, vz) < 0.04) stop(distance() < 0.24)
  }
  function step(dt: number) {
    for (let left = dt; left > 1e-8; left -= 1 / 120) tick(Math.min(left, 1 / 120))
  }
  function track(i: number, p: MotionPose | null) {
    if (i !== active() || i < 0 || finished) return
    if (!p || !prev || prev.epoch !== p.epoch || p.time - prev.time > 150) {
      if (!p || prev) armed = false
      prev = p
      loaded = 0
      angle = face = pitch = peak = 0
      return
    }
    const dt = (p.time - prev.time) / 1000
    if (dt <= 0) return
    const body = config.body?.get(i),
      side = p.hand === 'left' ? -1 : 1
    const axis = new Vector3(0, 0, 1).applyQuaternion(p.q)
    const last = angle
    angle = clamp(
      Math.atan2(axis.x * side, axis.z) + 0.26 * (body?.turn ?? 0) * (body?.weight ?? 0),
      -2.45,
      2.45,
    )
    pitch = axis.y
    face = clamp(p.q.z * side * Math.sign(p.q.w), -0.6, 0.6)
    prev = p
    if (moving || wait > 0) return
    const back = club === 2 ? 0.07 : 0.21
    if (angle > back) {
      loaded = Math.max(loaded, angle)
    }
    if (loaded && angle < last) {
      const speed = (0.8 * (last - angle)) / dt + 0.2 * Math.abs(p.omega.y)
      peak = Math.max(peak, clamp(speed / (club === 2 ? 5 : 10) + Math.max(0, p.acceleration.z) * 0.012))
      if (angle <= 0.035) {
        if (armed && speed > 0.32) strike(peak, heading + face * 0.51, face * 1.6)
        loaded = 0
        armed = false
      }
    } else if (angle > last + 0.01) peak = 0
  }
  function act(index: number, a: Action) {
    if (index !== active() || index < 0 || moving || wait > 0 || finished) return
    if (a.kind === 'aimleft' || a.kind === 'aimright') {
      heading = clamp(heading + (a.kind === 'aimleft' ? 0.055 : -0.055), -1, 1)
      return
    }
    if (a.kind === 'address') {
      armed = !armed
      peak = loaded = 0
      return
    }
    if (a.kind === 'club') {
      club = (club + 1) % 3
      loaded = peak = 0
      return
    }
    const chosen = ['drive', 'iron', 'putt'].indexOf(a.kind)
    if (chosen >= 0) club = chosen
    armed = false
    strike(a.power, heading + a.aim, a.spin)
  }
  function frame(): GameFrame {
    const p = positions[turn],
      target = holes[hole],
      lie = surfaceNames[golfSurface(p.x, p.z, target)]
    const entities: Entity[] = [
      { id: 'cup' + hole, kind: 'flag', x: target.x, y: elevation(target.x, target.z), z: target.z },
      { id: 'ball', kind: 'ball', x: p.x, y: Math.max(0.09 + elevation(p.x, p.z), y), z: p.z },
      avatar(
        'p' + turn,
        players[turn],
        start.x - 0.55,
        start.z + 0.2,
        moving && time < 0.46 ? (club === 2 ? 'putt' : 'swing') : '',
      ),
    ]
    for (const side of [-1,1]) {
      entities.push({kind:'target',id:'tee'+side,x:target.teeX+side*.92,y:.05,z:8.1})
    }
    const stance = moving || wait > 0 || finished ? start : p
    const facing = Math.atan2(target.x - stance.x, target.z - stance.z) + heading * 0.62
    const actor = entities[2],
      side = prev?.hand === 'left' ? -1 : 1
    actor.x = stance.x + side * 0.59 * Math.cos(facing)
    actor.z = stance.z - side * 0.59 * Math.sin(facing)
    actor.y = elevation(stance.x, stance.z)
    actor.yaw = facing - (side * Math.PI) / 2
    actor.body = config.body?.get(turn)
    actor.clubAngle = -side * (prev ? angle : moving ? -1.35 * clamp(time * 4) : 0)
    if (holed[turn] && !distance()) {
      actor.action = 'bowl-celebrate'
      actor.expression = 'celebrate'
    }
    if (!moving)
      for (let k = 1; k <= 8; k++) {
        const len = k * (club === 2 ? 0.2 : 0.48),
          x = p.x + Math.sin(facing) * len,
          z = p.z + Math.cos(facing) * len
        entities.push({ kind: 'target', id: 'aim' + k, x, z, y: elevation(x, z) + 0.046 })
      }
    return {
      golf: {
        armed,
        power: peak,
        wind: target.wind,
        // Keep the address line as a tracking axis, even as the ball passes the flag.
        bearing: moving || wait > 0 || finished
          ? Math.atan2(target.x - start.x, target.z - start.z)
          : Math.atan2(target.x - p.x, target.z - p.z),
        card: card.map((row) => row.slice()),
        angle,
        club: clubs[club],
      },
      entities,
      view: moving && club !== 2 ? 'flight' : club === 2 ? 'putt' : 'address',
      scores: players.map((player, i) => ({
        label: player.name,
        character: player.character,
        value: String(scores[i]),
      })),
      activePlayer: active(),
      finished,
      winner,
      event: events.current,
      status: words(
        'Hoyo ' + (hole + 1) + ' · Par ' + target.par + ' · ' + players[turn].name,
        'Hole ' + (hole + 1) + ' · Par ' + target.par + ' · ' + players[turn].name,
      ),
      hint:
        moving || wait > 0 || finished
          ? notice
          : words(
              clubs[club].es +
                ' · ' +
                distance().toFixed(1) +
                ' m · ' +
                lie.es +
                ' · Viento ' +
                (target.wind > 0 ? '→' : '←'),
              clubs[club].en +
                ' · ' +
                distance().toFixed(1) +
                ' m · ' +
                lie.en +
                ' · Wind ' +
                (target.wind > 0 ? '→' : '←'),
            ),
    }
  }
  return { step, act, frame, track }
}
