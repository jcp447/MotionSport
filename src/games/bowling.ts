import RAPIER from '@dimforge/rapier3d-compat'
import type { Action, Entity, GameConfig, GameEngine, GameFrame, LocalText } from '../core/types'
import { BowlingCard } from './bowlingScore'

const text = (es: string, en: string): LocalText => ({ es, en })
const clamp = (n: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, n))
const dt = 1 / 120
const releaseZ = 9, headPinZ = -9.29, halfLane = 0.525, radius = 0.1085
type Pin = { id: string; body: RAPIER.RigidBody }
let initialized: Promise<void> | undefined

/** Revolved pin outline, in metres relative to its base. */
function pinShape() {
  const profile = [[0, 0.027], [0.018, 0.037], [0.07, 0.055], [0.12, 0.0605], [0.17, 0.048], [0.23, 0.022], [0.275, 0.02], [0.322, 0.032], [0.353, 0.03], [0.38, 0.013]]
  // Two convex parts keep the narrow neck and keep the weighted belly close to the floor.
  return [profile.slice(0, 7), profile.slice(6)].map(rows => {
    const points = rows.flatMap(([y, r]) => Array.from({length: 12}, (_, i) => {
      const angle = i * Math.PI / 6
      return [r * Math.cos(angle), y, r * Math.sin(angle)]
    }).flat())
    return RAPIER.ColliderDesc.convexHull(new Float32Array(points))!
      .setFriction(0.42).setRestitution(0.26)
  })
}

export async function createGame(config: GameConfig): Promise<GameEngine> {
  initialized ??= RAPIER.init()
  await initialized
  const world = new RAPIER.World({x: 0, y: -9.81, z: 0})
  world.timestep = dt
  world.numSolverIterations = 6
  world.createCollider(RAPIER.ColliderDesc.cuboid(halfLane, 0.08, 11.6).setTranslation(0, -0.08, -0.6).setFriction(0.24).setRestitution(0.04))
  const shapes = pinShape()
  shapes[0].setMass(1.40)
  shapes[1].setMass(0.13)
  let pins: Pin[] = [], ball: RAPIER.RigidBody | undefined
  let phase: 'ready' | 'rolling' | 'result' | 'finished' = 'ready'
  let active = 0, elapsed = 0, afterDeck = 0, turnTime = 0, accumulator = 0, spin = 0
  let releaseX = 0
  let gutter = false, newRack = true, changeTurn = false, disposed = false
  let fallen = new Set<string>()
  let status = text('Pista preparada', 'Lane ready')
  let event: GameFrame['event']
  const cards = config.players.map(() => new BowlingCard())
  const practiceThrows = config.players.map(() => 0)
  const practiceScore = config.players.map(() => 0)
  const training = config.mode === 'training'
  const emit = (kind: NonNullable<GameFrame['event']>['kind']) => { event = {id: (event?.id ?? 0) + 1, kind} }
  function rack() {
    for (const p of pins) world.removeRigidBody(p.body)
    pins = []
    for (let row = 0; row < 4; row++) {
      for (let column = 0; column <= row; column++) {
        const p = world.createRigidBody(RAPIER.RigidBodyDesc.dynamic()
          .setTranslation((column - row / 2) * 0.3048, 0.001, headPinZ - row * 0.264)
          .setLinearDamping(0.09).setAngularDamping(0.17).setCanSleep(true))
        for (const s of shapes) world.createCollider(s, p)
        pins.push({id: 'pin' + pins.length, body: p})
      }
    }
  }

  function beginTurn() {
    if (ball) { world.removeRigidBody(ball); ball = undefined }
    if (changeTurn) active = (active + 1) % cards.length
    if (newRack || changeTurn) rack()
    else {
      pins = pins.filter(pin => {
        if (!fallen.has(pin.id)) return true
        world.removeRigidBody(pin.body)
        return false
      })
    }
    fallen = new Set()
    phase = 'ready'
    releaseX = 0
    status = text('Tu lanzamiento', 'Your delivery')
    turnTime = 0
  }

  function act(player: number, action: Action) {
    if (disposed || phase !== 'ready' || player !== active) return
    const power = clamp(action.power, 0, 1), aim = clamp(action.aim, -1, 1)
    spin = clamp(action.spin, -1, 1)
    const speed = 3.9 + power ** 0.78 * 6.8
    const startX = aim * 0.14
    releaseX = startX * 3.2
    const vx = (aim * 0.77 - startX) * speed / (releaseZ - headPinZ)
    ball = world.createRigidBody(RAPIER.RigidBodyDesc.dynamic()
      .setTranslation(startX, radius + 0.014 + power * .025, releaseZ)
      .setLinvel(vx, 0, -speed).setAngvel({x: -speed / radius, y: spin * 8, z: -vx / radius})
      .setCcdEnabled(true).setCanSleep(false))
    world.createCollider(RAPIER.ColliderDesc.ball(radius).setMass(6.6).setRestitution(0.18).setFriction(0.20), ball)
    elapsed = afterDeck = 0
    gutter = false
    phase = 'rolling'
    status = text('Bola en pista', 'Ball in play')
    emit('hit')
  }

  function fallenPins() {
    return pins.filter(({body}) => {
      const q = body.rotation(), pos = body.translation()
      const up = 1 - 2 * (q.x * q.x + q.z * q.z)
      return up < 0.51 || Math.abs(pos.x) > halfLane + 0.025 || pos.z < -10.95 || pos.y < -0.045
    })
  }

  function finishDelivery() {
    fallen = new Set((gutter ? [] : fallenPins()).map(p => p.id))
    const knocked = fallen.size
    const card = cards[active], previous = card.standing()
    const result = card.add(knocked)
    const strike = knocked === 10
    const spare = knocked < 10 && knocked === previous
    const word = strike ? text('¡Pleno!', 'Strike!') : spare ? text('¡Semipleno!', 'Spare!') :
      gutter ? text('Canal', 'Gutter ball') : text(knocked + (knocked === 1 ? ' bolo' : ' bolos'), knocked + (knocked === 1 ? ' pin' : ' pins'))
    status = text(word.es + ' · ' + config.players[active].name, word.en + ' · ' + config.players[active].name)
    emit(strike || spare || knocked > 0 ? 'score' : 'miss')
    practiceThrows[active]++
    practiceScore[active] += knocked
    changeTurn = training || result.ended
    newRack = training || result.newRack
    turnTime = 1.55
    if (training) {
      // Practice uses five independent racks per player. Scorecards count pins here.
      cards[active] = new BowlingCard()
    }
    if (training ? practiceThrows.every(n => n >= 5) : cards.every(c => c.done)) {
      phase = 'finished'
      emit('win')
    } else phase = 'result'
  }

  function tick() {
    if (phase === 'result') {
      if ((turnTime -= dt) <= 0) beginTurn()
      return
    }
    if (phase !== 'rolling' || !ball) return
    elapsed += dt
    const pos = ball.translation()
    if (!gutter && pos.z > headPinZ + 0.23 && Math.abs(pos.x) > halfLane + 0.025) {
      gutter = true
      // Ball crossing the gutter edge before the deck is dead even if it rebounds.
      ball.collider(0).setCollisionGroups(0)
      status = text('Canal', 'Gutter ball')
    }
    if (!gutter && pos.z < 1.5 && pos.z > headPinZ + 0.3 && Math.abs(spin) > 0.01) {
      // Lane oil thins near the pins, increasing sideways traction.
      const dryLane = clamp((1.5 - pos.z) / 10.5, 0, 1)
      const lateralSpeed = ball.linvel().x
      // The dry end of the lane converts side rotation into a hook. Faster balls
      // spend less time here, and a ball already hooking loses lateral slip.
      const traction = dryLane * dryLane * (spin * 2.0 - lateralSpeed * 0.65)
      ball.applyImpulse({x: traction * ball.mass() * dt, y: 0, z: 0}, true)
    }
    world.step()
    if (gutter || pos.z < headPinZ + 0.15 || afterDeck > 0 || elapsed > 5.4) afterDeck += dt
    if (afterDeck > (gutter ? 0.5 : 2.45) || elapsed > 8.0) finishDelivery()
  }

  rack()
  return {
    step(seconds) {
      if (disposed) return
      accumulator += clamp(seconds, 0, 0.25)
      while (accumulator >= dt) { tick(); accumulator -= dt }
    },
    act,
    frame() {
      const pos = ball?.translation() ?? { x: 0, y: 0.44, z: releaseZ + 0.42 }
      const entities: Entity[] = pins.map(({ id, body }) => {
        const q = body.rotation(), base = body.translation()
        const ux = 2 * (q.x * q.y - q.z * q.w), uz = 2 * (q.y * q.z + q.x * q.w)
        const up = clamp(1 - 2 * (q.x * q.x + q.z * q.z), -1, 1)
        return {id, kind: 'pin', x: base.x * 3.2, y: base.y * 2, z: base.z, tilt: Math.acos(up), yaw: Math.atan2(ux, uz)}
      })
      if (phase === 'ready' || (phase === 'rolling' && elapsed < 0.72)) {
        const slide = phase === 'ready' ? 0 : Math.min(1, elapsed / 0.34)
        entities.push({ id: 'bowler' + active, kind: 'player', color: config.players[active].color,
          x: releaseX - 0.58, y: 0, z: releaseZ + 0.97 - slide * 0.67, yaw: Math.PI,
          action: phase === 'ready' ? 'grip' : 'roll' })
      }
      entities.push({ id: 'ball', kind: 'ball', x: pos.x * 3.2, y: pos.y * 2, z: pos.z, color: config.players[active].color, rotation: ball?.rotation() })
      const card = cards[active], count = card.frames.length
      const roll = card.frames[count - 1].length + 1
      const frame: GameFrame = {
        entities, view: phase === 'ready' ? 'approach' : phase === 'rolling' && afterDeck === 0 ? 'flight' : 'deck', activePlayer: active, status, event, finished: phase === 'finished',
        scores: cards.map((c, i) => ({label: config.players[i].name, value: String(training ? practiceScore[i] : c.total) })),
        hint: training
          ? text('Práctica · ' + Math.min(practiceThrows[active] + 1, 5) + '/5', 'Practice · ' + Math.min(practiceThrows[active] + 1, 5) + '/5')
          : text('Cuadro ' + count + '/10 · ' + (phase === 'ready' ? 'Lanzamiento ' + roll : config.players[active].name),
              'Frame ' + count + '/10 · ' + (phase === 'ready' ? 'Ball ' + roll : config.players[active].name))
      }
      if (frame.finished) {
        const scores = training ? practiceScore : cards.map(c => c.total)
        const best = scores.indexOf(Math.max(...scores))
        if (scores.filter(n => n === scores[best]).length === 1) frame.winner = best
      }
      return frame
    },
    dispose() { if (!disposed) { world.free(); disposed = true } }
  }
}
