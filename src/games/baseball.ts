import { fuseArm } from '../motion/body'
import { pathRuling, occupy, advanceAward, automaticSteal, infieldFly, pitchCall, strikeZone, winningRuns, type PitchEvent } from './baseballRules'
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
import { baseballBat, baseballRadius as ballRadius } from '../core/baseballBat'

// Independently retime flight and pitching while leaving sensor time in milliseconds.
const airRate = .68
const flightGravity = gravity * airRate ** 2
export function pitchDuration(kind: BaseballFrame['pitchType'], power: number) {
  return .99 - clamp(power) * .25
}
const ballMass = .145
const contactAssist = .127
const baseballMagnus = .00045
const baseballDrag = .00052
const flightDrag = baseballDrag / baseballCarryScale
const flightMagnusCoefficient = baseballMagnus / baseballCarryScale
const runnerSpeed = 7.4
const fieldThrowSpeed = 24
const fielderSpeed = 6.35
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
const fieldingGather = .24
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
type BatPath = { base: Vector3; sweet: Vector3; tip: Vector3; handle: Vector3 }
const vector = (p: Vec3) => new Vector3(p.x, p.y, p.z)
const plain = (p: Vector3): Vec3 => ({ x: p.x, y: p.y, z: p.z })
const interpolate = (a: Vector3, b: Vector3, t: number) => a.clone().lerp(b, t)
const smooth = (fraction: number) => { const t = clamp(fraction); return t * t * (3 - 2 * t) }


function pitchRotation(pose: MotionPose) {
  return new Quaternion().copy(pose.q).normalize()
}

function pitchGesture(meanDown:number): Action {
  const strength = Math.tanh(Math.max(0,meanDown-.95)/12)
  return {kind:'pitch',power:.06 + strength*.94,aim:0,spin:0}
}

function pitcherHands(pose: MotionPose | undefined, prepared: boolean, follow: number): [ArmPose, ArmPose] {
  const side = pose?.hand === 'left' ? 1 : -1
  const rotation = pose ? pitchRotation(pose) : new Quaternion()
  const delta = pose ? rotation.clone().multiply(pitchNeutral[pose.hand]) : rotation
  const dominantReach = (prepared ? new Vector3(side * .32, .39, -.22)
    : new Vector3(side * .07, .05 - follow * .32, .32 + follow * .17)).applyQuaternion(delta)
  const hands = ([-1, 1] as const).map(handSide => {
    const shoulder = new Vector3(handSide * .235, 1.31, .02)
    const reach = handSide === side ? dominantReach : new Vector3(-handSide * .24, .04, .31)
    // Keep the throwing wrist outside the shoulder/head contour at any tilt.
    if(handSide===side) reach.x=side*Math.hypot(.145,Math.max(0,side*reach.x))
    const { wrist, elbow } = solveArmReach(shoulder, reach, handSide, armLinks)
    return { hand: handSide < 0 ? 'right' as const : 'left' as const, shoulder: plain(shoulder),
      wrist: plain(wrist), elbow: plain(elbow), center: plain(wrist),
      rotation: { x: rotation.x, y: rotation.y, z: rotation.z, w: rotation.w } }
  })
  return [hands[1], hands[0]]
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

// Undo the shared racket mount. Device +Y runs through the handle to the barrel.
// Carry angular velocity into the new bat basis too, so wrist roll stays axial.
export function baseballGrip(pose: MotionPose) {
  const grip = stringsToPhone(pose.hand).invert()
    .multiply(new Quaternion().setFromAxisAngle(new Vector3(1,0,0), -Math.PI / 2))
  const rotation = new Quaternion().copy(pose.q).normalize().multiply(grip)
  return { rotation, omega: vector(pose.omega).applyQuaternion(grip.invert()) }
}

// The grip travels on an arc about the spine. Select a supporting plane
// for the entire shaft before solving the two arms. Use the previous arc
// angle to keep the same branch even when the shaft points straight back.
function placeGrip(bat:BatFrame, previous:number|undefined, maxTurn:number) {
  const {base,axis,hands}=bat
  const side=bat.pose.hand==='right'?-1:1
  const span=baseballBat.upperHand-baseballBat.lowerHand
  const wrap=(v:number)=>Math.atan2(Math.sin(v),Math.cos(v))
  const preferred=Math.atan2(base.x,base.z)
  const heading=Math.atan2(axis.x,axis.z)
  const horizontal=Math.hypot(axis.x,axis.z)
  // Bias the grip toward the rear shoulder as the phone points back.
  // Keep the entire load on one unwrapped arc through +/- pi, including
  // when the camera drops out and the raw wrist estimate is in front.
  const rear = smooth((-axis.z-.10)/.51)
  const loaded = side * 2.12
  const last = previous ?? (rear > .5 ? loaded : preferred)
  const clearance=.065+.084*smooth((.46-horizontal)/.32)
  const half=Math.acos(-Math.min(1,clearance/Math.max(.0001,horizontal)))
  const center=last+wrap(heading-last)
  const forward = last + wrap(preferred-last)
  const back = center + wrap(loaded-center)
  const desired = forward + (back-forward)*rear
  const advance = last + clamp(desired-last,-maxTurn,maxTurn)
  const angle = horizontal < .065 ? advance : clamp(advance,center-half,center+half)
  const radial=new Vector3(Math.sin(angle),0,Math.cos(angle))
  const dot=radial.dot(axis)
  const minimum=.358+Math.max(baseballBat.lowerHand*dot,-(baseballBat.tip-baseballBat.lowerHand)*dot)
  const anchor=new Vector3()
  let radius=Math.max(minimum,base.dot(radial))
  for(const hand of hands){
    const primary=hand.hand===bat.pose.hand
    const shoulder=hand.shoulder
    shoulder.x=(primary?side:-side)*.105
    shoulder.y=clamp(shoulder.y,1.01,1.38)
    shoulder.z=(primary?.035:.14) - .14*rear
    anchor.copy(shoulder).addScaledVector(axis,primary?0:-span)
    const along=anchor.dot(radial)
    const lateral=anchor.x*radial.z-anchor.z*radial.x
    radius=Math.max(minimum,Math.min(radius,along+Math.sqrt(.68**2-lateral**2-Math.min(.46,Math.abs(base.y-anchor.y))**2)))
  }
  base.x=radius*radial.x
  base.z=radius*radial.z
  for(const hand of hands){
    anchor.copy(hand.shoulder).addScaledVector(axis,hand.hand===bat.pose.hand?0:-span)
    const dy=Math.sqrt(Math.max(0,.69**2-(base.x-anchor.x)**2-(base.z-anchor.z)**2))
    base.y=clamp(base.y,anchor.y-dy,anchor.y+dy)
  }
  for(const hand of hands){
    const target=anchor.copy(base).addScaledVector(axis,hand.hand===bat.pose.hand?0:span)
    const shoulder=vector(hand.shoulder)
    const {elbow}=solveArmReach(shoulder,target.clone().sub(shoulder),Math.sign(shoulder.x),armLinks)
    hand.elbow=plain(elbow)
    hand.center=hand.wrist=plain(target)
  }
  bat.sweet.copy(base).addScaledVector(axis,baseballBat.sweetSpot-baseballBat.lowerHand)
  bat.tip.copy(base).addScaledVector(axis,baseballBat.tip-baseballBat.lowerHand)
  return angle
}

function trackedBat(pose: MotionPose & { displacement?: Vec3 }, phone = false): BatFrame {
  const grip = phone ? baseballGrip(pose) : undefined
  const rotation = grip?.rotation ?? new Quaternion().copy(pose.q).normalize()
  if (grip) pose = { ...pose, omega: grip.omega }
  const side = pose.hand === 'right' ? -1 : 1
  const axis = new Vector3(0, 0, 1).applyQuaternion(rotation).normalize()
  const shoulder = (s: number) => new Vector3(s * .235, 1.31, .02)
  const dominantShoulder = shoulder(side)
  // High load over the rear shoulder, extension across the plate, opposite shoulder finish.
  const extension = smooth((side * axis.x + .22) / 1.08)
  const reach = phone ? new Vector3(-side * (.20 + .10 * extension - axis.z * .18),
    .08 - .29 * extension + .14 * axis.y, .34 + .16 * extension + .10 * axis.z)
    : new Vector3(side * .19, .075, .30).applyQuaternion(rotation)
  if (phone) {
    // Load over the rear shoulder, extend across home, wrap to the lead side.
    const arc = side * axis.x
    reach.x += side * (.12*axis.y + .10*axis.z - .09*arc + .22*extension)
    reach.z += .06*arc - .10*axis.y
  }
  if (pose.displacement) reach.addScaledVector(vector(pose.displacement), 1.45)
  reach.clampLength(.20, .66)
  const dominantWrist = dominantShoulder.clone().add(reach)
  if (phone) {
    // Constrain the shared handle to both reach spheres before solving either elbow.
    const anchor = shoulder(-side).addScaledVector(axis, baseballBat.lowerHand - baseballBat.upperHand)
    dominantWrist.sub(anchor).clampLength(0, .68).add(anchor)
  }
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
  let runs = advanceAward(bases, distance)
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
  const regular = config.mode !== 'training' && config.baseballRules === 'regular'
  const innings = config.mode === 'training' ? 1 : regular ? 9 : config.baseballInnings ?? 3
  const inStrikeZone = (point: Vec3) => strikeZone(point.x,point.y,regular)
  const order = [0,0]
  const rbis = [Array(9).fill(0), Array(9).fill(0)]
  let specialCall: BaseballFrame['call']
  const protectedBases = new Map<string,number>()
  let looseThird = false
  let leadElapsed = 0
  const runningTime = (start:number) => start ? leadElapsed : runElapsed
  let offered = false, stealing = false, flyDeclared = false
  let automaticRunner: number | undefined
  function score(count: number, credit = true, overFence = false) {
    const scored = winningRuns(count, runs[1]-runs[0], batter === 1 && inning >= innings, overFence)
    runs[batter] += scored
    if (credit) rbis[batter][order[batter]] += scored
  }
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
  let runningRunners: { id: string; start: number; target: number }[] = []
  let batter: Side = 0, inning = 1, outs = 0, strikes = 0, balls = 0
  let phase: BaseballFrame['phase'] = 'ready'
  let time = 0, length = 1, cpuSwing = false, cpuDelay = 0, cpuArc = .9, cpuTilt = 0
  let contact = 0, bearing = 0, flightRange = 0, flightHeight = 0, pending = 0
  let fairGrounder = false
  let canCatchFly = true
  let flightTime = 0, launchY = 0, runElapsed = 0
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
  let releasedPitch: Action | undefined
  let releasePose: MotionPose | undefined
  let batterTechnique: 'swing' | 'bunt' | 'power' = 'swing'
  let batterAim = 0, batterLoft = 0, batterSpin = 0
  const startedDelivery = config.players.map(()=>false)
  const delivery = config.players.map(()=>({last:-Infinity, impulse:0, duration:0, reason:"", locked:false}))
  const windupAt = config.players.map(() => -Infinity)
  let finished = false, winner: number | undefined
  let message = words('Al bate', 'Play ball')
  let advances: NonNullable<BaseballFrame['advances']> = []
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
  const ballRotation = new Quaternion()
  const ballSpinAxis = new Vector3()
  const ballRotationStep = new Quaternion()
  const flightBallBefore = new Vector3()
  type Fielder = typeof defenders[number]
  const backstop = defenders[0]
  const pocketZ = backstop.z - .47
  let tipInFlight=false
  let owner: Fielder | undefined
  const catchOffset = new Vector3()
  function secure(player: Fielder) {
    owner = player
    catchOffset.set(ball.x-player.x,ball.y,ball.z-player.z)
    player.action = 'field-catch'
  }
  function gloveTarget(player: Fielder): Vec3 | undefined {
    if (owner===player) return {...ball}
    if (player===backstop && (phase==='ready'||phase==='pitch')) {
      const remaining=(pocketZ-ball.z)/Math.max(1,pitchVelocity.z)
      const reach=phase==='pitch'?smooth((.48-remaining)/.39):0
      return {
        x:player.x+reach*clamp(ball.x+pitchVelocity.x*remaining-player.x,-.55,.55),
        y:1+reach*(clamp(ball.y+pitchVelocity.y*remaining-4.905*remaining**2,.12,2.02)-1),
        z:pocketZ,
      }
    }
    if (phase!=='flight' && phase!=='field') return
    const distance = Math.hypot(ball.x-player.x,ball.z-player.z)
    if (distance>3.2 || ball.y>3.6) return
    const lead = smooth((3.2-distance)/2.55)*smooth((3.6-ball.y)/.75)
    return {x:player.x+(ball.x-player.x)*lead,y:1.04+(ball.y-1.04)*lead,
      z:player.z+(ball.z-player.z)*lead}
  }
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
    if (y >= baseballFenceHeight + ballRadius) {
      if (canClear) beginHomeRun()
      else {
        advances=runningRunners.map(r=>({from:r.start,to:Math.min(4,r.start+2)}))
        score(advanceOnHit(bases,2))
        result = 'double'
        specialCall = words('Doble automático','Automatic double')
        runningRunners = []
        newBatter()
        dead()
      }
      return true
    }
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
    protectedBases.clear()
    playBasesStart = [...bases]
    leadElapsed = stealing ? time + .32 : 0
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
  function batterX() { return batterHand() === 'right' ? -.69 : .69 }
  function throwingHands(pose:MotionPose|undefined,prepared:boolean,follow:number){
    const hands=pitcherHands(pose,prepared,follow)
    const body=config.body?.get(slots[opposite(batter)].human)
    if(body)for(const [i,arm] of hands.entries())hands[i]=fuseArm(arm,body,arm.hand===body.hand?.32:.88,armLinks)
    return hands
  }
  function livePitcher() {
    const human = slots[opposite(batter)].human
    const pose = phase === 'ready' ? timelines[human]?.sample(nowMs) ?? undefined : releasePose
    const prepared = phase === 'ready' && !!pose && nowMs - (windupAt[human] ?? -Infinity) <= pitchWindupMs
    return { pose, prepared }
  }
  function pathFor(batPose: BatFrame, handle = batPose.base): BatPath {
    const x = batterX()
    const toWorld = (point: Vector3) => new Vector3(x - point.x, point.y, plateZ - point.z)
    return {
      base: toWorld(batPose.base.clone().addScaledVector(batPose.axis, baseballBat.contactStart - baseballBat.lowerHand)),
      sweet: toWorld(batPose.sweet),
      tip: toWorld(batPose.tip), handle: toWorld(handle),
    }
  }
  function assistBatTowardPitch(batPose: BatFrame): BatFrame {
    const angularSpeed = Math.hypot(batPose.pose.omega.x, batPose.pose.omega.y, batPose.pose.omega.z)
    // The last metres of the approach share the batter's scale, independent of mound distance.
    const progress = 1 + (ball.z - plateZ) * baseballPitchScale / (plateZ - moundZ)
    const approach = clamp((progress - .54) / .30)
    const release = clamp((1.12 - progress) / .28)
    const window = approach * release * smooth((batPose.axis.z+.42)/.38) * (1-smooth((Math.abs(batPose.axis.y)-.68)/.24))
    if (angularSpeed < 1.2 || window <= 0) return batPose
    const path = pathFor(batPose)
    const start = vector(path.base), axis = vector(path.tip).sub(start)
    const along = clamp(vector(ball).sub(start).dot(axis) / Math.max(1e-8, axis.lengthSq()))
    const nearest = start.addScaledVector(axis, along)
    const correction = vector(ball).sub(nearest)
      .clampLength(0, Math.min(.40, (angularSpeed - 1.2) * .13) * window)
    // Retain lateral timing assistance, but require a plausible swing plane.
    const miss=Math.abs(nearest.y-ball.y)
    correction.y*=1-smooth((miss-.25)/.24)
    const low = clamp((1.3-ball.y)*2)*window*(1-smooth((miss-.25)/.24))
    const localShift = new Vector3(-correction.x + (batterHand()==="right"?-1:1)*.14*low, correction.y-.175*low, -correction.z*(1-.65*low))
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
  let gripAngle:number|undefined, turn=0, lastPoseTime=0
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
      acceleration: { x: 0, y: 0, z: 0 }, time: nowMs, epoch: 0, hand: batterHand() }, !!display && human >= 0)
    const handle=currentBat.base.clone()
    const body=config.body?.get(human)
    if(body && display){
      // Move the shared handle before fitting both hands. Fade to IMU alone
      // before the pitch reaches the sweep so camera jitter cannot drive a hit.
      const blend=phase==='pitch'?1-smooth((time/length-.18)/.40):1
      const wrist=currentBat.hands.find(h=>h.hand===display.hand)!
      const reach=body[display.hand]
      const shift=vector(fuseArm(wrist,body,.36*blend,armLinks).wrist).sub(wrist.wrist)
      const rear=clamp((-reach.z-.03)/.25)*body.weight*body.confidence[display.hand]*blend
      if(rear>0){
        const side=display.hand==='right'?-1:1
        const wrap=new Vector3(side*.43,1.31+reach.y,reach.z).sub(currentBat.base)
        shift.lerp(wrap,rear)
      }
      for(const point of [currentBat.base,currentBat.sweet,currentBat.tip])point.add(shift)
    }
    if (pose && phase === 'pitch') currentBat = assistBatTowardPitch(currentBat)
    if (!pose) lastMiss = human >= 0 ? 'stale-pose' : undefined
    const delta = currentPath ? currentPath.tip.clone().sub(currentPath.base)
      .angleTo(new Vector3(-currentBat.axis.x,currentBat.axis.y,-currentBat.axis.z)) : 0
    const maxTurn = Math.min(.25, .0065 * Math.max(0,nowMs-lastPoseTime) + 1.65*delta)
    gripAngle=placeGrip(currentBat,gripAngle,maxTurn)
    const sign=batterHand()==='right'?1:-1
    const {axis,pose:motion}=currentBat
    const effort=clamp(Math.hypot(motion.omega.x,motion.omega.y,motion.omega.z)/9)
    const sweep=clamp(.45*axis.z-.53*sign*axis.x+.37*sign*Math.sin(gripAngle),-.42,1)
    const target=sign*(.16+sweep*(.84+.36*effort))
    turn+=(target-turn)*(1-Math.exp(-(.012+.016*effort)*Math.max(0,nowMs-lastPoseTime)))
    lastPoseTime=nowMs
    currentPath = pathFor(currentBat,handle)
    contactPath = pose ? currentPath : undefined
  }
  updateBat()
  function finish() {
    finished = true; winner = slots[runs[0] > runs[1] ? 0 : 1].human
    message = words('Final del partido', 'Final score'); events.emit('win')
  }
  function newBatter(completed = true) {
    if (completed) {
      automaticRunner = undefined
      order[batter] = (order[batter]+1)%9
      batterTechnique = 'swing'
      batterAim = batterLoft = batterSpin = 0
    }
    if (completed || outs >= 3) { strikes = 0; balls = 0 }
    stealing = false
    if (batter === 1 && inning >= innings && runs[1] > runs[0]) { finish(); return }
    if (outs < 3) return
    if (inning >= innings && ((batter === 1 && runs[0] !== runs[1]) || (batter === 0 && runs[1] > runs[0]))) { finish(); return }
    if (batter === 1) inning++
    batter = opposite(batter); outs = 0; bases.fill(false)
    automaticRunner = undefined
    if (regular && inning > 9) {
      bases[1] = true
      automaticRunner = (order[batter]+8)%9+1
    }
    batterTechnique = 'swing'; batterAim = 0; batterLoft = 0; batterSpin = 0
    message = words('Cambio de lado', 'Side retired')
  }
  // The rules may already have advanced the inning. Keep the last live
  // lineup for presentation until the reset is fully covered.
  let liveScene: Entity[] | undefined
  let liveView: GameFrame['view']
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
    advances=runningRunners.map(r=>({from:r.start,to:4}))
    for (const runner of runningRunners) runner.target = 4
    bases.fill(false)
    time = 0
    phase = 'home-run'
  }
  function updateHomeRun() {
    runningRunners = runningRunners.filter(runner => {
      if (baseballReachedBase(runner.start, runner.target, runningTime(runner.start)) < 4) return true
      score(1,true,true)
      if (runner.id === 'batter-runner') batterCelebration = 1.82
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
    adjudicate(isFoul ? batterTechnique === 'bunt' ? 'foulBunt' : 'foul' : 'called',true)
  }
  function adjudicate(event: PitchEvent, caught: boolean) {
    const call = pitchCall(event,balls,strikes,outs,bases[0],caught)
    runningRunners = []
    events.emit('miss')
    if (event === 'tip' && caught) specialCall = words('Foul tip','Foul tip')
    if (call === 'liveThird') {
      specialCall = words('Tercer strike suelto','Uncaught third strike')
      startRunners(1)
      looseThird = true
      fairGrounder = true
      canCatchFly = false
      flightVelocity.copy(pitchVelocity).multiplyScalar(.12)
      flightVelocity.y = Math.max(.45,Math.abs(flightVelocity.y))
      flightSpin.copy(pitchSpin).multiplyScalar(.25)
      ball.y = Math.max(ball.y,ballRadius)
      phase = 'field'
      trackHit = true
      time = 0
      return
    }
    if (call === 'walk' || call === 'hitByPitch') {
      score(forcedWalk(bases))
      result = 'walk'
      if (call === 'hitByPitch') specialCall = words('Golpeado por lanzamiento','Hit by pitch')
      message = specialCall ?? words('Base por bolas','Walk')
      newBatter()
    } else {
      result = call
      if (call === 'ball') balls++
      if (call === 'strike' || call === 'foul') strikes = Math.min(2,strikes+1)
      if (call === 'out') {
        outs++
        specialCall = words('Ponche','Strikeout')
      }
      if (stealing && call !== 'foul' && outs < 3 && event !== 'hitByPitch') {
        // The catcher must secure the pitch, transfer it and beat the runner to second.
        const tagTime = time + (caught ? .44 : 1.4) + (plateZ + 1.55 - runnerRoute[2][1])/fieldThrowSpeed
        bases[0] = false
        if (tagTime < runnerArrival(1,2)-.32) {
          outs++
          result = call === 'out' ? 'doublePlay' : 'out'
          specialCall = words('Eliminado al robar','Caught stealing')
        } else {
          bases[1] = true
          specialCall = words('Robo de segunda','Stolen base')
        }
      }
      message = specialCall ?? (call === 'ball' ? words('Bola','Ball') : call === 'foul' ? words('Foul','Foul') : words('Strike','Strike'))
      if (call === 'out' || outs >= 3) newBatter(call === 'out')
    }
    stealing = false
    dead()
  }
  function pitch(a: Action, pose?: MotionPose) {
    if (phase !== 'ready') return
    delivery.forEach(g=>{g.impulse=0})
    phase = 'pitch'; time = 0; trackHit = false; events.emit('hit')
    lastMiss = undefined
    defenders.forEach(defender => { defender.action = undefined })
    contactInfo = undefined
    result = undefined
    safeBase = undefined
    pitchType = 'fastball'
    pitchPose = .66
    releasedPitch = {kind:"pitch",power:clamp(a.power),aim:0,spin:0}
    releasePose = pose
    calledStrike = false
    specialCall = undefined
    offered = flyDeclared = looseThird = tipInFlight = false
    stealing = automaticSteal(bases,balls,strikes,outs)
    length = pitchDuration(pitchType, a.power)
    // Fixed release and strike point. Integrate constant gravity exactly in stepPhysics.
    const origin = { x: 0, y: 1.36, z: moundZ+.38 }
    pitchAtPlate.set(0,1.10,plateZ)
    pitchSpin.setScalar(0)
    pitchVelocity.set(0,(pitchAtPlate.y-origin.y)/length+4.905*length,(plateZ-origin.z)/length)
    pitchSpeed = Math.round(pitchVelocity.length()*3.6)
    cpuSwing = true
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
    const slope=Math.abs(after.tip.y-after.base.y)/(baseballBat.tip-baseballBat.contactStart)
    const radius = ballRadius + baseballBat.contactRadius + contactAssist*(1-smooth((slope-.68)/.24))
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
    const incoming = to.clone().sub(from).multiplyScalar(1 / dt)
    // Only the unassisted handle motion and shaft sweep contribute energy.
    // The reach solver and the incoming ball cannot accelerate the player's bat.
    const axisBefore = before.tip.clone().sub(before.base).normalize()
    const axisAfter = after.tip.clone().sub(after.base).normalize()
    const lever = baseballBat.contactStart - baseballBat.lowerHand + along * segment.length()
    const batVelocity = axisAfter.sub(axisBefore).multiplyScalar(lever / dt)
    const wrist = after.handle.clone().sub(before.handle).multiplyScalar(1/dt).clampLength(0, 5)
    batVelocity.add(wrist)
    const rawSpeed = batVelocity.length()
    const speed = rawSpeed <= 17 ? rawSpeed : 17 + 8 * Math.tanh((rawSpeed - 17) / 8)
    if (speed < 1.15) { lastMiss = 'not-swinging'; return false }
    // Field expansion increases world travel per pitch, while the near-plate swing retains its original scale.
    incoming.z /= baseballPitchScale
    const relative = batVelocity.clone().sub(incoming)
    const relativeSpeed = Math.min(30, relative.length())

    const sweetFraction = (baseballBat.sweetSpot - baseballBat.contactStart) / (baseballBat.tip - baseballBat.contactStart)
    // At first swept contact the separation is the collision radius by
    // construction. Use the transverse miss, not this constant distance.
    const offset = at.clone().sub(onBat)
    const transverse = offset.clone().cross(relative).length()/Math.max(.01,relative.length())
    const clean = clamp(1-(transverse/radius)**2)
    const sweetQuality = Math.exp(-(((along-sweetFraction)/.24)**2))
    const timing = ((time-(1-fraction)*dt) / length - 1) * baseballPitchScale + .03
    const sync = Math.exp(-(((timing+.10)/.085)**2))
    const square = 1-smooth((slope-.16)/.55)
    const drive = clamp(-batVelocity.z/rawSpeed)
    contact = clamp((.28+.72*sweetQuality)*(.40+.60*clean)*(.65+.35*sync))
    const side = currentBat.pose.hand === 'right' ? -1 : 1
    const glancing = (1-clean)*offset.x/radius
    bearing = clamp(batVelocity.x / rawSpeed * .54 + side * timing * 1.20 + currentBat.axis.x * .22
      + glancing*.65 + batterAim * .24, -.98, .98)
    // Signed contact offset plus vertical sweep: a barrel under the centre lifts the ball.
    const undercut = clamp((at.y-onBat.y)/radius,-1,1)
    const lift = clamp(batVelocity.y/rawSpeed*.43 + currentBat.axis.y*.55 + undercut*(undercut<0?.55:.26) + batterLoft*.28,-.65,1)
    const techniqueBonus = batterTechnique === 'power' ? 1.06 : 1
    const transferredSpeed = clamp((speed * .74 + relativeSpeed * .26) * techniqueBonus, 0, 25)
    const bunt = batterTechnique === 'bunt'
    // Only the high-energy portion of a drive depends on barrel alignment
    // and timing. A swept contact near the handle still puts the ball in play.
    const transfer = contact * square * (.50+.50*drive)
    const carry = 2.2 + transferredSpeed * (bunt ? .18 : .44 + .55 * contact + .40 * transfer**2)
    flightRange = clamp(carry - Math.max(0,carry-10)*(1-transfer),1.5,23)
    launchY = at.y
    const verticalSpeed = bunt ? .45 : 2.8 + .23*transferredSpeed + lift*(6 + .30*transferredSpeed)
    flightHeight = launchY + Math.max(0,verticalSpeed)**2/(2*gravity)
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
    // A long hang time alone cannot convert a glancing pop-up into a deep drive.
    const carryTime = flightTime - (.25+.75*transfer)*Math.max(0,flightTime-2.04)
    const horizontalSpeed = Math.min(15, flightRange / Math.max(.18, carryTime))
    flightVelocity.set(Math.sin(bearing) * horizontalSpeed, verticalSpeed, -Math.cos(bearing) * horizontalSpeed)
    flightVelocity.addScaledVector(normalImpulse, .05 / ballMass).addScaledVector(tangentialImpulse, .10 / ballMass)
    flightVelocity.x *= baseballCarryScale
    flightVelocity.z *= baseballCarryScale
    flightVelocity.multiplyScalar(airRate)
    flightTime /= airRate
    Object.assign(ball, at)
    const outgoing = flightVelocity.clone()
    contactInfo = { at: plain(at), speed, quality: contact, launchAngle: Math.atan2(outgoing.y, Math.hypot(outgoing.x, outgoing.z)),
      bearing, spin: plain(flightSpin), assisted: onBat.distanceTo(at) > ballRadius + baseballBat.contactRadius,
      relativeSpeed, normalImpulse: plain(normalImpulse), tangentialImpulse: plain(tangentialImpulse), outgoing: plain(outgoing) }
    const player = slots[batter].human
    if (player >= 0) contactPulses.push({ player, pulse: contact > .88 && speed > 8 ? 28 : speed > 6 ? 24 : speed > 3 ? 19 : speed > 1.5 ? 14 : 10 })
    // A very thin graze reaching the catcher directly is live if secured.
    if (along > .96 && speed < 2.8 && !bunt) {
      tipInFlight=true
      Object.assign(ball,plain(at))
      pitchVelocity.addScaledVector(normal,speed)
      return true
    }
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
    secure(catcher)
    if (flyDeclared && isFairBaseballPosition(to.x,to.z)) specialCall = words('Elevado al cuadro','Infield fly')
    outs++
    result = 'out'
    message = words('Atrapada · eliminado', 'Caught · out')
    events.emit('miss')
    runningRunners = []
    newBatter()
    dead()
    return true
  }

  function resolvePickup(defender: Fielder) {
    secure(defender)
    emitSound('glove',flightVelocity.length()/17)
    // Resolve the race at possession. No second ball or delayed relay.
    const [x,z]=runnerRoute[1]
    const firstEta=runElapsed+fieldingGather+Math.hypot(x-defender.x,z-defender.z)/fieldThrowSpeed
    const leg=runnerArrival(0,1)
    if(firstEta < leg && !protectedBases.has('batter-runner')) {
      outs++
      result='out'
      message=words('Eliminado en primera','Out at first')
      events.emit('miss')
    } else {
      const depth=Math.hypot(defender.x,plateZ-defender.z)
      const progress=(runElapsed+fieldingGather+depth/fieldThrowSpeed)/leg
      const hit=looseThird ? 1 : progress>=2.45 ? 3 : progress>=1.6 ? 2 : 1
      safeBase=hit
      result=hit===3?'triple':hit===2?'double':'single'
      message=[words('Sencillo','Single'),words('Doble','Double'),words('Triple','Triple')][hit-1]
      advances=[0,1,2,3].filter(from=>from===0||playBasesStart[from-1])
        .map(from=>({from,to:Math.min(4,from+hit)}))
      const crossed=advanceOnHit(bases,hit)
      score(crossed,!looseThird && !protectedBases.size)
      if(crossed) events.emit('score')
    }
    runningRunners=[]
    newBatter()
    dead()
  }
  function moveDefense(dt: number) {
    let target: typeof defenders[number] | undefined
    let landing = new Vector3()
    if (phase === 'field') {
      const lead = Math.min(.25, time + .08)
      const predictedX = ball.x + flightVelocity.x * lead
      landing.set(predictedX, 0, ball.z + flightVelocity.z * lead)
      target = defenders.reduce((nearest, defender) =>
        Math.hypot(defender.x - landing.x, defender.z - landing.z) <
        Math.hypot(nearest.x - landing.x, nearest.z - landing.z) ? defender : nearest)
    } else if (phase === 'flight') {
      const remaining = (flightVelocity.y + Math.sqrt(flightVelocity.y ** 2 + 2 * flightGravity * Math.max(0, ball.y - ballRadius))) / flightGravity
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
      const height = ball.y + flightVelocity.y * .21 - flightGravity * .21 ** 2 / 2
      if (!target.reach && canCatchFly && flightVelocity.y < -.35 && distance > .01) {
        const kind = distance < .9 && height > 2.2 && height < 2.9 ? 'leap'
          : distance > 1.0 && distance < 1.48 && height > .25 && height < .80 ? 'dive'
          : undefined
        if (kind) target.reach = { kind, age: 0, dx: dx / distance, dz: dz / distance }
      }
    }
    for (const defender of defenders) {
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
  // Automatic runners have no intentional slide/avoidance controls. Test physical
  // intersections only, protecting the fielder actually playing a batted ball.
  function checkRunnerPaths() {
    if (!runningRunners.length || phase !== 'field') return false
    const grounder = phase === 'field' && !looseThird
    const fair = grounder && (fairGrounder || isFairBaseballPosition(ball.x,ball.z))
    for (const runner of runningRunners) {
      if (outRunnerIds.has(runner.id)) continue
      const pos = baseballRunnerPosition(runner.start, runner.target,runningTime(runner.start))
      const base = baseballReachedBase(runner.start,runner.target,runningTime(runner.start))
      if (base >= runner.target) continue
      const [x,z] = runnerRoute[base]
      const onBag = Math.hypot(pos.x-x,pos.z-z) < .24
      const touches = fair && runner.start > 0 && ball.y < 1.53 && Math.hypot(ball.x-pos.x,ball.z-pos.z)<.19
      const defender = defenders.find(d=>Math.hypot(pos.x-d.x,pos.z-d.z)<.24)
      if (!touches && !defender) continue
      const fielding = !!defender && grounder && Math.hypot(defender.x-ball.x,defender.z-ball.z)<1.2
      const blocked = !!defender && !fielding
      const decision = pathRuling(onBag,touches,ball.z < baseballFirstThirdZ,fielding,blocked,
        base===0)
      if (decision === 'interference') {
        outs++
        if (runner.start) {
          bases[runner.start-1] = false
          if (outs<3) score(forcedWalk(bases),false)
        }
        result = 'out'
        specialCall = message = words('Interferencia','Interference')
        runningRunners = []
        newBatter()
        dead()
        return true
      }
      if (decision === 'delayed' || decision === 'obstruction') {
        protectedBases.set(runner.id,base+1)
        if (decision === 'delayed') continue
        specialCall = message = words('Obstrucción','Obstruction')
        bases.fill(false)
        for (const other of runningRunners) {
          if (outRunnerIds.has(other.id)) continue
          const reached = baseballReachedBase(other.start,other.target,runningTime(other.start))
          score(occupy(bases,Math.max(1,reached,protectedBases.get(other.id) ?? 0)),false)
        }
        result = 'single'
        runningRunners = []
        newBatter()
        dead()
        return true
      }
    }
    return false
  }
  function stepPhysics(dt: number, sampleTime: number) {
    if (finished) return
    const beforePath = contactPath
    nowMs = sampleTime
    time += dt
    if (phase === 'flight' || phase === 'field' || phase === 'home-run') {
      runElapsed += dt
      if (!(phase==='flight' && canCatchFly && outs<2 && flightHeight > 3.2)) leadElapsed += dt
    }
    if (checkRunnerPaths()) return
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
      // Unsecured throws or wide pitches must not hang in mid-air.
      if (!owner && ball.y>ballRadius && !trackHit && !contactInfo && ball.z>=plateZ) {
        ball.y=Math.max(ballRadius,ball.y+pitchVelocity.y*dt-.5*gravity*dt*dt)
        pitchVelocity.y-=gravity*dt
        ball.z+=pitchVelocity.z*dt
        ball.x+=pitchVelocity.x*dt
      }
      if(owner) {
        const retract = smooth(time/.38)
        const facing = owner.id==='catcher'?Math.PI:Math.atan2(-owner.x,plateZ-owner.z)
        ball.x=owner.x+catchOffset.x*(1-retract)+.38*Math.sin(facing)*retract
        ball.z=owner.z+catchOffset.z*(1-retract)+.38*Math.cos(facing)*retract
        ball.y=catchOffset.y*(1-retract)+(owner.id==='catcher' ? .86 : 1.18)*retract
      }
      if (time > 1.80) {
        specialCall = undefined
        advances = []
        result = undefined
        phase = 'ready'
        liveScene = undefined
        owner = undefined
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
      // Keep the receiver near the bag, leaving room for the incoming runner.
      if (phase==="dead" && time>.17) return
    } else if (phase === 'ready') {
      if (slots[opposite(batter)].human < 0 && time >= 1.85) {
        pitch({kind:'pitch',aim:0,spin:0,power:.36+Math.random()*.5})
      } else {
        const { pose, prepared } = livePitcher()
        if (pose) {
          const hand = throwingHands(pose, prepared, 0)[pose.hand === 'left' ? 0 : 1].wrist
          Object.assign(ball, { x: hand.x, y: hand.y, z: moundZ + hand.z })
        }
      }
    } else if (phase === 'pitch') {
      pitchBallBefore.set(ball.x, ball.y, ball.z)
      const t = time / length
      pitchAcceleration.set(0,-9.81,0)
      ball.x += pitchVelocity.x * dt + .5 * pitchAcceleration.x * dt * dt
      ball.y += pitchVelocity.y * dt + .5 * pitchAcceleration.y * dt * dt
      ball.z += pitchVelocity.z * dt + .5 * pitchAcceleration.z * dt * dt
      pitchVelocity.addScaledVector(pitchAcceleration, dt)
      rotateBall(pitchSpin, dt)
      pitchSpin.multiplyScalar(Math.exp(-.32 * dt))
      pitchBall.set(ball.x, ball.y, ball.z)
      // A strike can clip any edge of the plate during passage, not only its centre.
      if (regular && pitchBall.z >= plateZ-.12 && pitchBallBefore.z <= plateZ+.2) {
        const dz = Math.max(1e-8,pitchBall.z-pitchBallBefore.z)
        for (const z of [plateZ-.12,plateZ+.04,plateZ+.20]) {
          const point = interpolate(pitchBallBefore,pitchBall,clamp((z-pitchBallBefore.z)/dz))
          const halfWidth = .18 * clamp((plateZ+.20-point.z)/.16)
          calledStrike ||= strikeZone(point.x,point.y,true,halfWidth)
        }
      } else if (!regular && pitchBallBefore.z < plateZ && pitchBall.z >= plateZ) {
        const crossing = (plateZ - pitchBallBefore.z) / (pitchBall.z - pitchBallBefore.z)
        calledStrike = inStrikeZone(interpolate(pitchBallBefore, pitchBall, crossing))
      }
      offered ||= batSpeed > 2.8 && !!contactPath && time / length > .55 &&
        Math.abs(contactPath.tip.x) < 1.15 && Math.hypot(currentBat.pose.omega.x,currentBat.pose.omega.y,currentBat.pose.omega.z)>1.5
      if (!tipInFlight && trackedContact(pitchBallBefore, pitchBall, beforePath, contactPath, dt)) return
      // Anticipate the crossing, then sweep to the actual pocket plane.
      const remaining=(pocketZ-ball.z)/Math.max(1,pitchVelocity.z)
      const target=clamp(ball.x+pitchVelocity.x*remaining,-.74,.74)
      backstop.x+=clamp(target-backstop.x,-2.8*dt,2.8*dt)
      if (ball.z >= pocketZ || ball.y <= ballRadius || t > 1.25) {
        if (ball.z>=pocketZ) Object.assign(ball,plain(interpolate(pitchBallBefore,pitchBall,
          clamp((pocketZ-pitchBallBefore.z)/Math.max(1e-6,pitchBall.z-pitchBallBefore.z)))))
        const glove=gloveTarget(backstop)!
        const hitBody = !offered && !calledStrike && pitchAtPlate.z >= plateZ &&
          Math.abs(pitchAtPlate.x - batterX()) <= .17 + ballRadius && pitchAtPlate.y >= .15 && pitchAtPlate.y < 1.73
        const caught = !hitBody && ball.y>ballRadius && vector(glove).distanceTo(ball)<.105
        if(caught) {
          secure(backstop)
          emitSound('glove',pitchVelocity.length()/(18*baseballPitchScale))
        } else if(ball.y<=ballRadius) {
          ball.y=ballRadius
          emitSound('dirt',.55)
        }
        adjudicate(tipInFlight ? 'tip' : offered ? 'swing' : calledStrike ? 'called' : hitBody ? 'hitByPitch' : 'ball',caught || hitBody)
      }
      return
    } else if (phase === 'flight' || phase === 'home-run') {
      flightBallBefore.set(ball.x, ball.y, ball.z)
      flightMagnus.crossVectors(flightSpin, flightVelocity).multiplyScalar(flightMagnusCoefficient)
      flightAcceleration.copy(flightMagnus).addScaledVector(flightVelocity, -flightDrag * flightVelocity.length())
      flightAcceleration.y -= flightGravity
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
      if (!flyDeclared && canCatchFly && flightVelocity.y <= 0 && isFairBaseballPosition(ball.x,ball.z)) {
        const ordinary = defenders.slice(1,5).some(d => Math.hypot(d.x-ball.x,d.z-ball.z)<1.9 && ball.y>2.6)
        flyDeclared = infieldFly(bases,outs,batterTechnique==='bunt',flightHeight,ordinary)
      }
      if (meetFence(flightBallBefore, canCatchFly) || canCatchFly && catchInFlight()) return
      if (ball.y <= ballRadius && flightVelocity.y < 0 || time > flightTime * 1.6) {
        ball.y = Math.max(ball.y, ballRadius)
        fairGrounder ||= ball.z <= baseballFirstThirdZ && isFairBaseballPosition(ball.x, ball.z)
        if (ball.z <= baseballFirstThirdZ && !fairGrounder) { strike(true); return }
        if (flyDeclared && isFairBaseballPosition(ball.x,ball.z)) {
          // No force after the automatic out. Runners hold, the ball stays
          // live until a defender has recovered it.
          outs++
          result = 'out'
          specialCall = words('Elevado al cuadro','Infield fly')
          runningRunners = []
          fairGrounder = true
        } else flyDeclared = false
        bounceOffGround()
        phase = 'field'
        time = 0
      }
    } else if (phase === 'field') {
      flightBallBefore.set(ball.x, ball.y, ball.z)
      if (flightVelocity.y || ball.y > ballRadius) {
        ball.y += flightVelocity.y * dt - .5 * flightGravity * dt * dt
        flightVelocity.y -= flightGravity * dt
        if (ball.y <= ballRadius && flightVelocity.y < 0) bounceOffGround()
      }
      const friction = Math.exp(-(ball.y > ballRadius ? .08 : dirtAt() ? 1.18 : 1.72) * dt)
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
      const pickup = sweepContact(flightBallBefore.distanceTo(vector(ball)), fraction => {
        const point = interpolate(flightBallBefore, vector(ball), fraction)
        return Math.max(Math.hypot(fielder.x - point.x, fielder.z - point.z) - .58, point.y - 1.7)
      })
      if (pickup !== undefined) {
        Object.assign(ball, interpolate(flightBallBefore, vector(ball), pickup))
        if (!fairGrounder && !fairNow) { strike(true); return }
        if (flyDeclared) {
          secure(fielder)
          emitSound('glove',.42)
          newBatter()
          dead()
        } else resolvePickup(fielder)
      }
      return
    }
    moveDefense(dt)
  }
  // The trace samples the simulated positions, including bounce and spin, at 120 Hz.
  const trail: Vec3[] = []
  function step(dt: number, sampleTime = nowMs + dt * 1000) {
    if (dt <= 0 || !Number.isFinite(dt)) return
    const steps = Math.max(1, Math.ceil(dt * 120))
    const slice = dt / steps
    for (let i = 0; i < steps && !finished; i++) {
      const wasReady = phase === 'ready'
      stepPhysics(slice, sampleTime - (steps - 1 - i) * slice * 1000)
      if (wasReady || phase === 'ready') trail.length = 0
      else if (phase === 'dead' || finished) trail.shift()
      else {
        trail.push({ ...ball })
        if (trail.length > 10) trail.shift()
      }
    }
  }
  function frame(diagnostics = false): GameFrame {
    const pitcher = opposite(batter), batting = phase === 'pitch'
    const batterRun = phase === 'flight' || phase === 'field' || phase === 'home-run'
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
    if ((!batterRun || phase === 'flight' && time < .34) && !finished && batterCelebration <= 0) {
      // Feet face across the plate. Bat and hand coordinates stay in the
      // calibrated plate frame, independent of the stance and torso turn.
      batterEntity.yaw = Math.PI + (batterHand()==='right' ? -1 : 1)*1.43
      batterEntity.crouch = .075 + .55*clamp(1.20-currentBat.hands[0].shoulder.y,0,.2)
      batterEntity.body=config.body?.get(slots[batter].human)
      batterEntity.hands = currentBat.hands
      batterEntity.baseballBat = { turn, position: plain(currentBat.base), rotation: {
        x: currentBat.rotation.x, y: currentBat.rotation.y, z: currentBat.rotation.z, w: currentBat.rotation.w,
      } }
    }
    const { pose: pitchingPose, prepared } = livePitcher()
    const pitcherEntity = avatar('pitcher', slots[pitcher], 0, moundZ,
      finished ? outcome(pitcher) : pitchPose > 0 ? 'pitch' : prepared ? 'pitch-windup' : '')
    if (!finished) pitcherEntity.body=config.body?.get(slots[pitcher].human)
    if (pitchingPose && phase === 'ready') pitcherEntity.hands = throwingHands(pitchingPose, prepared, 0)
    if (pitchPose > 0) {
      const follow = smooth(1 - pitchPose / .66)
      const hands = throwingHands(pitchingPose, false, follow)
      const hand = hands[pitchingPose?.hand === 'left' ? 0 : 1]
      const wrist = new Vector3(0, 1.36, .38).lerp(hand.wrist, follow)
      hand.wrist = hand.center = plain(wrist)
      pitcherEntity.hands = hands
    }
    if (!pitchingPose && slots[pitcher].human >= 0 && phase==='ready') {
      pitcherEntity.hands=pitcherHands(undefined,false,0)
      pitcherEntity.hands[1].center=pitcherEntity.hands[1].wrist={x:0,y:1.36,z:.38}
    }
    if (slots[pitcher].human < 0 && phase === 'ready') {
      const windup = smooth((time - .42) / .95)
      const release = smooth((time - 1.37) / .48)
      const hands = pitcherHands(undefined, false, 0)
      const raised = pitcherHands(undefined, true, 0)[1]
      const wrist = vector(hands[1].wrist).lerp(raised.wrist, windup * (1 - release))
      wrist.lerp(new Vector3(0, 1.36, .38), release)
      hands[1].wrist = hands[1].center = plain(wrist)
      pitcherEntity.hands = hands
      // The shortest chord between windup and release would cut through the face.
      const radius = Math.hypot(wrist.x,wrist.z)
      if (radius<.38) {
        wrist.x*=.38/radius
        wrist.z*=.38/radius
        hands[1].wrist = hands[1].center = plain(wrist)
      }
      if (windup > 0) pitcherEntity.action = 'pitch-windup'
    }
    const fielders = defenders.map((defender, index) => {
      const { reach } = defender
      const uniform = { ...fieldRoster[index + pitcher * defenders.length], color: slots[pitcher].color }
      const entity = avatar(defender.id, uniform, defender.x, defender.z,
        defender.action ?? '')
      if (defender.id !== 'catcher') entity.yaw = Math.atan2(-defender.x, plateZ - defender.z)
      else if (phase === 'ready' || phase === 'pitch' || owner===backstop)
        entity.crouch = clamp(.36 - ((gloveTarget(backstop)?.y??1)-1)*.38,0,.49)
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
      entity.baseballGlove = gloveTarget(defender)
      return entity
    })
    const held = phase === 'ready' && pitcherEntity.hands?.[pitchingPose?.hand==='left'?0:1].wrist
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
      const hold = phase==='flight' && canCatchFly && outs<2 && flightHeight > 3.2
      const position = baseballRunnerPosition(runner.start, runner.target, leadElapsed)
      entities.push(avatar(runner.id, slots[batter], position.x, position.z, hold ? 'stance' : 'field-run'))
    })
    const coordinates = runnerRoute.slice(1, 4)
    bases.forEach((on, i) => {
      if (on && !runningIds.has('r' + (i + 1)))
        {
          const steal = i === 0 && stealing && phase === 'pitch'
          const pos = steal ? baseballRunnerPosition(1,2,time+.32) : {x:coordinates[i][0],z:coordinates[i][1]}
          entities.push(avatar('r' + (i + 1), slots[batter],pos.x,pos.z,steal?'field-run':''))
        }
    })
    const view: GameFrame['view'] = phase === 'home-run' ? 'home-run' : trackHit ? 'field'
      : slots[pitcher].human >= 0 && slots[batter].human < 0 ? 'pitcher' : 'bat'
    if (phase!=='dead') {
      liveScene=entities
      liveView=view
    } else if (liveScene && !finished) {
      // Preserve positions, faces and uniforms, including a runner just retired.
      // Only the mitt and the ball finish moving during the result.
      const display = liveScene.slice(1).map(player=>{
        if(player.id===owner?.id) {
          const settle=1-smooth(time/.35)
          return {...player, x:owner.x,z:owner.z, y:player.y*settle,
            airborne:player.airborne && settle>0, action:'field-catch',baseballGlove:{...ball}}
        }
        if(player.id==='batter' && batterCelebration>0) return {...player,action:'baseball-celebrate'}
        return player
      })
      entities.splice(1,entities.length-1,...display)
    }
    const baseball: BaseballFrame = {
      advances, retired: advances.length ? [...outRunnerIds] : undefined, possession: owner?.id,
      battingOrder: order[batter]+1, automaticRunner, rbi: rbis[batter][order[batter]],
      call: specialCall,
      trail: trail.slice(), phase, pitchType, contact: contactInfo, result, safeBase, elapsed: time,
      pitchSpeed: pitchType ? pitchSpeed : undefined,
      resetFade: finished ? 0 : phase === 'dead' ? smooth((time - 1.44) / .30)
        : returning && phase === 'ready' ? 1 - smooth(time / .37) : 0,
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
      const magnusCoefficient = phase === 'pitch' ? 0 : flightMagnusCoefficient
      const dragCoefficient = phase === 'pitch' ? 0 : flightDrag
      const magnus = new Vector3().crossVectors(activeSpin, velocity).multiplyScalar(magnusCoefficient)
      const trajectory: Vec3[] = []
      if (phase === 'pitch' || phase === 'flight') {
        const probePosition = new Vector3(ball.x, ball.y, ball.z)
        const probeVelocity = velocity.clone()
        const probeSpin = activeSpin.clone()
        for (let i = 0; i < 24; i++) {
          const force = new Vector3().crossVectors(probeSpin, probeVelocity).multiplyScalar(magnusCoefficient)
            .addScaledVector(probeVelocity, -dragCoefficient * probeVelocity.length())
          force.y -= phase === 'pitch' ? gravity : flightGravity
          probePosition.addScaledVector(probeVelocity, .045).addScaledVector(force, .045 * .045 * .5)
          probeVelocity.addScaledVector(force, .045)
          trajectory.push(plain(probePosition))
          if (probePosition.y <= ballRadius) break
        }
      }
      baseball.diagnostics = {
        pitch: phase === 'ready' ? { reason:delivery[slots[pitcher].human]?.reason, stage: prepared ? 'windup' : 'ready', aim:0, loft:0, power:0, spin:0 }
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
      entities, view: phase==='dead' && liveScene ? liveView : view,
      scores: slots.map((s, i) => ({ label: s.name, character:s.character, value: '' + runs[i] })),
      status: words('Entrada ' + inning + (batter === 0 ? ' ↑' : ' ↓') + ' · ' + outs + ' out · ' + balls + '–' + strikes,
        'Inning ' + inning + (batter === 0 ? ' ↑' : ' ↓') + ' · ' + outs + ' out · ' + balls + '–' + strikes),
      hint: finished || phase === 'dead' || phase === 'flight' || phase === 'home-run' || phase === 'field' ? message : batting
        ? words(slots[batter].name + ' · Mueve el bate continuamente y cruza el plato al llegar la pelota', slots[batter].name + ' · Track the bat continuously and swing through the plate')
        : words(slots[pitcher].name + ' · Baja el móvil para lanzar al centro', slots[pitcher].name + ' · Move the phone down to pitch down the middle'),
      activePlayer: slots[batting ? batter : pitcher].human, finished, winner, event: events.current, baseball,
    }
  }
  return { frame, step, drainBaseballContacts() { return contactPulses.splice(0) }, drainBaseballSounds() { return sounds.splice(0) }, track(index, pose, receivedMs) {
    const timeline = timelines[index]
    if (!timeline) return
    const gesture=delivery[index]
    if (!pose) {
      timeline.clear()
      gesture.impulse=0
      windupAt[index] = -Infinity
      startedDelivery[index] = false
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
      gesture.impulse=0
      gesture.last=pose.time
      windupAt[index] = -Infinity
      startedDelivery[index] = false
      if (slots[batter].human === index) contactPath = undefined
    }
    // GripFusion has already rotated gravity-compensated acceleration into
    // calibrated athlete coordinates. Integrate sender time, not packet arrival.
    const {x,y,z}=pose.acceleration
    const dt=clamp((pose.time-gesture.last)/1000,0,.045)
    gesture.last=pose.time
    if (y>-.32) gesture.locked=false
    if (phase === 'ready' && slots[opposite(batter)].human === index) {
      // A committed forward motion reversed before release, never a timeout,
      // calibration reset, held phone or a network interruption (6.02(a)(1)).
      if (regular && bases.some(Boolean) && startedDelivery[index] && pose.acceleration.z < -4 &&
          receivedMs - windupAt[index] <= pitchWindupMs) {
        score(advanceAward(bases,1),false)
        specialCall = message = words('Balk · avance de base','Balk · advance one base')
        result = 'ball'
        startedDelivery[index] = false
        windupAt[index] = -Infinity
        newBatter(false)
        dead()
        return
      }
      if (receivedMs - windupAt[index] > pitchWindupMs) startedDelivery[index] = false
      if (pose.acceleration.z < -2.2 || pose.acceleration.y > 4.8 && pose.acceleration.z < 1)
        windupAt[index] = receivedMs
      if (receivedMs - windupAt[index] <= pitchWindupMs && pose.acceleration.z > 2.4 && pose.acceleration.z <= 3) startedDelivery[index] = true
      const down=-y
      if(gesture.locked || (down<1.6 && Math.hypot(pose.omega.x,pose.omega.y,pose.omega.z)>5) || down<.95 || down<.58*Math.hypot(x,z)||dt<=0){
        gesture.reason=gesture.locked?'locked':down<0?'windup':down<.95?'weak':'direction'
        gesture.impulse=0
        return
      }
      if(!gesture.impulse){windupAt[index]=receivedMs;gesture.duration=0}
      const moving=gesture.impulse>0
      gesture.duration+=dt
      gesture.impulse+=down*dt
      gesture.reason='accumulating'
      if(moving && gesture.duration>=.019 && gesture.impulse>=.088){
        const mean=gesture.impulse/gesture.duration
        gesture.reason='released'
        gesture.locked=true
        gesture.impulse=0
        startedDelivery[index] = false
        pitch(pitchGesture(mean),pose)
        windupAt[index] = -Infinity
      }
    }
  }, act(index, a) {
    if (index < 0 || finished) return
    if (phase === 'ready' && slots[opposite(batter)].human === index) {
      if (a.kind === 'pitch') pitch(a)
    }
    else if (phase === 'pitch' && slots[batter].human === index) {
      batterTechnique = a.kind === 'bunt' ? 'bunt' : a.kind === 'power' ? 'power' : 'swing'
      batterAim = clamp(a.aim, -1, 1)
      batterLoft = clamp(a.loft ?? 0, -1, 1)
      batterSpin = clamp(a.spin, -1, 1)
    }
  } }
}
