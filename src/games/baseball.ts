import { Quaternion, Vector3 } from 'three'
import type { Action, BaseballFrame, BaseballSound, Entity, GameConfig, GameEngine, GameFrame } from '../core/types'
import { PoseTimeline } from '../motion/timeline'
import { solveArmReach } from '../motion/arm'
import { flatPhone, stringsToPhone } from '../motion/grip'
import type { ArmPose, MotionPose, Vec3 } from '../motion/types'
import { avatar, clamp, Events, opposite, skill, teams, words, type Side } from './sportTools'
import { makeOpponentPicker } from './courtRoster'
import { sweepContact } from './contactSweep'
import { bounceBall, gravity, type BallSpec } from './ballPhysics'
import { baseballBaseRoute as runnerRoute, baseballFenceHalfWidth, baseballFenceHeight, baseballFenceZ, baseballFenceSlope,
  baseballMoundZ as moundZ, baseballPlateZ as plateZ, baseballFirstThirdZ, baseballInfieldDirt, baseballRunScale,
  baseballCarryScale, baseballPitchScale, isFairBaseballPosition } from '../core/baseballField'
import { baseballBat } from '../core/baseballBat'

const ballRadius = .055
const ballMass = .145
const contactAssist = .18
const baseballMagnus = .00045
const baseballDrag = .00052
const pitchDrag = baseballDrag / baseballPitchScale
const pitchMagnus = baseballMagnus / baseballPitchScale
const flightDrag = baseballDrag / baseballCarryScale
const flightMagnusCoefficient = baseballMagnus / baseballCarryScale
const runnerSpeed = 11.4
const fieldThrowSpeed = 36
const fielderSpeed = 9.1
const cpuSwingCenter = 1 - (1 - .865) / baseballPitchScale
const readyBatRotation = new Quaternion().setFromAxisAngle(new Vector3(1, 0, 0), -1.08)
const groundSpec: BallSpec = { radius: ballRadius, physicalRadius: ballRadius, drag: baseballDrag,
  magnus: baseballMagnus, spinDecay: .32, restitution: .42, friction: .33 }
const armLinks = [.365, .335] as const
const yAxis = new Vector3(0, 1, 0)
const pitchNeutral = {
  left: new Quaternion().copy(flatPhone).multiply(stringsToPhone('left')).invert(),
  right: new Quaternion().copy(flatPhone).multiply(stringsToPhone('right')).invert(),
}
const pitchWindupMs = 900
const fieldingGather = .12
const defensiveSpots = [
  { id: 'catcher', x: 0, z: plateZ + 1.55 },
  { id: 'first-base', x: 3.2 * baseballRunScale, z: baseballFirstThirdZ },
  { id: 'second-base', x: 2.65 * baseballRunScale, z: plateZ - 7.6 * baseballRunScale },
  { id: 'third-base', x: -3.2 * baseballRunScale, z: baseballFirstThirdZ },
  { id: 'shortstop', x: -2.55 * baseballRunScale, z: plateZ - 7.35 * baseballRunScale },
  { id: 'left-field', x: -7.3 * baseballCarryScale, z: plateZ - 13.1 * baseballCarryScale },
  { id: 'center-field', x: 0, z: plateZ - 15.1 * baseballCarryScale },
  { id: 'right-field', x: 7.3 * baseballCarryScale, z: plateZ - 13.1 * baseballCarryScale },
]
const pickFielders = makeOpponentPicker()
type BatFrame = { base: Vector3; sweet: Vector3; tip: Vector3; axis: Vector3; rotation: Quaternion; hands: [ArmPose, ArmPose]; pose: MotionPose }
type BatPath = { base: Vector3; sweet: Vector3; tip: Vector3 }
const vector = (p: Vec3) => new Vector3(p.x, p.y, p.z)
const plain = (p: Vector3): Vec3 => ({ x: p.x, y: p.y, z: p.z })
const interpolate = (a: Vector3, b: Vector3, t: number) => a.clone().lerp(b, t)
const smooth = (fraction: number) => { const t = clamp(fraction); return t * t * (3 - 2 * t) }
const inStrikeZone = (point: Vec3) => Math.abs(point.x) <= .72 && point.y >= .70 && point.y <= 1.95

function pitchRotation(pose: MotionPose) {
  return new Quaternion().copy(pose.q).normalize()
}

function pitchGesture(pose: MotionPose, correction: Pick<Action, 'aim' | 'loft' | 'spin'>) {
  const rotation = pitchRotation(pose)
  const forward = new Vector3(0, 0, 1).applyQuaternion(rotation.clone().multiply(pitchNeutral[pose.hand]))
  const angular = vector(pose.omega).applyQuaternion(rotation)
  const { x, y, z } = pose.acceleration
  const strength = clamp((z - 2.2) / 17 + angular.length() / 34)
  return {
    power: .24 + strength * .76,
    aim: clamp(correction.aim + x / z * .68 + forward.x * .60, -1, 1),
    loft: clamp((correction.loft ?? 0) + y / z * .60 + forward.y * .64, -1, 1),
    spin: clamp(correction.spin + angular.z / 13, -1, 1),
  }
}

function pitcherHands(pose: MotionPose | undefined, prepared: boolean, follow: number): [ArmPose, ArmPose] {
  const side = pose?.hand === 'left' ? -1 : 1
  const rotation = pose ? pitchRotation(pose) : new Quaternion()
  const delta = pose ? rotation.clone().multiply(pitchNeutral[pose.hand]) : rotation
  const dominantReach = (prepared ? new Vector3(side * .32, .39, -.22)
    : new Vector3(side * .07, .05 - follow * .32, .32 + follow * .17)).applyQuaternion(delta)
  const hands = ([-1, 1] as const).map(handSide => {
    const shoulder = new Vector3(handSide * .235, 1.31, .02)
    const reach = handSide === side ? dominantReach : new Vector3(-handSide * .24, .04, .31)
    const { wrist, elbow } = solveArmReach(shoulder, reach, handSide, armLinks)
    return { hand: handSide < 0 ? 'left' as const : 'right' as const, shoulder: plain(shoulder),
      wrist: plain(wrist), elbow: plain(elbow), center: plain(wrist),
      rotation: { x: rotation.x, y: rotation.y, z: rotation.z, w: rotation.w } }
  })
  return [hands[0], hands[1]]
}

export function baseballMagnusAcceleration(spin: Vec3, velocity: Vec3) {
  return new Vector3().crossVectors(vector(spin), vector(velocity)).multiplyScalar(baseballMagnus)
}

export function baseballCatchable(ball: Vec3, defender: Vec3) {
  const gloveHeight = defender.y + 1.22 + clamp(ball.y - 1.45, 0, 1.25)
  return ball.y >= .6 && ball.y <= 3.2
    && Math.hypot(defender.x - ball.x, gloveHeight - ball.y, defender.z - ball.z) < .58
}

export function baseballCatchOnSegment(from: Vec3, to: Vec3, defender: Vec3) {
  const dx = to.x - from.x, dy = to.y - from.y, dz = to.z - from.z
  const gloveY = defender.y + clamp((from.y + to.y) * .5, 1.22, 2.9)
  const fraction = sweepContact(Math.hypot(dx, dy, dz), t =>
    Math.hypot(from.x + dx * t - defender.x, from.y + dy * t - gloveY, from.z + dz * t - defender.z) - .58)
  if (fraction === undefined) return false
  const y = from.y + dy * fraction
  return y >= .6 && y <= 3.2
}

export function baseballRunnerPosition(start: number, target: number, elapsed: number): Vec3 {
  let distance = Math.max(0, elapsed) * runnerSpeed
  const first = clamp(Math.floor(start), 0, runnerRoute.length - 1)
  const last = clamp(Math.floor(target), first, runnerRoute.length - 1)
  for (let i = first; i < last; i++) {
    const [x, z] = runnerRoute[i], [nextX, nextZ] = runnerRoute[i + 1]
    const segment = Math.hypot(nextX - x, nextZ - z)
    if (distance <= segment) {
      const progress = distance / segment
      return { x: x + (nextX - x) * progress, y: 0, z: z + (nextZ - z) * progress }
    }
    distance -= segment
  }
  const [x, z] = runnerRoute[last]
  return { x, y: 0, z }
}

export function baseballReachedBase(start: number, target: number, elapsed: number, speed = runnerSpeed) {
  const first = clamp(Math.floor(start), 0, runnerRoute.length - 1)
  const last = clamp(Math.floor(target), first, runnerRoute.length - 1)
  let distance = Math.max(0, elapsed) * speed
  for (let base = first; base < last; base++) {
    const [x, z] = runnerRoute[base], [nextX, nextZ] = runnerRoute[base + 1]
    const segment = Math.hypot(nextX - x, nextZ - z)
    if (distance < segment) return base
    distance -= segment
  }
  return last
}
export function baseballTagUpDestination(start: number, elapsed: number) {
  const target = Math.min(Math.floor(start) + 1, 4)
  return baseballReachedBase(start, target, elapsed) >= target ? target : start
}
export function baseballRunnerTagged(runner: Pick<Vec3, 'x' | 'z'>, tag: Pick<Vec3, 'x' | 'z'>, radius = .8) {
  return Math.hypot(runner.x - tag.x, runner.z - tag.z) < radius
}

function trackedBat(pose: MotionPose & { displacement?: Vec3 }): BatFrame {
  const rotation = new Quaternion(pose.q.x, pose.q.y, pose.q.z, pose.q.w).normalize()
  const side = pose.hand === 'right' ? -1 : 1
  const axis = new Vector3(0, 0, 1).applyQuaternion(rotation).normalize()
  const shoulder = (s: number) => new Vector3(s * .235, 1.31, .02)
  const dominantShoulder = shoulder(side)
  const reach = new Vector3(side * .19, .075, .30).applyQuaternion(rotation)
  if (pose.displacement) reach.addScaledVector(vector(pose.displacement), 1.45)
  reach.clampLength(.20, .66)
  const dominantWrist = dominantShoulder.clone().add(reach)
  const supportWrist = dominantWrist.clone().addScaledVector(axis, baseballBat.upperHand - baseballBat.lowerHand)
  const makeHand = (handSide: number, wrist: Vector3): ArmPose => {
    const origin = shoulder(handSide)
    const solved = solveArmReach(origin, wrist.clone().sub(origin), handSide, armLinks)
    return {
      hand: handSide < 0 ? 'right' : 'left',
      shoulder: plain(origin), elbow: plain(solved.elbow), wrist: plain(solved.wrist),
      center: plain(solved.wrist), rotation: { x: rotation.x, y: rotation.y, z: rotation.z, w: rotation.w },
    }
  }
  const dominant = makeHand(side, dominantWrist)
  const support = makeHand(-side, supportWrist)
  const hands: [ArmPose, ArmPose] = side < 0 ? [support, dominant] : [dominant, support]
  return {
    base: dominantWrist, sweet: dominantWrist.clone().addScaledVector(axis, baseballBat.sweetSpot - baseballBat.lowerHand),
    tip: dominantWrist.clone().addScaledVector(axis, baseballBat.tip - baseballBat.lowerHand), axis, rotation, hands, pose,
  }
}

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
  if (bases[0] && bases[1] && bases[2]) return 1
  if (bases[0] && bases[1]) bases[2] = true
  else if (bases[0]) bases[1] = true
  else bases[0] = true
  return 0
}
export function createGame(config: GameConfig): GameEngine {
  const slots = teams(config), events = new Events(), runs = [0, 0]
  const fieldRoster = pickFielders({ ...config, players: slots }, slots.length + defensiveSpots.length * 2)
  const bases = [false, false, false], level = skill(config.difficulty)
  let playBasesStart = [false, false, false]
  const innings = config.mode === 'training' ? 1 : config.baseballInnings ?? 3
  const timelines = config.players.map(() => new PoseTimeline())
  const battingHands = config.players.map<MotionPose['hand']>(() => 'right')
  const contactPulses: { player: number; pulse: number }[] = []
  const sounds: BaseballSound[] = []
  let swingArmed = true, stepTravel = 0
  const emitSound = (kind: BaseballSound['kind'], strength: number) => {
    if (sounds.length < 24) sounds.push({ kind, strength: clamp(strength) })
  }
  const defenders = defensiveSpots.map(spot => ({ ...spot, homeX: spot.x, homeZ: spot.z, action: undefined as string | undefined,
    reach: undefined as { kind: 'dive' | 'leap'; age: number; dx: number; dz: number } | undefined }))
  let throwingFielder: typeof defenders[number] | undefined
  let receivingFielder: typeof defenders[number] | undefined
  let runningRunners: { id: string; start: number; target: number }[] = []
  let batter: Side = 0, inning = 1, outs = 0, strikes = 0, balls = 0
  let phase: BaseballFrame['phase'] = 'ready'
  let time = 0, length = 1, cpuSwing = false, cpuDelay = 0, cpuArc = .9, cpuTilt = 0
  let contact = 0, bearing = 0, flightRange = 0, flightHeight = 0, pending = 0
  let fairGrounder = false
  let canCatchFly = true
  let flightTime = 0, launchY = 0, runElapsed = 0, throwDuration = 0, throwTargetBase = 1
  let throwRunner = 'batter-runner', throwIsTag = false
  let doublePlayPending = false, doublePlayCompleted = false
  const outRunnerIds = new Set<string>()
  let batterPose = 0, batterCelebration = 0, pitchPose = 0
  let pitchSpeed = 0
  let returning = false
  let trackHit = false, nowMs = 0, pitchType: BaseballFrame['pitchType']
  let currentBat: BatFrame, currentPath: BatPath | undefined, batSpeed = 0
  let contactPath: BatPath | undefined
  let lastMiss: NonNullable<BaseballFrame['diagnostics']>['lastMiss'] = 'not-tracked'
  let contactInfo: NonNullable<BaseballFrame['contact']> | undefined
  let livePose: (MotionPose & { displacement?: Vec3 }) | undefined
  const pitchSettings = config.players.map(() => ({ kind: 'fastball', aim: 0, loft: 0, spin: 0 }))
  let releasedPitch: Action | undefined
  let releasePose: MotionPose | undefined
  let batterTechnique: 'swing' | 'bunt' | 'power' = 'swing'
  let batterAim = 0, batterLoft = 0, batterSpin = 0
  const windupAt = config.players.map(() => -Infinity)
  let finished = false, winner: number | undefined
  let message = words('Al bate', 'Play ball')
  let result: BaseballFrame['result']
  let safeBase: number | undefined
  const ball = { x: 0, y: 1.36, z: moundZ }
  const pitchBall = new Vector3()
  const pitchBallBefore = new Vector3()
  const pitchVelocity = new Vector3()
  const pitchSpin = new Vector3()
  const pitchAcceleration = new Vector3()
  const pitchAtPlate = new Vector3()
  let calledStrike = false
  const pitchProbeVelocity = new Vector3()
  const pitchProbeSpin = new Vector3()
  const pitchProbeAcceleration = new Vector3()
  const ballRotation = new Quaternion()
  const ballSpinAxis = new Vector3()
  const ballRotationStep = new Quaternion()
  const flightBallBefore = new Vector3()
  const throwFrom = new Vector3()
  const throwTo = new Vector3()
  const gatherFrom = new Vector3()
  const flightVelocity = new Vector3()
  const flightSpin = new Vector3()
  const flightAcceleration = new Vector3()
  const flightMagnus = new Vector3()
  const groundPosition = new Vector3()
  const groundBall = { position: groundPosition, velocity: flightVelocity, spin: flightSpin, rotation: ballRotation }
  const dirtAt = () => {
    const { z, radiusX, radiusZ, innerX, innerZ } = baseballInfieldDirt
    const infield = Math.hypot(ball.x / radiusX, (ball.z - z) / radiusZ) < 1
    const grass = Math.hypot(ball.x / innerX, (ball.z - z) / innerZ) < 1
    return infield && !grass || Math.hypot(ball.x / 1.35, (ball.z - moundZ) / 1.12) < 1
      || Math.hypot(ball.x / 2.2, (ball.z - plateZ + .18) / 1.94) < 1
      || ball.z >= baseballFirstThirdZ && ball.z <= plateZ && Math.abs(Math.abs(ball.x) - (plateZ - ball.z)) < .88
      || Math.abs(ball.x) <= baseballFenceHalfWidth && ball.z <= baseballFenceZ(ball.x) + 2.1
  }
  function meetFence(from: Vector3, canClear: boolean) {
    const before = from.z - baseballFenceZ(from.x), after = ball.z - baseballFenceZ(ball.x)
    if (before < 0 || after > 0) return false
    const crossing = before / Math.max(1e-8, before - after)
    const x = from.x + (ball.x - from.x) * crossing
    if (Math.abs(x) > baseballFenceHalfWidth) return false
    const y = from.y + (ball.y - from.y) * crossing
    const z = baseballFenceZ(x)
    if (!isFairBaseballPosition(x, z)) { strike(true); return true }
    if (canClear && y >= baseballFenceHeight + ballRadius) { beginHomeRun(); return true }
    const normal = new Vector3(-baseballFenceSlope(x), 0, 1).normalize()
    const closingSpeed = flightVelocity.dot(normal)
    if (closingSpeed >= 0) return false
    ball.x = x
    ball.z = z + .001
    canCatchFly = false
    fairGrounder = true
    flightVelocity.addScaledVector(normal, -closingSpeed * 1.28)
    flightVelocity.y *= .68
    flightSpin.multiplyScalar(.62)
    emitSound('wall', -closingSpeed / 15)
    return false
  }
  function bounceOffGround() {
    const dirt = dirtAt()
    const impact = -flightVelocity.y
    bounceBall(groundBall, { ...groundSpec, restitution: dirt ? .43 : .31, friction: dirt ? .33 : .47 })
    if (impact >= .8) emitSound(dirt ? 'dirt' : 'grass', impact / 10)
    if (flightVelocity.y < .85) flightVelocity.y = 0
    ball.y = ballRadius
  }
  function startRunners(distance: number) {
    runningRunners = []
    outRunnerIds.clear()
    throwIsTag = false
    doublePlayPending = false
    doublePlayCompleted = false
    playBasesStart = [...bases]
    runElapsed = 0
    for (let i = 0; i < bases.length; i++) {
      if (bases[i]) runningRunners.push({ id: `r${i + 1}`, start: i + 1, target: Math.min(i + 1 + distance, 4) })
    }
    runningRunners.push({ id: 'batter-runner', start: 0, target: Math.min(distance, 4) })
  }

  function batterHand(): MotionPose['hand'] {
    const human = slots[batter].human
    return battingHands[human] ?? 'right'
  }
  function batterX() { return batterHand() === 'right' ? -.45 : .45 }
  function livePitcher() {
    const human = slots[opposite(batter)].human
    const pose = phase === 'ready' ? timelines[human]?.sample(nowMs) ?? undefined : releasePose
    const prepared = phase === 'ready' && !!pose && nowMs - (windupAt[human] ?? -Infinity) <= pitchWindupMs
    return { pose, prepared }
  }
  function pathFor(batPose: BatFrame): BatPath {
    const x = batterX()
    const toWorld = (point: Vector3) => new Vector3(x - point.x, point.y, plateZ - point.z)
    return {
      base: toWorld(batPose.base.clone().addScaledVector(batPose.axis, baseballBat.contactStart - baseballBat.lowerHand)),
      sweet: toWorld(batPose.sweet),
      tip: toWorld(batPose.tip),
    }
  }
  function assistBatTowardPitch(batPose: BatFrame): BatFrame {
    const angularSpeed = Math.hypot(batPose.pose.omega.x, batPose.pose.omega.y, batPose.pose.omega.z)
    // The last metres of the approach share the batter's scale, independent of mound distance.
    const progress = 1 + (ball.z - plateZ) * baseballPitchScale / (plateZ - moundZ)
    const approach = clamp((progress - .58) / .28)
    const release = clamp((1.12 - progress) / .28)
    const window = approach * release
    if (angularSpeed < 1.2 || window <= 0) return batPose
    const path = pathFor(batPose)
    const start = vector(path.base), axis = vector(path.tip).sub(start)
    const along = clamp(vector(ball).sub(start).dot(axis) / Math.max(1e-8, axis.lengthSq()))
    const nearest = start.addScaledVector(axis, along)
    const correction = vector(ball).sub(nearest)
      .clampLength(0, Math.min(.42, (angularSpeed - 1.2) * .100) * window)
    const localShift = new Vector3(-correction.x, correction.y, -correction.z)
    batPose.base.add(localShift)
    batPose.sweet.add(localShift)
    batPose.tip.add(localShift)
    for (const hand of batPose.hands) {
      for (const point of [hand.shoulder, hand.elbow, hand.wrist, hand.center]) {
        point.x += localShift.x
        point.y += localShift.y
        point.z += localShift.z
      }
    }
    return batPose
  }
  function updateBat() {
    const human = slots[batter].human
    let pose = human >= 0 ? timelines[human].sample(nowMs, false) : null
    if (!pose && human < 0 && phase === 'pitch' && cpuSwing) {
      const progress = time / length
      const swingStart = cpuDelay - .15
      if (progress >= swingStart && progress <= cpuDelay) {
        const swing = clamp((progress - swingStart) / .15)
        const q = new Quaternion().setFromAxisAngle(yAxis, cpuArc * (swing - .5))
          .multiply(new Quaternion().setFromAxisAngle(new Vector3(1, 0, 0), cpuTilt * (1 - swing)))
        pose = {
          q: { x: q.x, y: q.y, z: q.z, w: q.w },
          omega: { x: -cpuTilt / (.15 * length), y: cpuArc / (.15 * length), z: 0 },
          acceleration: { x: 0, y: 0, z: 0 },
          displacement: { x: 0, y: 0, z: 0 },
          time: nowMs, epoch: 0, hand: 'right',
        }
        batterPose = .42
      }
    }
    livePose = human >= 0 ? pose ?? undefined : undefined
    const display = pose ?? timelines[human]?.sample(nowMs)
    currentBat = trackedBat(display ?? { q: readyBatRotation, omega: { x: 0, y: 0, z: 0 },
      acceleration: { x: 0, y: 0, z: 0 }, time: nowMs, epoch: 0, hand: batterHand() })
    if (pose && phase === 'pitch') currentBat = assistBatTowardPitch(currentBat)
    if (!pose) lastMiss = human >= 0 ? 'stale-pose' : undefined
    currentPath = pathFor(currentBat)
    contactPath = pose ? currentPath : undefined
  }
  updateBat()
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
    batterTechnique = 'swing'; batterAim = 0; batterLoft = 0; batterSpin = 0
    message = words('Cambio de lado', 'Side retired')
  }
  function dead() { phase = 'dead'; time = 0 }
  function runnerArrival(start: number, target: number) {
    let distance = 0
    for (let base = start; base < target; base++) {
      const [x, z] = runnerRoute[base], [nextX, nextZ] = runnerRoute[base + 1]
      distance += Math.hypot(nextX - x, nextZ - z)
    }
    return distance / runnerSpeed
  }
  function beginHomeRun() {
    result = bases.every(Boolean) ? 'grandSlam' : 'homeRun'
    message = result === 'grandSlam' ? words('¡Grand slam!', 'Grand slam!') : words('¡Jonrón!', 'Home run!')
    events.emit('score')
    emitSound('crowd', result === 'grandSlam' ? 1 : .82)
    for (const runner of runningRunners) runner.target = 4
    bases.fill(false)
    time = 0
    phase = 'home-run'
  }
  function updateHomeRun() {
    runningRunners = runningRunners.filter(runner => {
      if (baseballReachedBase(runner.start, runner.target, runElapsed) < 4) return true
      runs[batter]++
      if (runner.id === 'batter-runner') batterCelebration = 1.15
      return false
    })
    if (runningRunners.length) return
    newBatter()
    dead()
  }
  function rotateBall(spin: Vector3, dt: number) {
    const speed = spin.length()
    if (speed <= 1e-5) return
    ballSpinAxis.copy(spin).multiplyScalar(1 / speed)
    ballRotationStep.setFromAxisAngle(ballSpinAxis, speed * dt)
    ballRotation.multiply(ballRotationStep).normalize()
  }
  function strike(isFoul = false) {
    runningRunners = []
    if (strikes < 2 || !isFoul) strikes++
    result = isFoul ? 'foul' : 'strike'
    message = isFoul ? words('Bola de foul', 'Foul ball') : words('Strike', 'Strike')
    events.emit('miss')
    if (strikes >= 3) { outs++; result = 'out'; message = words('Ponche', 'Strikeout'); newBatter() }
    dead()
  }
  function pitch(a: Action, pose?: MotionPose) {
    if (phase !== 'ready') return
    phase = 'pitch'; time = 0; trackHit = false; events.emit('hit')
    lastMiss = undefined
    defenders.forEach(defender => { defender.action = undefined })
    contactInfo = undefined
    result = undefined
    safeBase = undefined
    pitchType = (['fastball', 'curve', 'screwball', 'splitter'].includes(a.kind) ? a.kind : 'fastball') as BaseballFrame['pitchType']
    pitchPose = .48
    releasedPitch = a
    releasePose = pose
    calledStrike = false
    const baseDuration = pitchType === 'splitter' ? .82 : pitchType === 'fastball' ? .56 : .66
    length = baseDuration - clamp(a.power) * .12
    if (config.mode === 'training') length += .08
    const destination = clamp(a.aim, -1, 1) * 1.12
    let high = 1.23 + clamp(a.loft ?? 0, -1, 1) * .79
    if (pitchType === 'curve') high -= .12
    if (pitchType === 'splitter') high -= .40
    const wrist = pose ? pitcherHands(pose, false, 0)[pose.hand === 'left' ? 0 : 1].wrist : undefined
    const origin = wrist ? { x: wrist.x, y: wrist.y, z: moundZ + wrist.z } : { x: 0, y: 1.36, z: moundZ }
    const pitchVerticalSpeed = (high - origin.y + 4.905 * length * length) / length
    const twist = clamp(a.spin, -1, 1)
    const spinStrength = 180 + twist * 80
    pitchSpin.set(
      pitchType === 'splitter' ? spinStrength
        : pitchType === 'fastball' ? -spinStrength * .58 : 0,
      pitchType === 'curve' ? spinStrength : pitchType === 'screwball' ? -spinStrength : 0,
      twist * 32,
    )
    pitchVelocity.set((destination - origin.x) / length, pitchVerticalSpeed, (plateZ - origin.z) / length)
    pitchSpeed = Math.round(pitchVelocity.length() * 3.6)
    pitchAtPlate.copy(origin)
    pitchProbeVelocity.copy(pitchVelocity)
    pitchProbeSpin.copy(pitchSpin)
    const predictionStep = length / 120
    for (let i = 0; i < 144 && pitchAtPlate.z < plateZ && pitchAtPlate.y >= ballRadius; i++) {
      pitchProbeAcceleration.crossVectors(pitchProbeSpin, pitchProbeVelocity).multiplyScalar(pitchMagnus)
      pitchProbeAcceleration.addScaledVector(pitchProbeVelocity, -pitchDrag * pitchProbeVelocity.length())
      pitchProbeAcceleration.y -= 9.81
      const previousX = pitchAtPlate.x, previousY = pitchAtPlate.y, previousZ = pitchAtPlate.z
      pitchAtPlate.addScaledVector(pitchProbeVelocity, predictionStep).addScaledVector(pitchProbeAcceleration, .5 * predictionStep * predictionStep)
      if (pitchAtPlate.z >= plateZ) {
        const crossing = (plateZ - previousZ) / (pitchAtPlate.z - previousZ)
        pitchAtPlate.set(previousX + (pitchAtPlate.x - previousX) * crossing, previousY + (pitchAtPlate.y - previousY) * crossing, plateZ)
        break
      }
      pitchProbeVelocity.addScaledVector(pitchProbeAcceleration, predictionStep)
      pitchProbeSpin.multiplyScalar(Math.exp(-.32 * predictionStep))
    }
    cpuSwing = pitchAtPlate.z === plateZ && inStrikeZone(pitchAtPlate) || Math.random() > (.52 + level * .43)
    cpuDelay = cpuSwingCenter + .075 + (Math.random() - 0.5) * (0.4 - level * 0.26)
    if (slots[batter].human < 0) {
      cpuArc = .72 + Math.random() * .36
      cpuTilt = clamp((1.23 - pitchAtPlate.y) * .22 + (Math.random() - .5) * .28, -.24, .24)
    }
    ballRotation.identity()
    Object.assign(ball, origin)
    message = words('Lanzamiento', 'Pitch')
  }
  function trackedContact(from: Vector3, to: Vector3, before: BatPath | undefined, after: BatPath | undefined, dt: number) {
    if (phase !== 'pitch' || !before || !after || dt <= 0) return false
    const ballTravel = to.distanceTo(from)
    const batTravel = Math.max(before.base.distanceTo(after.base), before.tip.distanceTo(after.tip))
    const bound = ballTravel + batTravel + 1e-5
    const radius = ballRadius + baseballBat.contactRadius + contactAssist
    const clearance = (fraction: number) => {
      const p = interpolate(from, to, fraction)
      const a = interpolate(before.base, after.base, fraction)
      const b = interpolate(before.tip, after.tip, fraction)
      const axis = b.sub(a)
      const along = clamp(p.clone().sub(a).dot(axis) / Math.max(1e-8, axis.lengthSq()))
      return p.distanceTo(a.addScaledVector(axis, along)) - radius
    }
    const fraction = sweepContact(bound, clearance)
    if (fraction === undefined) {
      if (time / length < .72) lastMiss = 'early'
      else if (time / length > 1.02) lastMiss = 'late'
      else if (batTravel < .012) lastMiss = 'not-swinging'
      else lastMiss = 'out-of-reach'
      return false
    }
    lastMiss = undefined
    const at = interpolate(from, to, fraction)
    const start = interpolate(before.base, after.base, fraction)
    const end = interpolate(before.tip, after.tip, fraction)
    const segment = end.clone().sub(start)
    const along = clamp(at.clone().sub(start).dot(segment) / Math.max(1e-8, segment.lengthSq()))
    const onBat = start.clone().addScaledVector(segment, along)
    const oldPoint = interpolate(before.base, before.tip, along)
    const newPoint = interpolate(after.base, after.tip, along)
    const batVelocity = newPoint.sub(oldPoint).multiplyScalar(1 / dt)
    const incoming = to.clone().sub(from).multiplyScalar(1 / dt)
    const rawSpeed = batVelocity.length()
    const speed = rawSpeed <= 17 ? rawSpeed : 17 + 8 * Math.tanh((rawSpeed - 17) / 8)
    if (speed < 1.15) { lastMiss = 'not-swinging'; return false }
    // Field expansion increases world travel per pitch, while the near-plate swing retains its original scale.
    incoming.z /= baseballPitchScale
    const relative = batVelocity.clone().sub(incoming)
    const relativeSpeed = Math.min(30, relative.length())

    const sweetFraction = (baseballBat.sweetSpot - baseballBat.contactStart) / (baseballBat.tip - baseballBat.contactStart)
    const sweetQuality = clamp(1 - Math.abs(along - sweetFraction) / .64)
    const distanceQuality = clamp(1 - onBat.distanceTo(at) / radius)
    contact = clamp(.58 * sweetQuality + .42 * distanceQuality)
    const timing = (time / length - 1) * baseballPitchScale + .03
    const side = currentBat.pose.hand === 'right' ? -1 : 1
    bearing = clamp(side * (batVelocity.x / Math.max(1, rawSpeed)) * .54 + timing * 1.65 + currentBat.axis.x * .27 + batterAim * .24, -.98, .98)
    const lift = clamp(batVelocity.y / speed + currentBat.axis.y * .38 + batterLoft * .12, -.38, .92)
    const techniqueBonus = batterTechnique === 'power' ? 1.06 : 1
    const transferredSpeed = clamp((speed * .74 + relativeSpeed * .26) * techniqueBonus, 0, 25)
    const bunt = batterTechnique === 'bunt'
    flightRange = clamp(2.2 + transferredSpeed * (bunt ? .18 : .36 + .70 * contact), 1.5, 23)
    flightHeight = clamp(bunt ? .6 : .38 + Math.max(0, lift + .16) * 7.5 + speed * .105, .25, 14)
    launchY = at.y
    const verticalSpeed = lift < -.08 ? clamp(lift * 7, -3.2, 0) : Math.sqrt(2 * gravity * Math.max(.02, flightHeight - launchY))
    flightTime = (verticalSpeed + Math.sqrt(verticalSpeed ** 2 + 2 * gravity * Math.max(.03, launchY - ballRadius))) / gravity
    fairGrounder = false
    canCatchFly = true
    pending = flightRange >= 17 ? 4 : flightRange >= 13.7 ? 3 : flightRange >= 9.5 ? 2 : 1
    startRunners(pending)
    const omega = currentBat.pose.omega
    const spin = new Vector3(omega.x, omega.y, omega.z).applyQuaternion(currentBat.rotation).clampLength(0, 35)
    const normal = at.clone().sub(onBat).normalize()
    const normalImpulse = normal.clone().multiplyScalar(Math.abs(relative.dot(normal)) * contact * ballMass * .65)
    const tangentialImpulse = relative.clone().addScaledVector(normal, -relative.dot(normal))
      .multiplyScalar(contact * ballMass * .10).clampLength(0, .38)
    const torque = new Vector3().crossVectors(normal.clone().negate(), tangentialImpulse).multiplyScalar(.12 / (ballMass * ballRadius))
    flightSpin.copy(spin).multiplyScalar(.82).addScaledVector(pitchSpin, .08).add(torque).add(new Vector3(0, batterSpin * 12, 0))
    const horizontalSpeed = Math.min(15, flightRange / Math.max(.18, flightTime))
    flightVelocity.set(Math.sin(bearing) * horizontalSpeed, verticalSpeed, -Math.cos(bearing) * horizontalSpeed)
    flightVelocity.addScaledVector(normalImpulse, .05 / ballMass).addScaledVector(tangentialImpulse, .10 / ballMass)
    flightVelocity.x *= baseballCarryScale
    flightVelocity.z *= baseballCarryScale
    Object.assign(ball, at)
    const outgoing = flightVelocity.clone()
    contactInfo = { at: plain(at), speed, quality: contact, launchAngle: Math.atan2(outgoing.y, Math.hypot(outgoing.x, outgoing.z)),
      bearing, spin: plain(flightSpin), assisted: onBat.distanceTo(at) > ballRadius + baseballBat.contactRadius,
      relativeSpeed, normalImpulse: plain(normalImpulse), tangentialImpulse: plain(tangentialImpulse), outgoing: plain(outgoing) }
    const player = slots[batter].human
    if (player >= 0) contactPulses.push({ player, pulse: contact > .88 && speed > 8 ? 28 : speed > 6 ? 24 : speed > 3 ? 19 : speed > 1.5 ? 14 : 10 })
    phase = 'flight'; time = 0; trackHit = true; events.emit('hit')
    message = words('¡Contacto!', 'Ball in play!')
    return true
  }
  function catchInFlight() {
    const from = plain(flightBallBefore), to = plain(vector(ball))
    const catcher = defenders.find(defender => {
      const { reach } = defender
      if (reach?.kind === 'dive') {
        const extension = smooth((reach.age - .08) / .16) * (1 - smooth((reach.age - .40) / .44))
        const gloveX = defender.x + reach.dx * extension * .73
        const gloveZ = defender.z + reach.dz * extension * .73
        const gloveY = 1.05 - extension * .53
        return sweepContact(Math.hypot(to.x - from.x, to.y - from.y, to.z - from.z), t =>
          Math.hypot(from.x + (to.x - from.x) * t - gloveX, from.y + (to.y - from.y) * t - gloveY,
            from.z + (to.z - from.z) * t - gloveZ) - .31) !== undefined
      }
      const jumpHeight = reach?.kind === 'leap' ? .41 * Math.sin(Math.PI * clamp(reach.age / .52)) : 0
      if (to.y > 2.45 + jumpHeight) return false
      return baseballCatchOnSegment(from, to, { x: defender.x, y: jumpHeight, z: defender.z })
    })
    if (!catcher) return false
    emitSound('glove', flightVelocity.length() / 17)
    catcher.action = 'field-catch'
    const tagUp = flightRange >= 9.5 && outs < 2
    outs++
    result = 'out'
    message = words('Atrapada · eliminado', 'Caught · out')
    events.emit('miss')
    if (tagUp) {
      runningRunners = bases.flatMap((occupied, index) => occupied
        ? [{ id: `r${index + 1}`, start: index + 1, target: Math.min(index + 2, 4) }]
        : [])
      if (runningRunners.length) {
        runElapsed = 0
        time = 0
        phase = 'tag'
        return true
      }
    }
    runningRunners = []
    newBatter()
    dead()
    return true
  }
  function resolveTagUp() {
    let scored = false
    bases.fill(false)
    for (const runner of runningRunners) {
      const base = baseballTagUpDestination(runner.start, runElapsed)
      const safe = base >= runner.target
      if (safe && base >= 4) {
        runs[batter]++
        scored = true
      } else {
        if (base > 0) bases[base - 1] = true
      }
    }
    if (scored) {
      result = 'sacrifice'
      message = words('Atrapada · carrera de sacrificio', 'Caught · sacrifice run')
      events.emit('score')
    }
    runningRunners = []
    newBatter()
    dead()
  }
  function prepareBaseThrow(defender: typeof defenders[number], from: Vec3) {
    throwingFielder = defender
    gatherFrom.set(from.x, from.y, from.z)
    if (throwTo.distanceTo(throwFrom) < .64) receivingFielder = defender
    else receivingFielder = defenders.filter(fielder => fielder !== defender).reduce((nearest, fielder) =>
      Math.hypot(fielder.x - throwTo.x, fielder.z - throwTo.z) < Math.hypot(nearest.x - throwTo.x, nearest.z - throwTo.z) ? fielder : nearest)
    throwDuration = Math.max(.12, throwFrom.distanceTo(throwTo) / fieldThrowSpeed)
    time = 0
    phase = 'throw'
  }
  function beginThrow(defender: typeof defenders[number]) {
    emitSound('glove', .38 + flightVelocity.length() / 30)
    defender.action = 'field-throw'
    const forced = runningRunners.flatMap(runner => {
      const startBase = runner.start
      const isForced = runner.id === 'batter-runner'
        || playBasesStart.slice(0, Math.max(0, startBase - 1)).every(Boolean)
      if (!isForced || startBase >= 4) return []
      const targetBase = startBase + 1
      const [x, z] = runnerRoute[targetBase]
      const eta = Math.hypot(x - defender.x, z - defender.z) / fieldThrowSpeed
      const arrival = runnerArrival(startBase, targetBase)
      return runElapsed + fieldingGather + eta < arrival ? [{ runner, targetBase }] : []
    }).sort((a, b) => b.targetBase - a.targetBase)
    const target = forced[0]
    if (target) {
      throwIsTag = false
      throwRunner = target.runner.id
      throwTargetBase = target.targetBase
      throwFrom.set(defender.x, 1.15, defender.z)
      const [x, z] = runnerRoute[throwTargetBase]
      throwTo.set(x, 1.15, z)
    } else {
      const advancing = runningRunners
        .filter(runner => baseballReachedBase(runner.start, runner.target, runElapsed) < runner.target)
        .sort((a, b) => b.start - a.start)[0]
      if (advancing && advancing.id !== 'batter-runner') {
        throwIsTag = true
        throwRunner = advancing.id
        throwTargetBase = advancing.start + 1
        throwFrom.set(defender.x, 1.15, defender.z)
        const currentRunner = baseballRunnerPosition(advancing.start, advancing.target, runElapsed)
        const eta = fieldingGather + Math.hypot(currentRunner.x - defender.x, currentRunner.z - defender.z) / fieldThrowSpeed
        const predictedRunner = baseballRunnerPosition(advancing.start, advancing.target, runElapsed + eta)
        throwTo.set(predictedRunner.x, 1.15, predictedRunner.z)
      } else {
        throwIsTag = false
        throwRunner = 'batter-runner'
        throwTargetBase = 1
        throwFrom.set(defender.x, 1.15, defender.z)
        const [x, z] = runnerRoute[1]
        throwTo.set(x, 1.15, z)
      }
    }
    prepareBaseThrow(defender, ball)
  }
  function resolveThrowPlay() {
    const receiver = receivingFielder
    const controlled = !!receiver && Math.hypot(receiver.x - throwTo.x, receiver.z - throwTo.z) <= .63
    if (controlled) {
      receiver.action = 'field-catch'
      emitSound('glove', .63)
    }
    const runner = runningRunners.find(candidate => candidate.id === throwRunner)
    const reached = runner ? baseballReachedBase(runner.start, runner.target, runElapsed) : 0
    const runnerPosition = runner ? baseballRunnerPosition(runner.start, runner.target, runElapsed) : undefined
    const out = controlled && !!runner && (throwIsTag
      ? !!runnerPosition && baseballRunnerTagged(runnerPosition, throwTo)
      : reached < throwTargetBase && (throwRunner === 'batter-runner' || runner.start + 1 === throwTargetBase))
    const forceOut = out && !!runner && !throwIsTag && runner.start + 1 === throwTargetBase
    if (out) {
      outs++
      outRunnerIds.add(throwRunner)
      events.emit('miss')
    }
    if (out && outs < 3 && receiver && !doublePlayPending && throwRunner !== 'batter-runner' && throwTargetBase > 1) {
      const batterRunner = runningRunners.find(candidate => candidate.id === 'batter-runner')
      const batterReached = batterRunner
        ? baseballReachedBase(batterRunner.start, batterRunner.target, runElapsed) : 4
      const firstArrival = batterRunner ? runnerArrival(batterRunner.start, 1) : 0
      const [firstX, firstZ] = runnerRoute[1]
      const relayFrom = runnerRoute[throwTargetBase]
      const relayTime = Math.hypot(relayFrom[0] - firstX, relayFrom[1] - firstZ) / fieldThrowSpeed + fieldingGather
      if (batterRunner && batterReached < 1 && runElapsed + relayTime < firstArrival) {
        receiver.action = 'field-throw'
        throwRunner = 'batter-runner'
        throwTargetBase = 1
        throwIsTag = false
        doublePlayPending = true
        throwFrom.set(receiver.x, 1.15, receiver.z)
        throwTo.set(firstX, 1.15, firstZ)
        prepareBaseThrow(receiver, ball)
        return
      }
    }
    if (doublePlayPending && out) doublePlayCompleted = true
    if (!out && runner && !throwIsTag) safeBase = throwTargetBase
    const previousRuns = runs[batter]
    const nextBases = [false, false, false]
    let batterReached = 0
    for (const candidate of runningRunners) {
      if (outRunnerIds.has(candidate.id)) continue
      let base = baseballReachedBase(candidate.start, candidate.target, runElapsed)
      if (candidate.id === 'batter-runner') base = Math.max(1, base)
      if (candidate.id === 'batter-runner') batterReached = base
      if (base >= 4) runs[batter]++
      else if (base > 0) nextBases[base - 1] = true
    }
    if (forceOut && outs >= 3) runs[batter] = previousRuns
    bases.splice(0, bases.length, ...nextBases)
    const grandSlam = playBasesStart.every(Boolean)
    if (runs[batter] > previousRuns) events.emit('score')
    if (doublePlayCompleted) {
      message = words('Doble eliminación', 'Double play')
      result = 'doublePlay'
    } else if (outRunnerIds.has('batter-runner')) {
      message = words('Eliminado en primera', 'Out at first')
      result = 'out'
    } else if (outRunnerIds.size) {
      message = words('Eliminación forzada', 'Force out')
      result = 'out'
    } else if (batterReached >= 4) {
      message = words('¡Jonrón dentro del campo!', 'Inside-the-park home run!')
      result = grandSlam ? 'grandSlam' : 'homeRun'
      batterCelebration = 1.15
    } else {
      const hit = Math.max(1, Math.min(3, batterReached))
      result = hit === 3 ? 'triple' : hit === 2 ? 'double' : 'single'
      message = [words('', ''), words('Sencillo', 'Single'), words('Doble', 'Double'), words('Triple', 'Triple')][hit]
    }
    runningRunners = []
    newBatter()
    dead()
  }
  function moveDefense(dt: number) {
    let target: typeof defenders[number] | undefined
    let landing = new Vector3()
    if (phase === 'throw') {
      target = receivingFielder
      landing.copy(throwTo)
    } else if (phase === 'field') {
      const lead = Math.min(.25, time + .08)
      const predictedX = ball.x + flightVelocity.x * lead
      landing.set(predictedX, 0, ball.z + flightVelocity.z * lead)
      target = defenders.reduce((nearest, defender) =>
        Math.hypot(defender.x - landing.x, defender.z - landing.z) <
        Math.hypot(nearest.x - landing.x, nearest.z - landing.z) ? defender : nearest)
    } else if (phase === 'flight') {
      const remaining = (flightVelocity.y + Math.sqrt(flightVelocity.y ** 2 + 2 * gravity * Math.max(0, ball.y - ballRadius))) / gravity
      landing.set(
        clamp(ball.x + flightVelocity.x * remaining + .5 * flightAcceleration.x * remaining ** 2, -baseballFenceHalfWidth, baseballFenceHalfWidth),
        0,
        clamp(ball.z + flightVelocity.z * remaining + .5 * flightAcceleration.z * remaining ** 2, baseballFenceZ(0) - 4, plateZ + 2),
      )
      target = defenders.reduce((nearest, defender) =>
        Math.hypot(defender.x - landing.x, defender.z - landing.z) <
        Math.hypot(nearest.x - landing.x, nearest.z - landing.z) ? defender : nearest)
      landing.z = Math.max(landing.z, baseballFenceZ(landing.x) + .32)
      const dx = ball.x + flightVelocity.x * .21 - target.x, dz = ball.z + flightVelocity.z * .21 - target.z
      const distance = Math.hypot(dx, dz)
      const height = ball.y + flightVelocity.y * .21 - gravity * .21 ** 2 / 2
      if (!target.reach && canCatchFly && flightVelocity.y < -.35 && distance > .01) {
        const kind = distance < .9 && height > 2.2 && height < 2.9 ? 'leap'
          : distance > 1.0 && distance < 1.48 && height > .25 && height < .80 ? 'dive'
          : undefined
        if (kind) target.reach = { kind, age: 0, dx: dx / distance, dz: dz / distance }
      }
    }
    for (const defender of defenders) {
      if (phase === 'throw' && defender === throwingFielder && defender !== target && time < fieldingGather + .15) continue
      const { reach } = defender
      if (reach) {
        const previousAge = reach.age
        reach.age += dt
        if (reach.kind === 'dive') {
          if (previousAge < .30 && reach.age >= .30) emitSound('slide', .57)
          if (reach.age >= .84) defender.reach = undefined
        } else if (reach.age >= .52) defender.reach = undefined
      }
      const committed = reach?.kind === 'dive' && reach.age < .55
      const targetX = committed ? defender.x + reach.dx : defender === target ? landing.x : defender.homeX
      const targetZ = committed ? defender.z + reach.dz : defender === target ? landing.z : defender.homeZ
      const dx = targetX - defender.x, dz = targetZ - defender.z
      const distance = Math.hypot(dx, dz)
      if (!defender.action || defender.action === 'field-run')
        defender.action = distance > .12 ? 'field-run' : undefined
      const speed = committed ? fielderSpeed * Math.exp(-Math.max(0, reach.age - .17) * 9) : fielderSpeed
      const travel = Math.min(distance, speed * dt)
      if (distance > 1e-5) {
        defender.x += dx / distance * travel
        defender.z += dz / distance * travel
        if (defender === target) stepTravel += travel
      }
    }
    if (stepTravel >= .95) {
      emitSound('step', .62)
      stepTravel -= .95
    }
  }
  function stepPhysics(dt: number, sampleTime: number) {
    if (finished) return
    const beforePath = contactPath
    nowMs = sampleTime
    time += dt
    if (phase === 'flight' || phase === 'field' || phase === 'throw' || phase === 'tag' || phase === 'home-run') {
      const stride = Math.floor(runElapsed * 4.5)
      runElapsed += dt
      if (runningRunners.length && Math.floor(runElapsed * 4.5) > stride) emitSound('step', .38)
    }
    updateBat()
    batSpeed = dt > 0 && beforePath && contactPath
      ? Math.max(beforePath.base.distanceTo(contactPath.base), beforePath.tip.distanceTo(contactPath.tip)) / dt : 0
    if (batSpeed >= 3.8 && swingArmed && (phase === 'pitch' || phase === 'ready') && currentBat.pose.omega &&
      Math.hypot(currentBat.pose.omega.x, currentBat.pose.omega.y, currentBat.pose.omega.z) >= 1.8) {
      emitSound('swing', batSpeed / 14)
      swingArmed = false
    } else if (batSpeed < 1.5) swingArmed = true
    batterPose = Math.max(0, batterPose - dt)
    batterCelebration = Math.max(0, batterCelebration - dt)
    pitchPose = Math.max(0, pitchPose - dt)
    if (phase === 'dead') {
      if (time > 1.12) {
        phase = 'ready'
        returning = true
        time = 0
        trackHit = false
        pitchType = undefined
        contactInfo = undefined
        for (const defender of defenders) {
          defender.x = defender.homeX
          defender.z = defender.homeZ
          defender.reach = undefined
          defender.action = undefined
        }
        Object.assign(ball, { x: 0, y: 1.36, z: moundZ })
      }
    } else if (phase === 'ready') {
      if (slots[opposite(batter)].human < 0 && time >= 1.0) {
        const kinds = ['fastball', 'fastball', 'curve', 'screwball', 'splitter']
        const chase = strikes === 2 && balls < 3 && Math.random() < .32 + .3 * level
        pitch({ kind: kinds[Math.floor(Math.random() * kinds.length)],
          aim: chase ? (Math.random() < .5 ? -.89 : .89) : (Math.random() - .5) * (1.55 - level * .52),
          loft: (Math.random() - .5) * .70, spin: (Math.random() - .5) * .92, power: .36 + Math.random() * .5 })
      } else {
        const { pose, prepared } = livePitcher()
        if (pose) {
          const hand = pitcherHands(pose, prepared, 0)[pose.hand === 'left' ? 0 : 1].wrist
          Object.assign(ball, { x: hand.x, y: hand.y, z: moundZ + hand.z })
        }
      }
    } else if (phase === 'pitch') {
      pitchBallBefore.set(ball.x, ball.y, ball.z)
      const t = time / length
      pitchAcceleration.crossVectors(pitchSpin, pitchVelocity).multiplyScalar(pitchMagnus)
      pitchAcceleration.addScaledVector(pitchVelocity, -pitchDrag * pitchVelocity.length())
      pitchAcceleration.y -= 9.81
      ball.x += pitchVelocity.x * dt + .5 * pitchAcceleration.x * dt * dt
      ball.y += pitchVelocity.y * dt + .5 * pitchAcceleration.y * dt * dt
      ball.z += pitchVelocity.z * dt + .5 * pitchAcceleration.z * dt * dt
      pitchVelocity.addScaledVector(pitchAcceleration, dt)
      rotateBall(pitchSpin, dt)
      pitchSpin.multiplyScalar(Math.exp(-.32 * dt))
      pitchBall.set(ball.x, ball.y, ball.z)
      if (pitchBallBefore.z < plateZ && pitchBall.z >= plateZ) {
        const crossing = (plateZ - pitchBallBefore.z) / (pitchBall.z - pitchBallBefore.z)
        calledStrike = inStrikeZone(interpolate(pitchBallBefore, pitchBall, crossing))
      }
      if (trackedContact(pitchBallBefore, pitchBall, beforePath, contactPath, dt)) {
        return
      }
      if (t > 1.05 && ball.z >= plateZ || ball.y <= ballRadius || t > 1.25) {
        emitSound(ball.y <= ballRadius ? 'dirt' : 'glove', pitchVelocity.length() / (18 * baseballPitchScale))
        if (calledStrike) strike()
        else {
          balls++; result = 'ball'; events.emit('miss'); message = words('Bola', 'Ball')
          if (balls === 4) { runs[batter] += forcedWalk(bases); result = 'walk'; message = words('Base por bolas', 'Walk'); newBatter() }
          dead()
        }
      }
    } else if (phase === 'flight' || phase === 'home-run') {
      flightBallBefore.set(ball.x, ball.y, ball.z)
      flightMagnus.crossVectors(flightSpin, flightVelocity).multiplyScalar(flightMagnusCoefficient)
      flightAcceleration.copy(flightMagnus).addScaledVector(flightVelocity, -flightDrag * flightVelocity.length())
      flightAcceleration.y -= 9.81
      ball.x += flightVelocity.x * dt + .5 * flightAcceleration.x * dt * dt
      ball.y += flightVelocity.y * dt + .5 * flightAcceleration.y * dt * dt
      ball.z += flightVelocity.z * dt + .5 * flightAcceleration.z * dt * dt
      flightVelocity.addScaledVector(flightAcceleration, dt)
      rotateBall(flightSpin, dt)
      flightSpin.multiplyScalar(Math.exp(-.32 * dt))
      if (phase === 'home-run') {
        if (ball.y <= ballRadius) {
          ball.y = ballRadius
          flightVelocity.y = Math.abs(flightVelocity.y) > 1 ? -flightVelocity.y * .28 : 0
          flightVelocity.x *= Math.exp(-3.3 * dt)
          flightVelocity.z *= Math.exp(-3.3 * dt)
        }
        updateHomeRun()
        return
      }
      if (meetFence(flightBallBefore, canCatchFly) || canCatchFly && catchInFlight()) return
      if (ball.y <= ballRadius && flightVelocity.y < 0 || time > flightTime * 1.6) {
        ball.y = Math.max(ball.y, ballRadius)
        fairGrounder ||= ball.z <= baseballFirstThirdZ && isFairBaseballPosition(ball.x, ball.z)
        if (ball.z <= baseballFirstThirdZ && !fairGrounder) { strike(true); return }
        bounceOffGround()
        phase = 'field'
        time = 0
      }
    } else if (phase === 'field') {
      flightBallBefore.set(ball.x, ball.y, ball.z)
      if (flightVelocity.y || ball.y > ballRadius) {
        ball.y += flightVelocity.y * dt - .5 * gravity * dt * dt
        flightVelocity.y -= gravity * dt
        if (ball.y <= ballRadius && flightVelocity.y < 0) bounceOffGround()
      }
      const friction = Math.exp(-(ball.y > ballRadius ? .08 : dirtAt() ? 1.7 : 2.5) * dt)
      ball.x += flightVelocity.x * dt
      ball.z += flightVelocity.z * dt
      flightVelocity.x *= friction
      flightVelocity.z *= friction
      if (meetFence(flightBallBefore, false)) return
      const fairNow = isFairBaseballPosition(ball.x, ball.z)
      if (!fairGrounder && ball.z <= baseballFirstThirdZ) {
        if (!fairNow) { strike(true); return }
        fairGrounder = true
      }
      moveDefense(dt)
      const fielder = defenders.reduce((nearest, defender) =>
        Math.hypot(defender.x - ball.x, defender.z - ball.z) <
        Math.hypot(nearest.x - ball.x, nearest.z - ball.z) ? defender : nearest)
      if (Math.hypot(fielder.x - ball.x, fielder.z - ball.z) < .58 && ball.y < 1.7) {
        if (!fairGrounder && !fairNow) { strike(true); return }
        beginThrow(fielder)
      }
      return
    } else if (phase === 'throw') {
      moveDefense(dt)
      const progress = clamp((time - fieldingGather) / throwDuration)
      if (time < fieldingGather) {
        Object.assign(ball, interpolate(gatherFrom, throwFrom, smooth(time / fieldingGather)))
      } else {
        Object.assign(ball, interpolate(throwFrom, throwTo, progress))
        ball.y += Math.sin(Math.PI * progress) * .36
      }
      if (progress >= 1) {
        resolveThrowPlay()
      }
      return
    } else if (phase === 'tag') {
      if (runningRunners.every(runner =>
        baseballReachedBase(runner.start, runner.target, runElapsed) >= runner.target) || time >= 2.1) {
        resolveTagUp()
        return
      }
    }
    moveDefense(dt)
  }
  function step(dt: number, sampleTime = nowMs + dt * 1000) {
    if (dt <= 0 || !Number.isFinite(dt)) return
    const steps = Math.max(1, Math.ceil(dt * 120))
    const slice = dt / steps
    for (let i = 0; i < steps && !finished; i++) stepPhysics(slice, sampleTime - (steps - 1 - i) * slice * 1000)
  }
  function frame(diagnostics = false): GameFrame {
    const pitcher = opposite(batter), batting = phase === 'pitch'
    const batterRun = phase === 'flight' || phase === 'field' || phase === 'throw' || phase === 'home-run'
      ? runningRunners.find(runner => runner.id === 'batter-runner') : undefined
    const batterPosition = batterRun ? baseballRunnerPosition(batterRun.start, batterRun.target, runElapsed) : undefined
    const outcome = (side: Side) => side === (runs[0] > runs[1] ? 0 : 1) ? 'baseball-celebrate' : 'baseball-defeat'
    const batterEntity = avatar('batter', slots[batter], batterPosition?.x ?? batterX(), batterPosition?.z ?? plateZ,
      finished ? outcome(batter)
        : batterRun ? 'field-run' : batterCelebration > 0 ? 'baseball-celebrate' : batterPose > 0 ? 'swing' : 'stance')
    // Keep the measured swing on screen through contact, then blend into the run.
    if (batterRun && phase === 'flight' && time < .24) {
      batterEntity.x += batterX() * (1 - smooth(time / .24))
    }
    if ((!batterRun || phase === 'flight' && time < .14) && !finished && batterCelebration <= 0) {
      batterEntity.hands = currentBat.hands
      batterEntity.baseballBat = { position: plain(currentBat.base), rotation: {
        x: currentBat.rotation.x, y: currentBat.rotation.y, z: currentBat.rotation.z, w: currentBat.rotation.w,
      } }
    }
    const { pose: pitchingPose, prepared } = livePitcher()
    const pitcherEntity = avatar('pitcher', slots[pitcher], 0, moundZ,
      finished ? outcome(pitcher) : pitchPose > 0 ? 'pitch' : prepared ? 'pitch-windup' : '')
    if (pitchingPose && (phase === 'ready' || pitchPose > 0))
      pitcherEntity.hands = pitcherHands(pitchingPose, prepared, phase === 'ready' ? 0 : 1 - pitchPose / .48)
    if (slots[pitcher].human < 0 && pitchPose > 0) {
      const follow = smooth(1 - pitchPose / .48)
      const hands = pitcherHands(undefined, false, follow)
      const wrist = new Vector3(0, 1.36, 0).lerp(hands[1].wrist, follow)
      hands[1].wrist = hands[1].center = plain(wrist)
      pitcherEntity.hands = hands
    }
    if (slots[pitcher].human < 0 && phase === 'ready') {
      const windup = smooth((time - .32) / .47)
      const release = smooth((time - .79) / .21)
      const hands = pitcherHands(undefined, false, 0)
      const raised = pitcherHands(undefined, true, 0)[1]
      const wrist = vector(hands[1].wrist).lerp(raised.wrist, windup * (1 - release))
      wrist.lerp(new Vector3(0, 1.36, 0), release)
      hands[1].wrist = hands[1].center = plain(wrist)
      pitcherEntity.hands = hands
      if (windup > 0) pitcherEntity.action = 'pitch-windup'
    }
    const fielders = defenders.map((defender, index) => {
      const { reach } = defender
      const uniform = { ...fieldRoster[index + pitcher * defenders.length], color: slots[pitcher].color }
      const entity = avatar(defender.id, uniform, defender.x, defender.z,
        defender.action ?? '')
      if (defender.id !== 'catcher') entity.yaw = Math.atan2(-defender.x, plateZ - defender.z)
      else if (phase === 'ready' || phase === 'pitch') entity.crouch = .32
      if (phase === 'throw' && defender === throwingFielder)
        entity.yaw = Math.atan2(throwTo.x - defender.x, throwTo.z - defender.z)
      if (reach?.kind === 'leap') {
        entity.y = .41 * Math.sin(Math.PI * clamp(reach.age / .52))
        entity.airborne = true
        entity.action = 'field-catch'
      } else if (reach?.kind === 'dive') {
        const brace = smooth(reach.age / .11)
        const extension = smooth((reach.age - .08) / .16) * (1 - smooth((reach.age - .40) / .44))
        entity.action = 'field-dive'
        entity.crouch = (.14 * brace + .33 * extension) * (1 - smooth((reach.age - .48) / .36))
        entity.volleyballDive = { yaw: Math.atan2(reach.dx, reach.dz), extension,
          lean: 1.26 * extension, lift: .10 * Math.sin(Math.PI * clamp((reach.age - .09) / .21)),
          sliding: reach.age >= .30 && reach.age < .55 }
      }
      return entity
    })
    const held = slots[pitcher].human < 0 && phase === 'ready' && pitcherEntity.hands?.[1].wrist
    const entities: Entity[] = [
      { id: 'ball', kind: 'ball', ...(held ? { x: held.x, y: held.y, z: moundZ + held.z } : ball),
        rotation: { x: ballRotation.x, y: ballRotation.y, z: ballRotation.z, w: ballRotation.w } },
      batterEntity,
      pitcherEntity,
      ...fielders,
    ]
    const runningIds = new Set(runningRunners.map(runner => runner.id))
    runningRunners.forEach(runner => {
      if (runner.id === 'batter-runner' || outRunnerIds.has(runner.id)) return
      const position = baseballRunnerPosition(runner.start, runner.target, runElapsed)
      entities.push(avatar(runner.id, slots[batter], position.x, position.z, 'field-run'))
    })
    const coordinates = runnerRoute.slice(1, 4)
    bases.forEach((on, i) => {
      if (on && !runningIds.has('r' + (i + 1)))
        entities.push(avatar('r' + (i + 1), slots[batter], coordinates[i][0], coordinates[i][1]))
    })
    const baseball: BaseballFrame = {
      phase, pitchType, contact: contactInfo, result, safeBase, elapsed: time,
      pitchSpeed: pitchType ? pitchSpeed : undefined,
      resetFade: finished ? 0 : phase === 'dead' ? smooth((time - .86) / .20)
        : returning && phase === 'ready' ? 1 - smooth(time / .24) : 0,
      scoreboard: { inning, half: batter === 0 ? 'top' : 'bottom', outs, strikes, balls,
        bases: [bases[0], bases[1], bases[2]] },
    }
    if (diagnostics) {
      const start = currentPath?.base ?? new Vector3()
      const end = currentPath?.tip ?? new Vector3()
      const velocity = phase === 'pitch'
        ? pitchVelocity.clone()
        : flightVelocity.clone()
      const activeSpin = phase === 'pitch' ? pitchSpin : flightSpin
      const magnusCoefficient = phase === 'pitch' ? pitchMagnus : flightMagnusCoefficient
      const dragCoefficient = phase === 'pitch' ? pitchDrag : flightDrag
      const magnus = new Vector3().crossVectors(activeSpin, velocity).multiplyScalar(magnusCoefficient)
      const trajectory: Vec3[] = []
      if (phase === 'pitch' || phase === 'flight') {
        const probePosition = new Vector3(ball.x, ball.y, ball.z)
        const probeVelocity = velocity.clone()
        const probeSpin = activeSpin.clone()
        for (let i = 0; i < 24; i++) {
          const force = new Vector3().crossVectors(probeSpin, probeVelocity).multiplyScalar(magnusCoefficient)
            .addScaledVector(probeVelocity, -dragCoefficient * probeVelocity.length())
          force.y -= 9.81
          probePosition.addScaledVector(probeVelocity, .045).addScaledVector(force, .045 * .045 * .5)
          probeVelocity.addScaledVector(force, .045)
          trajectory.push(plain(probePosition))
          if (probePosition.y <= ballRadius) break
        }
      }
      baseball.diagnostics = {
        pitch: phase === 'ready' ? { stage: prepared ? 'windup' : 'ready', aim: pitchSettings[slots[pitcher].human]?.aim ?? 0,
          loft: pitchSettings[slots[pitcher].human]?.loft ?? 0, power: 0, spin: pitchSettings[slots[pitcher].human]?.spin ?? 0 }
          : releasedPitch && { stage: 'released', aim: releasedPitch.aim, loft: releasedPitch.loft ?? 0,
            power: releasedPitch.power, spin: releasedPitch.spin, plate: plain(pitchAtPlate) },
        sensor: livePose ? { orientation: livePose.q, acceleration: livePose.acceleration, angularVelocity: livePose.omega } : undefined,
        bat: { start: plain(start), end: plain(end), speed: batSpeed,
          sweetSpot: plain(currentPath?.sweet ?? new Vector3()) },
        ball: { position: { ...ball }, velocity: plain(velocity), magnus: plain(magnus),
          predictedContact: phase === 'pitch' ? plain(pitchAtPlate) : undefined,
          trajectory },
        lastMiss,
      }
    }
    return {
      entities, view: phase === 'home-run' ? 'home-run' : trackHit ? 'field'
        : slots[pitcher].human >= 0 && slots[batter].human < 0 ? 'pitcher' : 'bat',
      scores: slots.map((s, i) => ({ label: s.name, character:s.character, value: '' + runs[i] })),
      status: words('Entrada ' + inning + (batter === 0 ? ' ↑' : ' ↓') + ' · ' + outs + ' out · ' + balls + '–' + strikes,
        'Inning ' + inning + (batter === 0 ? ' ↑' : ' ↓') + ' · ' + outs + ' out · ' + balls + '–' + strikes),
      hint: finished || phase === 'dead' || phase === 'flight' || phase === 'home-run' || phase === 'field' || phase === 'throw' || phase === 'tag' ? message : batting
        ? words(slots[batter].name + ' · Mueve el bate continuamente y cruza el plato al llegar la pelota', slots[batter].name + ' · Track the bat continuously and swing through the plate')
        : words(slots[pitcher].name + ' · Elige un lanzamiento, prepara hacia atrás y acelera hacia delante para soltarlo', slots[pitcher].name + ' · Select a pitch, draw back, then drive forward to release'),
      activePlayer: slots[batting ? batter : pitcher].human, finished, winner, event: events.current, baseball,
    }
  }
  return { frame, step, drainBaseballContacts() { return contactPulses.splice(0) }, drainBaseballSounds() { return sounds.splice(0) }, track(index, pose, receivedMs) {
    const timeline = timelines[index]
    if (!timeline) return
    if (!pose) {
      timeline.clear()
      windupAt[index] = -Infinity
      if (slots[batter].human === index) {
        contactPath = undefined
        lastMiss = 'stale-pose'
      }
      return
    }
    const accepted = timeline.push(pose, receivedMs)
    if (accepted === 'ignored') return
    battingHands[index] = pose.hand
    if (accepted === 'reset') {
      windupAt[index] = -Infinity
      if (slots[batter].human === index) contactPath = undefined
    }
    if (phase === 'ready' && slots[opposite(batter)].human === index) {
      if (pose.acceleration.z < -2.2 || pose.acceleration.y > 4.8 && pose.acceleration.z < 1)
        windupAt[index] = receivedMs
      if (receivedMs - windupAt[index] <= pitchWindupMs && pose.acceleration.z > 3.0) {
        const setting = pitchSettings[index]
        pitch({ kind: setting.kind, ...pitchGesture(pose, setting) }, pose)
        windupAt[index] = -Infinity
      }
    }
  }, act(index, a) {
    if (index < 0 || finished) return
    if (phase === 'ready' && slots[opposite(batter)].human === index) {
      if (['fastball', 'curve', 'screwball', 'splitter'].includes(a.kind)) {
        pitchSettings[index] = { kind: a.kind, aim: clamp(a.aim, -1, 1), loft: clamp(a.loft ?? 0, -1, 1), spin: clamp(a.spin, -1, 1) }
      } else if (a.kind === 'pitch') {
        pitch({ ...a, kind: pitchSettings[index].kind })
      }
    }
    else if (phase === 'pitch' && slots[batter].human === index) {
      batterTechnique = a.kind === 'bunt' ? 'bunt' : a.kind === 'power' ? 'power' : 'swing'
      batterAim = clamp(a.aim, -1, 1)
      batterLoft = clamp(a.loft ?? 0, -1, 1)
      batterSpin = clamp(a.spin, -1, 1)
    }
  } }
}
