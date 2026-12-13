import { Quaternion, Vector3 } from 'three'
import type { Action, BaseballFrame, Entity, GameConfig, GameEngine, GameFrame } from '../core/types'
import { PoseTimeline } from '../motion/timeline'
import { solveArmReach } from '../motion/arm'
import type { ArmPose, MotionPose, Vec3 } from '../motion/types'
import { avatar, clamp, Events, opposite, skill, teams, words, type Side } from './sportTools'
import { sweepContact } from './contactSweep'

const batLength = .94
const ballRadius = .055
const batRadius = .035
const contactAssist = .18
const baseballMagnus = .00045
const baseballDrag = .00052
const armLinks = [.365, .335] as const
const yAxis = new Vector3(0, 1, 0)
const runnerRoute = [[0, 6], [4, 2], [0, -2], [-4, 2], [0, 6]] as const
const defensiveSpots = [
  { id: 'catcher', x: 0, z: 7.7 },
  { id: 'first-base', x: 3.2, z: 2 },
  { id: 'second-base', x: .6, z: -2 },
  { id: 'third-base', x: -3.2, z: 2 },
  { id: 'shortstop', x: -1.7, z: -.7 },
  { id: 'left-field', x: -6.5, z: -8.8 },
  { id: 'center-field', x: 0, z: -12.3 },
  { id: 'right-field', x: 6.5, z: -8.8 },
]
type BatFrame = { base: Vector3; sweet: Vector3; tip: Vector3; axis: Vector3; rotation: Quaternion; hands: [ArmPose, ArmPose]; pose: MotionPose }
type BatPath = { base: Vector3; sweet: Vector3; tip: Vector3 }
const vector = (p: Vec3) => new Vector3(p.x, p.y, p.z)
const plain = (p: Vector3): Vec3 => ({ x: p.x, y: p.y, z: p.z })
const interpolate = (a: Vector3, b: Vector3, t: number) => a.clone().lerp(b, t)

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
  let distance = Math.max(0, elapsed) * 5.5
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

export function baseballReachedBase(start: number, target: number, elapsed: number, speed = 5.5) {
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
  const supportWrist = dominantWrist.clone().addScaledVector(axis, .12)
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
    base: dominantWrist, sweet: dominantWrist.clone().addScaledVector(axis, batLength * .76),
    tip: dominantWrist.clone().addScaledVector(axis, batLength), axis, rotation, hands, pose,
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
  const bases = [false, false, false], level = skill(config.difficulty)
  let playBasesStart = [false, false, false]
  const innings = config.mode === 'training' ? 1 : config.baseballInnings ?? 3
  const timelines = config.players.map(() => new PoseTimeline())
  const contactPulses: { player: number; pulse: number }[] = []
  const defenders = defensiveSpots.map(spot => ({ ...spot, homeX: spot.x, homeZ: spot.z, action: undefined as string | undefined }))
  let runningRunners: { id: string; start: number; target: number }[] = []
  let batter: Side = 0, inning = 1, outs = 0, strikes = 0, balls = 0
  let phase: 'ready' | 'pitch' | 'flight' | 'field' | 'throw' | 'tag' | 'dead' = 'ready'
  let time = 0, length = 1, destination = 0, high = 0, pitchVerticalSpeed = 0, cpuSwing = false, cpuDelay = 0
  let contact = 0, bearing = 0, flightRange = 0, flightHeight = 0, pending = 0, foul = false
  let flightTime = 0, launchY = 0, runElapsed = 0, throwDuration = 0, throwTargetBase = 1
  let throwRunner = 'batter-runner', tagUpPending = false, throwIsTag = false
  let doublePlayPending = false, doublePlayCompleted = false, forceOutThisPlay = false
  const outRunnerIds = new Set<string>()
  let batterPose = 0, batterCelebration = 0, pitchPose = 0
  let trackHit = false, nowMs = 0, pitchType: BaseballFrame['pitchType']
  let currentBat: BatFrame, currentPath: BatPath | undefined, batSpeed = 0
  let lastMiss: NonNullable<BaseballFrame['diagnostics']>['lastMiss'] = 'not-tracked'
  let contactInfo: NonNullable<BaseballFrame['contact']> | undefined
  let livePose: (MotionPose & { displacement?: Vec3 }) | undefined
  let selectedPitch: BaseballFrame['pitchType'] = 'fastball'
  let selectedPower = .58, selectedAim = 0, selectedLoft = 0, selectedSpin = 0
  let batterTechnique: 'swing' | 'bunt' | 'power' = 'swing'
  let batterAim = 0, batterLoft = 0, batterSpin = 0
  const pitcherLoaded = config.players.map(() => false)
  let finished = false, winner: number | undefined
  let message = words('Al bate', 'Play ball')
  let result: BaseballFrame['result']
  const ball = { x: 0, y: 1.2, z: -2.5 }
  const pitchBall = new Vector3()
  const pitchBallBefore = new Vector3()
  const pitchVelocity = new Vector3()
  const pitchSpin = new Vector3()
  const pitchAcceleration = new Vector3()
  const pitchAtPlate = new Vector3()
  const pitchProbeVelocity = new Vector3()
  const pitchProbeSpin = new Vector3()
  const pitchProbeAcceleration = new Vector3()
  const ballRotation = new Quaternion()
  const ballSpinAxis = new Vector3()
  const ballRotationStep = new Quaternion()
  const flightBallBefore = new Vector3()
  const throwFrom = new Vector3()
  const throwTo = new Vector3()
  const flightVelocity = new Vector3()
  const flightSpin = new Vector3()
  const flightAcceleration = new Vector3()
  const flightMagnus = new Vector3()
  function startRunners(distance: number) {
    runningRunners = []
    outRunnerIds.clear()
    throwIsTag = false
    doublePlayPending = false
    doublePlayCompleted = false
    forceOutThisPlay = false
    playBasesStart = [...bases]
    runElapsed = 0
    for (let i = 0; i < bases.length; i++) {
      if (bases[i]) runningRunners.push({ id: `r${i + 1}`, start: i + 1, target: Math.min(i + 1 + distance, 4) })
    }
    runningRunners.push({ id: 'batter-runner', start: 0, target: Math.min(distance, 4) })
  }

  function batterHand(): MotionPose['hand'] {
    const human = slots[batter].human
    return human >= 0 ? timelines[human].sample(nowMs)?.hand ?? 'right' : 'right'
  }
  function batterX() { return batterHand() === 'right' ? -.45 : .45 }
  function pathFor(batPose: BatFrame): BatPath {
    const x = batterX()
    const toWorld = (point: Vector3) => new Vector3(x - point.x, point.y, 6 - point.z)
    return {
      base: toWorld(batPose.base.clone().addScaledVector(batPose.axis, .15)),
      sweet: toWorld(batPose.base.clone().addScaledVector(batPose.axis, .76)),
      tip: toWorld(batPose.base.clone().addScaledVector(batPose.axis, .93)),
    }
  }
  function assistBatTowardPitch(batPose: BatFrame): BatFrame {
    const angularSpeed = Math.hypot(batPose.pose.omega.x, batPose.pose.omega.y, batPose.pose.omega.z)
    const progress = time / length
    const approach = clamp((progress - .58) / .28)
    const release = clamp((1.12 - progress) / .28)
    const window = approach * release
    if (angularSpeed < 1.2 || window <= 0) return batPose
    const path = pathFor(batPose)
    const start = vector(path.base), axis = vector(path.tip).sub(start)
    const along = clamp(vector(ball).sub(start).dot(axis) / Math.max(1e-8, axis.lengthSq()))
    const nearest = start.addScaledVector(axis, along)
    const correction = vector(ball).sub(nearest)
      .clampLength(0, Math.min(.42, (angularSpeed - 1.2) * .065) * window)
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
    let pose = human >= 0 ? timelines[human].sample(nowMs) : null
    if (!pose && human < 0 && phase === 'pitch' && cpuSwing) {
      const progress = time / length
      const swingStart = cpuDelay - .15
      if (progress >= swingStart && progress <= cpuDelay) {
        const swing = clamp((progress - swingStart) / .15)
        const q = new Quaternion().setFromAxisAngle(yAxis, -.45 + swing * .9)
        pose = {
          q: { x: q.x, y: q.y, z: q.z, w: q.w },
          omega: { x: 0, y: .9 / (.15 * length), z: 0 },
          acceleration: { x: 0, y: 0, z: 0 },
          displacement: { x: 0, y: 0, z: 0 },
          time: nowMs, epoch: 0, hand: 'right',
        }
        batterPose = .42
      }
    }
    livePose = human >= 0 ? pose ?? undefined : undefined
    if (pose) {
      currentBat = trackedBat(pose)
      if (human >= 0 && phase === 'pitch') currentBat = assistBatTowardPitch(currentBat)
    } else {
      const hand = human >= 0 ? batterHand() : 'right'
      currentBat = trackedBat({ q: { x: 0, y: 0, z: 0, w: 1 }, omega: { x: 0, y: 0, z: 0 },
        acceleration: { x: 0, y: 0, z: 0 }, time: nowMs, epoch: 0, hand })
      if (human >= 0) lastMiss = 'stale-pose'
      else lastMiss = undefined
    }
    currentPath = pathFor(currentBat)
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
    return distance / 5.5
  }
  function settlePlay(resultCode: NonNullable<BaseballFrame['result']>, text: string) {
    result = resultCode
    message = words(text, text)
    runningRunners = []
    newBatter()
    dead()
  }
  function completeHomeRun() {
    const grandSlam = bases.every(Boolean)
    runs[batter] += advanceOnHit(bases, 4)
    result = grandSlam ? 'grandSlam' : 'homeRun'
    batterCelebration = 1.15
    message = result === 'grandSlam' ? words('¡Grand slam!', 'Grand slam!') : words('¡Jonrón!', 'Home run!')
    events.emit('score')
    runningRunners = []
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
  function pitch(a: Action) {
    if (phase !== 'ready') return
    phase = 'pitch'; time = 0; trackHit = false; events.emit('hit')
    lastMiss = undefined
    defenders.forEach(defender => { defender.action = undefined })
    contactInfo = undefined
    result = undefined
    pitchType = (['fastball', 'curve', 'screwball', 'splitter'].includes(a.kind) ? a.kind : 'fastball') as BaseballFrame['pitchType']
    pitchPose = .48
    const baseDuration = pitchType === 'splitter' ? .82 : a.kind === 'changeup' ? .76 : pitchType === 'fastball' ? .56 : .66
    length = baseDuration - clamp(a.power) * .12
    if (config.mode === 'training') length += .08
    destination = clamp(a.aim, -1, 1) * 1.12; high = 1.18 + clamp(a.loft ?? 0, -1, 1) * .42
    if (pitchType === 'curve') high -= .12
    if (pitchType === 'splitter') high -= .40
    pitchVerticalSpeed = (high - 1.36 + 4.905 * length * length) / length
    const spinStrength = 180 + Math.abs(clamp(a.spin, -1, 1)) * 80
    pitchSpin.set(
      pitchType === 'splitter' ? spinStrength
        : pitchType === 'fastball' ? -spinStrength * .58 : 0,
      pitchType === 'curve' ? spinStrength : pitchType === 'screwball' ? -spinStrength : 0,
      0,
    )
    pitchVelocity.set(destination / length, pitchVerticalSpeed, 8.5 / length)
    pitchAtPlate.set(0, 1.36, -2.5)
    pitchProbeVelocity.copy(pitchVelocity)
    pitchProbeSpin.copy(pitchSpin)
    const predictionStep = length / 120
    for (let i = 0; i < 120; i++) {
      pitchProbeAcceleration.crossVectors(pitchProbeSpin, pitchProbeVelocity).multiplyScalar(baseballMagnus)
      pitchProbeAcceleration.addScaledVector(pitchProbeVelocity, -baseballDrag * pitchProbeVelocity.length())
      pitchProbeAcceleration.y -= 9.81
      pitchAtPlate.addScaledVector(pitchProbeVelocity, predictionStep)
        .addScaledVector(pitchProbeAcceleration, .5 * predictionStep * predictionStep)
      pitchProbeVelocity.addScaledVector(pitchProbeAcceleration, predictionStep)
      pitchProbeSpin.multiplyScalar(Math.exp(-.32 * predictionStep))
    }
    cpuSwing = Math.abs(destination) < 0.8 || Math.random() > (0.50 + level * 0.4)
    cpuDelay = 0.94 + (Math.random() - 0.5) * (0.4 - level * 0.26)
    ballRotation.identity()
    Object.assign(ball, { x: 0, y: 1.36, z: -2.5 })
    message = words('Lanzamiento', 'Pitch')
  }
  function trackedContact(from: Vector3, to: Vector3, before: BatPath | undefined, after: BatPath | undefined, dt: number) {
    if (phase !== 'pitch' || !before || !after || dt <= 0) return false
    const ballTravel = to.distanceTo(from)
    const batTravel = Math.max(before.base.distanceTo(after.base), before.tip.distanceTo(after.tip))
    const bound = ballTravel + batTravel + 1e-5
    const radius = ballRadius + batRadius + contactAssist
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
    const speed = Math.min(25, batVelocity.length())
    if (speed < 1.15) { lastMiss = 'not-swinging'; return false }
    const relative = batVelocity.clone().sub(incoming)
    const relativeSpeed = Math.min(30, relative.length())

    const sweetFraction = (.76 - .15) / (.93 - .15)
    const sweetQuality = clamp(1 - Math.abs(along - sweetFraction) / .64)
    const distanceQuality = clamp(1 - onBat.distanceTo(at) / radius)
    contact = clamp(.58 * sweetQuality + .42 * distanceQuality)
    const timing = time / length - .97
    const side = currentBat.pose.hand === 'right' ? -1 : 1
    bearing = clamp(side * (batVelocity.x / Math.max(1, speed)) * .72 + timing * 2.7 + currentBat.axis.x * .20 + batterAim * .24, -.98, .98)
    const lift = clamp(batVelocity.y / speed + currentBat.axis.y * .38 + batterLoft * .12, -.38, .92)
    const techniqueBonus = batterTechnique === 'power' ? 1.06 : 1
    const transferredSpeed = clamp((speed * .74 + relativeSpeed * .26) * techniqueBonus, 0, 25)
    const bunt = batterTechnique === 'bunt'
    flightRange = clamp(2.2 + transferredSpeed * (bunt ? .18 : 0.50 + .76 * contact), 1.5, 23)
    flightHeight = clamp(bunt ? .6 : .35 + Math.max(0, lift + .16) * 4.2 + speed * .065, .25, 10.5)
    launchY = to.y
    const verticalSpeed = Math.sqrt(2 * 9.81 * Math.max(.18, flightHeight - launchY))
    flightTime = (verticalSpeed + Math.sqrt(verticalSpeed ** 2 + 2 * 9.81 * (launchY - .1))) / 9.81
    foul = Math.abs(bearing) > Math.PI / 4
    pending = flightRange >= 17 ? 4 : flightRange >= 13.7 ? 3 : flightRange >= 9.5 ? 2 : 1
    tagUpPending = !bunt && flightHeight > 3.2
    startRunners(pending)
    const omega = currentBat.pose.omega
    const spin = new Vector3(omega.x, omega.y, omega.z).applyQuaternion(currentBat.rotation).clampLength(0, 35)
    flightSpin.copy(spin).multiplyScalar(.82).add(new Vector3(0, batterSpin * 12, 0))
    flightVelocity.set(Math.sin(bearing) * flightRange / flightTime, verticalSpeed, -Math.cos(bearing) * flightRange / flightTime)
    const normal = at.clone().sub(onBat).normalize()
    const normalImpulse = normal.clone().multiplyScalar(Math.max(0, relativeSpeed * contact * .095))
    const tangentialImpulse = relative.clone().addScaledVector(normal, -relative.dot(normal)).multiplyScalar(contact * .095)
    const outgoing = flightVelocity.clone()
    contactInfo = { at: plain(at), speed, quality: contact, launchAngle: Math.atan2(lift, 1),
      bearing, spin: plain(spin), assisted: onBat.distanceTo(at) > ballRadius + batRadius,
      relativeSpeed, normalImpulse: plain(normalImpulse), tangentialImpulse: plain(tangentialImpulse), outgoing: plain(outgoing) }
    const player = slots[batter].human
    if (player >= 0) contactPulses.push({ player, pulse: contact > .88 && speed > 8 ? 28 : speed > 6 ? 24 : speed > 3 ? 19 : speed > 1.5 ? 14 : 10 })
    phase = 'flight'; time = 0; trackHit = true; events.emit('hit')
    message = words('¡Contacto!', 'Ball in play!')
    return true
  }
  function catchInFlight() {
    const from = plain(flightBallBefore), to = plain(vector(ball))
    const catcher = defenders.find(defender => baseballCatchOnSegment(from, to, { x: defender.x, y: 0, z: defender.z }))
    if (!catcher) return false
    catcher.action = 'field-catch'
    const tagUp = !foul && flightRange >= 9.5 && outs < 2
    outs++
    result = 'out'
    message = words('Atrapada · eliminado', 'Caught · out')
    events.emit('miss')
    tagUpPending = false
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
  function beginThrow(defender: typeof defenders[number]) {
    defender.action = 'field-throw'
    const forced = runningRunners.flatMap(runner => {
      const startBase = runner.start
      const isForced = runner.id === 'batter-runner'
        || playBasesStart.slice(0, Math.max(0, startBase - 1)).every(Boolean)
      if (!isForced || startBase >= 4) return []
      const targetBase = startBase + 1
      const [x, z] = runnerRoute[targetBase]
      const eta = Math.hypot(x - defender.x, z - defender.z) / 18
      const arrival = runnerArrival(startBase, targetBase)
      return runElapsed + eta < arrival ? [{ runner, targetBase, eta, arrival, force: true }] : []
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
        const eta = Math.hypot(currentRunner.x - defender.x, currentRunner.z - defender.z) / 18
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
    throwDuration = Math.max(.12, throwFrom.distanceTo(throwTo) / 18)
    time = 0
    phase = 'throw'
  }
  function resolveThrowPlay() {
    const runner = runningRunners.find(candidate => candidate.id === throwRunner)
    const reached = runner ? baseballReachedBase(runner.start, runner.target, runElapsed) : 0
    const runnerPosition = runner ? baseballRunnerPosition(runner.start, runner.target, runElapsed) : undefined
    const out = !!runner && (throwIsTag
      ? !!runnerPosition && baseballRunnerTagged(runnerPosition, throwTo)
      : reached < throwTargetBase && (throwRunner === 'batter-runner' || runner.start + 1 === throwTargetBase))
    const forceOut = out && !!runner && !throwIsTag && runner.start + 1 === throwTargetBase
    forceOutThisPlay ||= forceOut
    if (out) {
      outs++
      outRunnerIds.add(throwRunner)
      events.emit('miss')
    }
    if (out && !doublePlayPending && throwRunner !== 'batter-runner' && throwTargetBase > 1) {
      const batterRunner = runningRunners.find(candidate => candidate.id === 'batter-runner')
      const batterReached = batterRunner
        ? baseballReachedBase(batterRunner.start, batterRunner.target, runElapsed) : 4
      const firstArrival = batterRunner ? runnerArrival(batterRunner.start, 1) : 0
      const [firstX, firstZ] = runnerRoute[1]
      const relayFrom = runnerRoute[throwTargetBase]
      const relayTime = Math.hypot(relayFrom[0] - firstX, relayFrom[1] - firstZ) / 18 + .12
      if (batterRunner && batterReached < 1 && runElapsed + relayTime < firstArrival) {
        const receiver = defenders.reduce((nearest, defender) =>
          Math.hypot(defender.x - firstX, defender.z - firstZ) <
          Math.hypot(nearest.x - firstX, nearest.z - firstZ) ? defender : nearest)
        receiver.action = 'field-catch'
        throwRunner = 'batter-runner'
        throwTargetBase = 1
        throwIsTag = false
        doublePlayPending = true
        throwFrom.set(relayFrom[0], 1.15, relayFrom[1])
        throwTo.set(firstX, 1.15, firstZ)
        throwDuration = relayTime
        time = 0
        phase = 'throw'
        return
      }
    }
    if (doublePlayPending && out) doublePlayCompleted = true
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
    if (forceOutThisPlay && outs >= 3) runs[batter] = previousRuns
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
    if (phase === 'field') {
      landing.set(ball.x, 0, ball.z)
      target = defenders.reduce((nearest, defender) =>
        Math.hypot(defender.x - landing.x, defender.z - landing.z) <
        Math.hypot(nearest.x - landing.x, nearest.z - landing.z) ? defender : nearest)
    } else if (phase === 'flight') {
      const remaining = Math.max(0, (-flightVelocity.y + Math.sqrt(flightVelocity.y ** 2 + 19.62 * Math.max(0, ball.y - ballRadius))) / 9.81)
      landing.set(
        clamp(ball.x + flightVelocity.x * remaining + .5 * flightAcceleration.x * remaining ** 2, -11, 11),
        0,
        clamp(ball.z + flightVelocity.z * remaining + .5 * flightAcceleration.z * remaining ** 2, -29, 8),
      )
      target = defenders.reduce((nearest, defender) =>
        Math.hypot(defender.x - landing.x, defender.z - landing.z) <
        Math.hypot(nearest.x - landing.x, nearest.z - landing.z) ? defender : nearest)
    }
    for (const defender of defenders) {
      const targetX = defender === target ? landing.x : defender.homeX
      const targetZ = defender === target ? landing.z : defender.homeZ
      const dx = targetX - defender.x, dz = targetZ - defender.z
      const distance = Math.hypot(dx, dz)
      const travel = Math.min(distance, (2.4 + level * 2.1) * dt)
      if (distance > 1e-5) {
        defender.x += dx / distance * travel
        defender.z += dz / distance * travel
      }
    }
  }
  function step(dt: number, sampleTime?: number) {
    if (finished) return
    const beforePath = currentPath
    nowMs = sampleTime ?? nowMs + dt * 1000
    time += dt
    if (phase === 'flight' && !tagUpPending || phase === 'field' || phase === 'throw' || phase === 'tag') runElapsed += dt
    updateBat()
    batSpeed = dt > 0 && beforePath && currentPath
      ? Math.max(beforePath.base.distanceTo(currentPath.base), beforePath.tip.distanceTo(currentPath.tip)) / dt : 0
    batterPose = Math.max(0, batterPose - dt)
    batterCelebration = Math.max(0, batterCelebration - dt)
    pitchPose = Math.max(0, pitchPose - dt)
    if (phase === 'dead') {
      if (time > 1.0) { phase = 'ready'; time = 0; trackHit = false; pitchType = undefined; contactInfo = undefined; Object.assign(ball, { x: 0, y: 1.36, z: -2.5 }) }
    } else if (phase === 'ready') {
      if (slots[opposite(batter)].human < 0 && time >= 1.0) {
        pitch({ kind: Math.random() < 0.45 ? 'curve' : 'fastball', aim: (Math.random() - 0.5) * 1.85, spin: Math.random() * 2 - 1, power: 0.36 + level * 0.62 })
      }
    } else if (phase === 'pitch') {
      pitchBallBefore.set(ball.x, ball.y, ball.z)
      const t = time / length
      pitchAcceleration.crossVectors(pitchSpin, pitchVelocity).multiplyScalar(baseballMagnus)
      pitchAcceleration.addScaledVector(pitchVelocity, -baseballDrag * pitchVelocity.length())
      pitchAcceleration.y -= 9.81
      ball.x += pitchVelocity.x * dt + .5 * pitchAcceleration.x * dt * dt
      ball.y += pitchVelocity.y * dt + .5 * pitchAcceleration.y * dt * dt
      ball.z += pitchVelocity.z * dt + .5 * pitchAcceleration.z * dt * dt
      pitchVelocity.addScaledVector(pitchAcceleration, dt)
      rotateBall(pitchSpin, dt)
      pitchSpin.multiplyScalar(Math.exp(-.32 * dt))
      pitchBall.set(ball.x, ball.y, ball.z)
      if (trackedContact(pitchBallBefore, pitchBall, beforePath, currentPath, dt)) {
        return
      }
      if (t > 1.05) {
        if (Math.abs(pitchAtPlate.x) <= 0.72 && pitchAtPlate.y >= .70 && pitchAtPlate.y <= 1.95) strike()
        else {
          balls++; result = 'ball'; events.emit('miss'); message = words('Bola', 'Ball')
          if (balls === 4) { runs[batter] += forcedWalk(bases); result = 'walk'; message = words('Base por bolas', 'Walk'); newBatter() }
          dead()
        }
      }
    } else if (phase === 'flight') {
      flightBallBefore.set(ball.x, ball.y, ball.z)
      flightMagnus.crossVectors(flightSpin, flightVelocity).multiplyScalar(baseballMagnus)
      flightAcceleration.copy(flightMagnus).addScaledVector(flightVelocity, -baseballDrag * flightVelocity.length())
      flightAcceleration.y -= 9.81
      ball.x += flightVelocity.x * dt + .5 * flightAcceleration.x * dt * dt
      ball.y += flightVelocity.y * dt + .5 * flightAcceleration.y * dt * dt
      ball.z += flightVelocity.z * dt + .5 * flightAcceleration.z * dt * dt
      flightVelocity.addScaledVector(flightAcceleration, dt)
      rotateBall(flightSpin, dt)
      flightSpin.multiplyScalar(Math.exp(-.32 * dt))
      if (catchInFlight()) return
      const wallZ = -11 - .03 * ball.x * ball.x
      if (ball.z <= wallZ && Math.abs(ball.x) < 12) {
        if (ball.y > 1.8) { completeHomeRun(); return }
        ball.z = wallZ
        flightVelocity.z = Math.abs(flightVelocity.z) * .28
      }
      if (ball.y <= ballRadius && flightVelocity.y < 0 || time > flightTime * 1.6) {
        ball.y = Math.max(ball.y, ballRadius)
        if (foul) { strike(true); return }
        ball.y = ballRadius
        flightVelocity.y = 0
        phase = 'field'
        time = 0
      }
    } else if (phase === 'field') {
      const friction = Math.exp(-1.25 * dt)
      ball.x += flightVelocity.x * dt
      ball.z += flightVelocity.z * dt
      flightVelocity.x *= friction
      flightVelocity.z *= friction
      moveDefense(dt)
      const fielder = defenders.reduce((nearest, defender) =>
        Math.hypot(defender.x - ball.x, defender.z - ball.z) <
        Math.hypot(nearest.x - ball.x, nearest.z - ball.z) ? defender : nearest)
      if (Math.hypot(fielder.x - ball.x, fielder.z - ball.z) < .58 || time > 4)
        beginThrow(fielder)
      return
    } else if (phase === 'throw') {
      const progress = clamp(time / throwDuration)
      ball.x = throwFrom.x + (throwTo.x - throwFrom.x) * progress
      ball.z = throwFrom.z + (throwTo.z - throwFrom.z) * progress
      ball.y = throwFrom.y + (throwTo.y - throwFrom.y) * progress + Math.sin(Math.PI * progress) * .36
      if (progress >= 1) {
        resolveThrowPlay()
        return
      }
    } else if (phase === 'tag') {
      if (runningRunners.every(runner =>
        baseballReachedBase(runner.start, runner.target, runElapsed) >= runner.target) || time >= 1.2) {
        resolveTagUp()
        return
      }
    }
    moveDefense(dt)
  }
  function frame(diagnostics = false): GameFrame {
    const pitcher = opposite(batter), batting = phase === 'pitch'
    const batterRun = phase === 'flight' || phase === 'field' || phase === 'throw'
      ? runningRunners.find(runner => runner.id === 'batter-runner') : undefined
    const batterPosition = batterRun ? baseballRunnerPosition(batterRun.start, batterRun.target, runElapsed) : undefined
    const batterEntity = avatar('batter', slots[batter], batterPosition?.x ?? batterX(), batterPosition?.z ?? 6,
      batterRun ? 'field-run' : batterCelebration > 0 ? 'baseball-celebrate' : batterPose > 0 ? 'swing' : 'stance')
    if (!batterRun) {
      batterEntity.hands = currentBat.hands
      batterEntity.baseballBat = { position: plain(currentBat.base), rotation: {
        x: currentBat.rotation.x, y: currentBat.rotation.y, z: currentBat.rotation.z, w: currentBat.rotation.w,
      } }
    }
    const entities: Entity[] = [
      { id: 'ball', kind: 'ball', ...ball,
        rotation: { x: ballRotation.x, y: ballRotation.y, z: ballRotation.z, w: ballRotation.w } },
      batterEntity,
      avatar('pitcher', slots[pitcher], 0, -2.5, pitchPose > 0 ? 'pitch' : ''),
      ...defenders.map(defender => avatar(defender.id, slots[pitcher], defender.x, defender.z,
        defender.action ?? (phase === 'flight' ? 'field-run' : ''))),
    ]
    const runningIds = new Set(runningRunners.map(runner => runner.id))
    runningRunners.forEach(runner => {
      if (runner.id === 'batter-runner') return
      const position = baseballRunnerPosition(runner.start, runner.target, runElapsed)
      entities.push(avatar(runner.id, slots[batter], position.x, position.z, 'field-run'))
    })
    const coordinates = [[4, 2], [0, -2], [-4, 2]]
    bases.forEach((on, i) => {
      if (on && !runningIds.has('r' + (i + 1)))
        entities.push(avatar('r' + (i + 1), slots[batter], ...coordinates[i] as [number, number]))
    })
    const baseball: BaseballFrame = {
      phase, pitchType, contact: contactInfo, result,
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
      const magnus = new Vector3().crossVectors(activeSpin, velocity).multiplyScalar(baseballMagnus)
      const trajectory: Vec3[] = []
      if (phase === 'pitch' || phase === 'flight') {
        const probePosition = new Vector3(ball.x, ball.y, ball.z)
        const probeVelocity = velocity.clone()
        const probeSpin = activeSpin.clone()
        for (let i = 0; i < 24; i++) {
          const force = new Vector3().crossVectors(probeSpin, probeVelocity).multiplyScalar(baseballMagnus)
            .addScaledVector(probeVelocity, -baseballDrag * probeVelocity.length())
          force.y -= 9.81
          probePosition.addScaledVector(probeVelocity, .045).addScaledVector(force, .045 * .045 * .5)
          probeVelocity.addScaledVector(force, .045)
          trajectory.push(plain(probePosition))
          if (probePosition.y <= ballRadius) break
        }
      }
      baseball.diagnostics = {
        sensor: livePose ? { orientation: livePose.q, acceleration: livePose.acceleration, angularVelocity: livePose.omega } : undefined,
        bat: { start: plain(start), end: plain(end), speed: batSpeed,
          sweetSpot: plain(currentPath?.sweet ?? new Vector3()) },
        ball: { position: { ...ball }, velocity: plain(velocity), magnus: plain(magnus),
          predictedContact: phase === 'pitch' ? { x: destination, y: high, z: 5.2 } : undefined,
          trajectory },
        lastMiss,
      }
    }
    return {
      entities, view: trackHit ? 'field' : 'bat', scores: slots.map((s, i) => ({ label: s.name, character:s.character, value: '' + runs[i] })),
      status: words('Entrada ' + inning + (batter === 0 ? ' ↑' : ' ↓') + ' · ' + outs + ' out · ' + balls + '–' + strikes,
        'Inning ' + inning + (batter === 0 ? ' ↑' : ' ↓') + ' · ' + outs + ' out · ' + balls + '–' + strikes),
      hint: finished || phase === 'dead' || phase === 'flight' ? message : batting
        ? words(slots[batter].name + ' · Mueve el bate continuamente y cruza el plato al llegar la pelota', slots[batter].name + ' · Track the bat continuously and swing through the plate')
        : words(slots[pitcher].name + ' · Elige un lanzamiento, prepara hacia atrás y acelera hacia delante para soltarlo', slots[pitcher].name + ' · Select a pitch, draw back, then drive forward to release'),
      activePlayer: slots[batting ? batter : pitcher].human, finished, winner, event: events.current, baseball,
    }
  }
  return { frame, step, drainBaseballContacts() { return contactPulses.splice(0) }, track(index, pose, receivedMs) {
    const timeline = timelines[index]
    if (!timeline) return
    if (!pose) {
      timeline.clear()
      pitcherLoaded[index] = false
      if (slots[batter].human === index) lastMiss = 'stale-pose'
      return
    }
    timeline.push(pose, receivedMs)
    if (phase === 'ready' && slots[opposite(batter)].human === index) {
      if (pose.acceleration.z < -2.2 || pose.acceleration.y > 4.8 && pose.acceleration.z < 1)
        pitcherLoaded[index] = true
      if (pitcherLoaded[index] && pose.acceleration.z > 3.0) {
        const strength = clamp((pose.acceleration.z - 2.2) / 17 + Math.hypot(pose.omega.x, pose.omega.y, pose.omega.z) / 34)
        pitch({ kind: selectedPitch ?? 'fastball', power: clamp(.24 + strength * .76),
          aim: selectedAim, loft: selectedLoft, spin: selectedSpin })
        pitcherLoaded[index] = false
      }
    }
  }, act(index, a) {
    if (index < 0 || finished) return
    if (phase === 'ready' && slots[opposite(batter)].human === index) {
      if (['fastball', 'curve', 'screwball', 'splitter'].includes(a.kind)) {
        selectedPitch = a.kind as BaseballFrame['pitchType']
        selectedPower = clamp(a.power)
        selectedAim = clamp(a.aim, -1, 1)
        selectedLoft = clamp(a.loft ?? 0, -1, 1)
        selectedSpin = clamp(a.spin, -1, 1)
      } else if (a.kind === 'pitch') {
        selectedPower = clamp(a.power)
        selectedAim = clamp(a.aim, -1, 1)
        selectedLoft = clamp(a.loft ?? 0, -1, 1)
        selectedSpin = clamp(a.spin, -1, 1)
        pitch({ ...a, kind: selectedPitch ?? 'fastball', power: selectedPower, aim: selectedAim, loft: selectedLoft, spin: selectedSpin })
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
