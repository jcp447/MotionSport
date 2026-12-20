import { fuseArm } from '../motion/body'
import { makeOpponentPicker } from './courtRoster'
import { robotPose, robotReach, type RobotPlan, type RobotStroke } from './tennisRobot'
import { firstServeBounce, reboundFromNet, reboundInStadium, resetFadeSeconds, sweepTennisNet, tennisCallSeconds, tennisServiceLine as serviceLine, type NetContact } from './tennisCourt'
import { Vector3 } from 'three'
import type { Action, Entity, GameConfig, GameEngine, GameFrame, LocalText } from '../core/types'
import { solveArm, TENNIS_RACKET } from '../motion/arm'
import { PoseTimeline } from '../motion/timeline'
import type { MotionPose, TennisCollision, TennisPresentation, TennisTelemetry, Vec3 } from '../motion/types'
import { opposite, TennisScore, tennisScoreClips, type Side } from './tennisScore'
import type { TennisEffect, TennisEvent, TennisNetRipple } from '../core/tennisEvents'
import { aimFlight, ballRadius, bounce, closestOnStrings, fly, launchMeasuredShot, makeBall, readStroke, sweepStrings, worldRacket, xyz,
  type PhysicalShot, type RacketFrame, type StringContact, type StrokeKind } from './tennisPhysics'

import { assistedSweep, playingStroke, rallyMargin, StrokeHistory } from './tennisContact'

const halfLength = 11.885, fixedStep = 1 / 120
const text = (es: string, en: string): LocalText => ({ es, en })
const clamp = (n: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, n))
const sideOf = (slot: number) => (slot % 2) as Side
const signOf = (side: Side) => side === 0 ? 1 : -1
type Avatar = Entity & { flash: number }
type Phase = 'ready' | 'toss' | 'flight' | 'between' | 'finished'
type Grip = { timeline: PoseTimeline; stroke: StrokeHistory; enabled: boolean; previous?: RacketFrame; current?: RacketFrame;
  pose?: MotionPose; restingY?: number }
const strokeNames: Record<StrokeKind, LocalText> = {
  serve: text('Saque', 'Serve'), volley: text('Volea', 'Volley'), forehand: text('Derecha', 'Forehand'),
  smash: text('Remate', 'Smash'), drop: text('Dejada', 'Drop shot'),
  backhand: text('Revés', 'Backhand'), lob: text('Globo', 'Lob'), topspin: text('Liftado', 'Topspin'), slice: text('Cortado', 'Slice'),
}

const selectOpponents = makeOpponentPicker()

export function createGame(config: GameConfig): GameEngine {
  const count = config.doubles || config.players.length > 2 ? 4 : 2
  const width = count === 4 ? 5.485 : 4.115
  const runout = width + 2.85
  const score = new TennisScore(config.tennisGames)
  const opponents = selectOpponents(config,count)
  const colors = ['#d3fa5c', '#ff8152', '#4ad5bc', '#efbe69']
  const avatars: Avatar[] = Array.from({ length: count }, (_, n) => ({
    id: 'p' + n, kind: 'player', x: 0, y: 0, z: 0, yaw: sideOf(n) ? 0 : Math.PI,
    color: count===4?colors[n%2]:(config.players[n]?.color ?? opponents[n-config.players.length]?.color ?? colors[n]),
    avatar: config.players[n]?.avatar ?? opponents[n-config.players.length]?.avatar ?? 'man',
    character: config.players[n]?.character ?? opponents[n-config.players.length]?.character, flash: 0
  }))
  const stride = avatars.map(() => ({x:0, z:0}))
  const grips: Grip[] = avatars.map(() => ({ timeline: new PoseTimeline(), stroke: new StrokeHistory(), enabled: false }))
  const name = (slot: number) => config.players[slot]?.name ?? opponents[slot-config.players.length].name
  const teamName = (side: Side) => count === 2 ? name(side) : name(side) + ' / ' + name(side + 2)
  const human = (slot: number) => Boolean(config.players[slot])
  const ball = makeBall(), pos = ball.position, velocity = ball.velocity
  let lastOverheadPreparation = -Infinity
  let phase: Phase = 'ready', hitter = 0, receiver = 1, faults = 0, bounces = 0
  let serveInFlight = false, netTouch = false, timer = 0, accumulator = 0, clock = 0, practice = 0
  let looseBall = false, lastNetHit = -Infinity, surpriseUntil = -Infinity
  let pointWinner: Side | undefined
  let netRipple: Omit<TennisNetRipple,'age'> | undefined
  let audio: TennisEvent[] = []
  const swingAt = avatars.map(()=>-Infinity)
  const swinging = avatars.map(()=>false)
  let expectedX = 0, cue = text('Primer servicio', 'First serve')
  let pending: { player: number; command: Action; time: number } | null = null
  let event: GameFrame['event'], impact: TennisTelemetry['impact']
  let trail: Vec3[] = [], trailTime = 0
  let intercept: Vector3 | null = null
  let nearestMiss: TennisCollision['miss'], lastMiss: TennisCollision['miss']
  let flightAge = 0
  const robotPlans: (RobotPlan | undefined)[] = new Array(count)
  let tickTime = 0
  let resetFade = 0
  let bounceCall: TennisPresentation['bounceCall']
  const emit = (kind: NonNullable<GameFrame['event']>['kind']) => { event = { id: (event?.id ?? 0) + 1, kind } }
  const scatter = () => Math.random() * 2 - 1
  const nextSide = () => opposite(sideOf(hitter))
  const enqueue = (item: TennisEvent) => {
    if (audio.length === 64) audio.shift()
    audio.push(item)
  }
  const say = (...clips: string[]) => enqueue({kind:'call',clips})
  const effect = (kind: TennisEffect, speed: number, at: Vec3 = pos, touch?: number) =>
    enqueue({kind,speed,at:xyz(at),spin:ball.spin.length(),touch})
  function courtBounce() {
    if (velocity.y < -.17) effect('bounce',-velocity.y)
    bounce(ball)
  }
  function stadiumBounce() {
    return reboundInStadium(pos,velocity,ballRadius,(kind,speed)=>effect(kind,speed))
  }
  function announceResult(side: Side) {
    const focus = Math.max(0,config.players.findIndex(player=>player.id === 'local'))
    enqueue({kind:'result',clip:side === sideOf(focus) ? 'win' : 'lose'})
  }

  function ready() {
    lastOverheadPreparation = -Infinity
    phase = 'ready'
    looseBall = false
    pointWinner = undefined
    resetFade = bounceCall ? resetFadeSeconds : 0
    bounceCall = undefined
    timer = 0
    pending = null
    hitter = score.server(count)
    const s = signOf(sideOf(hitter))
    const deuce = score.pointNumber % 2 === 0
    const boxSign = s * (deuce ? 1 : -1)
    receiver = (count === 4 && !deuce ? 2 : 0) + opposite(sideOf(hitter))
    avatars.forEach((p, i) => {
      const serverTeam = sideOf(i) === sideOf(hitter)
      const deep = i === hitter || i === receiver
      p.x = deep ? (serverTeam ? boxSign * 2.5 : -boxSign * 2.6) : (serverTeam ? -boxSign : boxSign) * 2.1
      p.z = signOf(sideOf(i)) * (deep ? halfLength + (i === hitter ? 0.4 : 0.65) : 3.8)
      stride[i].x = stride[i].z = 0
      robotPlans[i] = undefined
      grips[i].previous = grips[i].current = undefined
      grips[i].restingY = undefined
    })
    pos.set(avatars[hitter].x, 1.4, avatars[hitter].z - s * .25)
    velocity.set(0, 0, 0)
    ball.spin.set(0, 0, 0)
    trail = []
    intercept = null
    nearestMiss = undefined
    cue = faults === 0 ? text('Primer servicio', 'First serve') : text('Segundo servicio', 'Second serve')
  }

  function point(side: Side, reason: LocalText, call?: string) {
    if (phase === 'flight' && side === sideOf(hitter) && nearestMiss) lastMiss = nearestMiss
    const games = score.games[side]
    score.award(side)
    pointWinner = side
    faults = 0
    pending = null
    if (!bounceCall && !looseBall) velocity.set(0, 0, 0)
    if (score.winner === null) {
      if (call) say(call)
      say(...(score.games[side]>games ? ['game'] : tennisScoreClips(score,sideOf(score.server(count)))),
        ...(score.matchPoint ? ['matchPoint'] : []))
    }
    if (score.winner !== null && !bounceCall && !looseBall) {
      phase = 'finished'
      cue = text('Set para ' + teamName(side), 'Set to ' + teamName(side))
      announceResult(side)
      emit('win')
      return
    }
    phase = 'between'
    cue = text(reason.es + ' · ' + teamName(side), reason.en + ' · ' + teamName(side))
    timer = bounceCall ? tennisCallSeconds : 1.35
    emit('score')
  }

  function fault() {
    if (faults === 1) { point(nextSide(), text('Doble falta', 'Double fault'),'doubleFault'); return }
    faults++
    phase = 'between'
    cue = text('Falta de servicio', 'Service fault')
    timer = bounceCall ? tennisCallSeconds : 1.1
    pending = null
    if (!bounceCall && !looseBall) velocity.set(0, 0, 0)
    say('fault')
    emit('miss')
  }

  function nearestSlot(side: Side, x: number, z: number) {
    if (count === 2) return side
    const cost = (i: number) => Math.abs(avatars[i].x - x) + Math.abs(avatars[i].z - z) * .32
    return cost(side) < cost(side + 2) ? side : side + 2
  }

  // Pick a playable waist-to-chest-high intercept along the actual trajectory. The feet move
  // toward a fixed location for this shot: turning the wrist never drags the ball or the feet.
  let preparedX = 0, preparedY = 0, nextPreparationCheck = 0
  function planRobotReturn() {
    const s = signOf(nextSide()), player = avatars[receiver]
    const difficulty = {easy:.22,normal:.10,hard:.035}[config.difficulty]
    robotPlans[receiver] = undefined
    intercept = null
    if (config.mode !== 'training' && Math.random() < difficulty) return
    const opponent = avatars[hitter]
    const aim = clamp((opponent.x - .3*player.x)*1.8+scatter()*7,-11,11)*s
    const strokes: RobotStroke[] = ['flat','backhand','topspin','slice','lob','drop','volley','backVolley','smash']
    const options = strokes.flatMap(kind=>(kind === 'smash' ? [0] : [0,18,32,-17]).map(tilt=>{
      const center = robotReach(kind,aim,tilt)
      const tactical = kind === 'lob' ? (Math.abs(opponent.z)<5.2 ? -.52 : .6)
        : kind === 'drop' ? (Math.abs(opponent.z)>8 && Math.abs(player.z)<7.8 ? -.19 : .85)
          : kind === 'smash' ? -.19 : 0
      return { kind, tilt, center, variety:scatter()*.31 + tactical + Math.abs(tilt)*.004 }
    }))
    const probe = makeBall()
    probe.position.copy(pos); probe.velocity.copy(velocity); probe.spin.copy(ball.spin)
    let bounced = bounces>0, best = Infinity
    for (let frame=1; frame<=192; frame++) {
      const t = frame/60
      fly(probe,1/60,false)
      const b = probe.position
      if (b.y<=ballRadius && probe.velocity.y<0) {
        if (bounced || b.z*s<=0 || Math.abs(b.x)>width+.04 || Math.abs(b.z)>halfLength+.04) break
        bounced = true
        bounce(probe)
      }
      if (b.z*s<1 || t<.24 || (serveInFlight && !bounced)) continue
      for (const {kind,tilt,center,variety} of options) {
        const volley = kind === 'volley' || kind === 'backVolley'
        if ((bounced && volley) || (!bounced && !volley && kind !== 'smash')) continue
        if (kind === 'smash' && (b.y<1.88 || probe.velocity.y>1.3)) continue
        const x = b.x+s*center.x, z = b.z+s*center.z
        if (Math.abs(x)>runout) continue
        const dx = Math.abs(x-player.x), dz = Math.abs(z-player.z)
        const arrival = Math.hypot(Math.max(0,dx-6*(t-.11)),Math.max(0,dz-5.7*(t-.11)))
        const height = Math.abs(b.y-center.y)
        if (height>.34 || arrival>.75) continue
        const netRush = !bounced && Math.abs(player.z)>serviceLine ? .8 : 0
        const cost = height*6 + arrival*5 + Math.hypot(dx,dz)*.11 + netRush + t*.14 + variety
        if (cost >= best) continue
        best = cost
        intercept = new Vector3(x,b.y,z)
        robotPlans[receiver] = {kind,aim,tilt,impactAt:tickTime+t*1000}
      }
    }
  }

  function findIntercept() {
    if (!human(receiver)) return planRobotReturn()
    const probe = makeBall(), p = avatars[receiver], s = signOf(nextSide())
    probe.position.copy(pos); probe.velocity.copy(velocity); probe.spin.copy(ball.spin)
    let bounced = bounces > 0, best = Infinity
    const grip = grips[receiver]
    // Base the preferred contact side on the player's actual ready position. Picking
    // the opposite side from the ball's x-coordinate used to put the strings beyond reach.
    const hand = grip.pose?.hand === 'left' ? -1 : 1
    const lateral = p.arm ? -s*p.arm.center.x : s*hand*.85
    const offsetX = lateral
    preparedX = lateral
    preparedY = p.arm?.center.y ?? 1.42
    const offsetZ = clamp(p.arm?.center.z ?? .42, -.35, 1.25)
    // Prepare for travel through the ball; the feet do not follow a swinging wrist.
    const overhead = !serveInFlight && (p.arm?.center.y ?? 0) > 1.90 && pos.y > 1 && velocity.y > 4
    const height = overhead ? clamp(preparedY, 1.94, 2.22) : 1.42
    intercept = null
    for (let i = 1; i <= 192; i++) {
      fly(probe, 1 / 60, false)
      const v = probe.position
      if (v.y <= ballRadius && probe.velocity.y < 0) {
        if (bounced) break
        bounced = true
        bounce(probe)
      }
      if (s*v.z < 1 || v.y < .57 || v.y > 2.25 || (serveInFlight && !bounced)) continue
      const x = clamp(v.x-offsetX,-runout,runout), z = v.z+s*offsetZ
      const time = i / 60
      const travel = Math.hypot(x-p.x, z-p.z)
      const unreached = Math.hypot(Math.max(0, Math.abs(x-p.x)-6*time), Math.max(0, Math.abs(z-p.z)-5.7*time))
      const outside = Math.abs(v.x - (x + offsetX))
      // A baseline player prepares a groundstroke when both contacts are
      // playable. A net player can cut it off early, including in doubles.
      const volleyCost = !bounced && !overhead && Math.abs(p.z) > serviceLine ? 1.25 : 0
      const cost = Math.abs(v.y-height)*2.1 + travel*.12 + unreached*2.6 + outside*2.6 + volleyCost
      if (cost < best) {
        best = cost
        intercept = new Vector3(x, v.y, z)
      }
    }
  }

  function strike(player: number, command: Action, contact?: { shot: PhysicalShot; hit: StringContact; assisted: boolean }) {
    const serving = phase === 'ready' || phase === 'toss'
    const s = signOf(sideOf(player)), forward = -s
    const shot = contact?.shot
    const power = shot?.power ?? clamp(command.power, 0, 1)
    const aim = shot?.aim ?? clamp(command.aim, -1, 1)
    const brush = shot?.brush ?? clamp(command.spin, -1, 1)
    const volley = !serving && bounces === 0
    const timing = serving ? 0 : clamp(((avatars[player].z-pos.z)*s - .85) / 2.0, -1, 1)
    const clean = 1 - Math.abs(timing)
    const backhand = shot?.backhand ?? command.kind === 'backhand'
    const kind = shot?.kind ?? (serving ? 'serve' : volley ? 'volley' : backhand ? 'backhand' : 'forehand')
    const incoming = xyz(velocity)
    let targetX: number, targetZ: number
    if (shot) {
      const target = launchMeasuredShot(ball, shot, forward, width, Math.sign(avatars[player].x))
      targetX = target.x
      targetZ = target.z
    } else {
      if (serving) {
        pos.set(avatars[player].x, 2.58, avatars[player].z)
        targetX = -Math.sign(avatars[player].x)*2.1 + aim*2.45
        targetZ = forward*(2.4 + power*3.9)
      } else {
        const pull = timing * (backhand ? 1 : -1) * s
        targetX = aim*(width-.32) + pull*(1.14+power*1.24)
        targetZ = forward*(volley ? 3.4+power*7.4 : 5.2+power*7)*(.73+clean*.27)
      }
      const distance = Math.hypot(targetX-pos.x, targetZ-pos.z)
      const pace = serving ? 13+power*8 : (10+12*power)*(.73+.27*clean)
      ball.spin.set(forward*brush*110, command.spin*forward*32, forward*brush*aim*26)
      const duration = Math.max(volley ? .59 : .71, distance / pace)
      const spinX=ball.spin.x
      if (!serving) ball.spin.x *= 1-clamp((power-.75)*4,0,1)
      aimFlight(ball, new Vector3(targetX, ballRadius, targetZ), duration)
      ball.spin.x=spinX
    }
    nearestMiss = undefined
    if (!serving && contact) lastMiss = undefined
    flightAge = 0
    expectedX = targetX
    hitter = player
    bounces = 0
    netTouch = false
    lastNetHit = -Infinity
    serveInFlight = serving
    if (!serving) receiver = nearestSlot(nextSide(), targetX, targetZ)
    stride[player].x = stride[player].z = 0
    nextPreparationCheck = clock + 125
    findIntercept()
    phase = 'flight'
    pending = null
    if (!shot) { avatars[player].action = kind; avatars[player].flash = .4 }
    cue = strokeNames[kind]
    if (!serving && human(player) && Math.abs(timing) > .49 && !shot)
      cue = timing > 0 ? text(cue.es+' · Temprano', cue.en+' · Early') : text(cue.es+' · Tarde', cue.en+' · Late')
    if (shot?.kind === 'volley')
      cue = shot.backhand ? text('Volea de revés','Backhand volley') : text('Volea de derecha','Forehand volley')
    if (shot?.lobStyle)
      cue = shot.lobStyle === 'attacking' ? text('Globo ofensivo','Attacking lob') : text('Globo defensivo','Defensive lob')
    impact = { position: xyz(contact?.hit.point ?? pos), player, kind, incoming, outgoing: xyz(velocity),
      ...(contact && {assisted: contact.assisted, normal: xyz(contact.hit.normal), racketVelocity: xyz(contact.hit.velocity),
        backhand: contact.shot.backhand, lobStyle: contact.shot.lobStyle}) }
    trail = [xyz(pos)]
    trailTime = 0
    enqueue({kind:'live'})
    effect('strings',velocity.length(),contact?.hit.point ?? pos,kind === 'drop' ? .24 : volley ? .70 : 1)
    if (kind === 'smash' || velocity.length()>25) surpriseUntil = tickTime+425
    emit('hit')
    if (!serving && human(player) && config.mode === 'training' && ++practice >= 8) {
      phase = 'finished'
      cue = text('Entrenamiento completado', 'Training complete')
      emit('win')
    }
  }

  function reachable(player: number) {
    if (sideOf(player) !== nextSide() || (serveInFlight && (player !== receiver || !bounces))) return false
    const p = avatars[player], facing = signOf(sideOf(player))
    return pos.z*facing >= 1 && pos.y >= .13 && pos.y <= 3 && Math.abs(pos.x-p.x) <= 1.95 && Math.abs(pos.z-p.z) <= 3.45
  }

  function swingCue(player: number) {
    const g = grips[player]
    if (!g.enabled) return reachable(player)
    const side = signOf(sideOf(player))
    if (!g.current || side*pos.z <= 0 || side*velocity.z <= 0 ||
        (serveInFlight && (player !== receiver || !bounces))) return false
    const center = g.current.center
    const eta = (center.z - pos.z) / velocity.z
    // Allow time to see the cue and perform a compact stroke. The trigger is
    // based on arrival at the measured racket, including its side and height.
    if (eta < -.044 || eta > .24) return false
    const t = Math.max(0, eta)
    const x = pos.x + velocity.x*t, y = pos.y + velocity.y*t - 4.905*t*t
    return Math.abs(x-center.x) < 1.02 && Math.abs(y-center.y) < 1.05 && y > ballRadius
  }

  function placeTossBall() {
    const p = avatars[hitter], grip = grips[hitter], facing = -signOf(sideOf(hitter))
    const hand = grip.pose?.hand ?? 'right'
    pos.set(p.x+(hand === 'right' ? -1 : 1)*facing*.47, 1.24, p.z+facing*.32)
  }

  function toss() {
    placeTossBall()
    phase = 'toss'
    timer = 0
    velocity.set(0, 5.2, 0)
    ball.spin.set(0, 0, 0)
    trail = [xyz(pos)]
    cue = text('Pelota al aire', 'Ball toss')
    enqueue({kind:'live'})
  }

  function act(player: number, command: Action) {
    if (player < 0 || !Number.isInteger(player) || player >= count || !human(player)) return
    if (command.kind === 'toss' || grips[player].enabled) {
      if (phase === 'ready' && player === hitter && (command.kind === 'toss' || command.kind === 'serve')) toss()
      return
    }
    if (phase === 'ready' && player === hitter) strike(player, command)
    else if (phase === 'flight' && sideOf(player) === nextSide()) {
      if (reachable(player)) strike(player, command)
      else pending = { player, command, time: config.mode === 'training' ? .27 : .18 }
    }
  }

  function track(player: number, pose: MotionPose | null, receivedMs: number) {
    if (!Number.isInteger(player) || player < 0 || player >= count || !human(player)) return
    const g = grips[player]
    if (pose) {
      const state = g.timeline.push(pose, receivedMs)
      if (state === 'ignored') return
      if (state === 'reset') g.stroke.clear()
      g.stroke.push(pose)
      g.enabled = true
      if (pending?.player === player) pending = null
      if (state !== 'reset') return
    } else {
      g.timeline.clear()
      g.stroke.clear()
      g.enabled = false
      avatars[player].arm = undefined
    }
    g.previous = g.current = g.pose = g.restingY = undefined
  }

  function updateGrips(now: number) {
    for (let i = 0; i < count; i++) {
      const g = grips[i]
      if (!g.enabled) continue
      const pose = g.timeline.sample(now, false)
      g.previous = g.current
      g.pose = pose ?? undefined
      if (!pose) { g.current = undefined; g.restingY = undefined; avatars[i].arm = undefined; continue }
      const p = avatars[i]
      p.arm = fuseArm(solveArm(pose, TENNIS_RACKET, i===hitter && (phase==='ready'||phase==='toss')),config.body?.get(i),.40,[.338,.306])
      g.current = worldRacket(p.arm, p, p.yaw!)
      if (g.previous && now>swingAt[i]+215 && (phase === 'ready' || phase === 'toss' || phase === 'flight')) {
        const speed = g.previous.rotation.angleTo(g.current.rotation)*120
        if (speed>3.1 && !swinging[i]) {
          effect('swing',speed,g.current.center)
          swingAt[i] = now
          swinging[i] = true
        } else if (speed<1.6) swinging[i] = false
      }
    }
  }

  function ground() {
    function markBounce(kind: NonNullable<TennisPresentation['bounceCall']>['kind']) {
      bounceCall = { kind, at: {x:pos.x, y:0, z:pos.z} }
      courtBounce()
    }
    const localZ = pos.z*signOf(nextSide())
    if (netTouch && bounces===0 && localZ<=0) {
      courtBounce()
      looseBall = true
      if (serveInFlight) fault()
      else point(nextSide(),text('Red','Net'),'net')
      return
    }
    if (bounces === 0) {
      if (serveInFlight) {
        const boxSign = signOf(sideOf(hitter)) * (score.pointNumber % 2 === 0 ? 1 : -1)
        const service = firstServeBounce(pos.x,localZ,boxSign,netTouch)
        if (service === 'fault') { markBounce('out'); fault(); return }
        if (service === 'let') {
          courtBounce()
          looseBall = true
          phase = 'between'
          cue = text('Let · Repite el saque', 'Let · Serve again')
          timer = 1
          say('let')
          return
        }
      } else if (localZ <= 0 || localZ > halfLength+.033 || Math.abs(pos.x) > width+.033) {
        markBounce('out')
        point(nextSide(), text('Fuera', 'Out'),'out')
        return
      }
    } else {
      markBounce('doubleBounce')
      point(sideOf(hitter), text('Segundo bote', 'Double bounce'))
      return
    }
    bounces++
    flightAge = 0
    courtBounce()
  }

  function positionPlayers(dt: number) {
    const side = nextSide(), s = signOf(side)
    const receiverArm = avatars[receiver].arm
    if (human(receiver) && receiverArm && intercept && clock >= nextPreparationCheck) {
      nextPreparationCheck = clock + 100
      const secondsLeft = (intercept.z - pos.z) / velocity.z
      const changedSide = Math.abs(-s*receiverArm.center.x - preparedX) > .45
      const raised = receiverArm.center.y > 1.9 && preparedY <= 1.9
      if (secondsLeft > .38 && (changedSide || raised)) findIntercept()
    }
    avatars.forEach((p, i) => {
      if (sideOf(i) !== side) return
      const closest = i === receiver
      let x = closest ? (bounces ? pos.x : expectedX) : -expectedX*.45
      let z = s*(closest ? (serveInFlight ? 8.7 : count === 4 && Math.abs(p.z)<6 ? 4.3 : 9.6) : 4)
      let run = 3.4
      if (closest && grips[i].enabled && intercept) {
        x = intercept.x
        z = intercept.z
        run = 5.7
      }
      const limit = closest && grips[i].enabled ? runout : width + 1.5
      const dx = clamp(x,-limit,limit)-p.x, dz = z-p.z
      if (closest && grips[i].enabled) {
        const smooth = (delta: number, speed: number, maximum: number) => {
          const desired = Math.sign(delta)*Math.min(maximum, Math.sqrt(2*48*Math.abs(delta)))
          return speed + clamp(desired-speed,-48*dt,48*dt)
        }
        const v = stride[i]
        v.x = smooth(dx,v.x,6)
        v.z = smooth(dz,v.z,run)
        p.x += v.x*dt
        p.z += v.z*dt
      } else {
        p.x += clamp(dx,-6*dt,6*dt)
        p.z += clamp(dz,-run*dt,run*dt)
      }
    })
  }

  const from = new Vector3(), to = new Vector3()
  function deflectNet(contact: NetContact, dt: number, now: number) {
    pos.set(contact.x,contact.y+contact.ny*.002,contact.z+contact.nz*.002)
    const speed = reboundFromNet(velocity,ball.spin,contact)
    effect(contact.surface,speed)
    netTouch = true
    lastNetHit = now
    netRipple = {x:contact.x,y:contact.y,strength:Math.min(1,.17+speed/18),direction:Math.sign(-contact.nz)||1}
    fly(ball,dt*(1-contact.fraction),false)
    if (!serveInFlight && velocity.z*signOf(nextSide())>.25) {
      expectedX = pos.x+velocity.x*.42
      receiver = nearestSlot(nextSide(),expectedX,pos.z+velocity.z*.42)
      nextPreparationCheck = now+125
      findIntercept()
    }
  }
  function trackedContact(dt: number, before: number, now: number, start = 0) {
    const serving = phase === 'toss'
    let best: { player: number; contact: StringContact; assisted: boolean } | undefined
    for (let i = 0; i < count; i++) {
      const g = grips[i]
      if (!g.pose || !g.previous || !g.current) continue
      const side = signOf(sideOf(i)), forward = -side
      if (serving ? (i !== hitter || timer < .13) :
        (sideOf(i) !== nextSide() || side*to.z <= 0 || (serveInFlight && (i !== receiver || !bounces)))) continue
      const previous = start ? {
        center: g.previous.center.clone().lerp(g.current.center, start),
        rotation: g.previous.rotation.clone().slerp(g.current.rotation, start),
      } : g.previous
      // Broad-phase guard covers string radius, ball, assistance and the entire local sweep.
      const distance = to.distanceTo(g.current.center)
      const close = distance < 1.9 + from.distanceTo(to) + previous.center.distanceTo(g.current.center)
      // A receiver who swung well outside lateral reach should still see the
      // separation when the ball passed. Only the near pair needs a swept test.
      if (!serving && !close && (i !== receiver || Math.abs(to.z-g.current.center.z) > .85)) continue
      const exact = (serving || close) ? sweepStrings(from, to, previous, g.current, dt) : null
      const assisted = !exact || exact.fraction > before
      const hit = assisted ? (serving
        ? timer > .25 && sweepStrings(from, to, previous, g.current, dt, .078)
        : close && assistedSweep(from, to, previous, g.current, dt, before, side, flightAge)) : exact
      if (!serving && i === receiver && distance < (nearestMiss?.gap ?? Infinity) + .55) {
        const strings = closestOnStrings(to, g.current)
        const gap = Math.max(0, strings.distanceTo(to) - ballRadius)
        if (!nearestMiss || gap < nearestMiss.gap) {
          nearestMiss = {player:i, ball:xyz(to), strings:xyz(strings), gap,
            reason: hit ? 'motion' : (side*(to.z-g.current.center.z) > .25 ? 'late' : 'reach')}
        }
      }
      if (!hit) continue
      // Sender-time velocity is independent of 30/60/120 Hz display cadence. Calculate it
      // in the athlete's frame first: assisted footsteps cannot count as a player's swing.
      const earlier = g.timeline.sample(now - 33, false)
      const seconds = earlier ? (g.pose.time - earlier.time) / 1000 : 0
      if (!earlier || seconds <= .004 || seconds >= .081) continue
      const old = worldRacket(solveArm(earlier, TENNIS_RACKET, serving), avatars[i], avatars[i].yaw!)
      const was = hit.string.clone().applyQuaternion(old.rotation).add(old.center)
      // Camera translation is position assistance, never a source of impact energy.
      const measured=config.body?.get(i)?worldRacket(solveArm(g.pose,TENNIS_RACKET,serving),avatars[i],avatars[i].yaw!):g.current
      hit.velocity.copy(hit.string).applyQuaternion(measured.rotation).add(measured.center).sub(was).divideScalar(seconds)
      if (serving && (now-lastOverheadPreparation > 950 || hit.point.y < 1.99 || hit.velocity.z*forward < .25)) continue
      if (serving ? hit.velocity.length() < .72 : !playingStroke(hit.velocity, seconds, hit.normal, forward, assisted)) continue
      if (!serving && g.stroke.oscillating(g.pose.time)) continue
      if (best && (best.assisted !== assisted ? !best.assisted : best.contact.fraction <= hit.fraction)) continue
      best = { player: i, contact: hit, assisted }
    }
    if (!best) return false
    const { player, contact, assisted } = best
    pos.lerpVectors(from, to, contact.fraction)
    const hand = grips[player].pose!.hand
    const shot = readStroke(contact, ball, avatars[player], hand, -signOf(sideOf(player)), serving, !bounces, grips[player].pose, pos)
    strike(player, { kind: shot.kind, aim: shot.aim, power: shot.power, spin: shot.brush }, { shot, hit: contact, assisted })
    if (phase === 'flight') fly(ball, dt*(1-contact.fraction))
    return true
  }

  function tick(dt: number, now: number) {
    tickTime = now
    for (let i=0; i<count; i++) {
      if (human(i)) continue
      // The AI enters the same timed pose buffer as a handset. It cannot
      // request a shot or supply a ball trajectory.
      const grip = grips[i]
      grip.enabled = true
      const pose = robotPose(robotPlans[i],now)
      if (grip.timeline.push(pose,now) === 'reset') grip.stroke.clear()
      grip.stroke.push(pose)
    }
    avatars.forEach(p => { if ((p.flash -= dt) <= 0) p.action = undefined })
    if (phase === 'flight') { flightAge += dt; positionPlayers(dt) }
    updateGrips(now)
    if (phase === 'ready' || phase === 'toss') {
      const arm = avatars[hitter].arm
      if (arm && arm.center.y > 1.82 && arm.center.z < .22) lastOverheadPreparation = now
    }
    if (phase === 'finished') return
    if (phase === 'between') {
      if (bounceCall || looseBall) {
        fly(ball,dt)
        stadiumBounce()
        if (pos.y <= ballRadius && velocity.y < 0) {
          courtBounce()
          if (Math.abs(velocity.y) < .24) {
            velocity.y = 0
            velocity.x *= .90
            velocity.z *= .90
          }
        }
      }
      if ((timer -= dt) <= 0) {
        if (score.winner === null) ready()
        else {
          bounceCall = undefined
          phase = 'finished'
          cue = text('Set para ' + teamName(score.winner), 'Set to ' + teamName(score.winner))
          announceResult(score.winner)
          emit('win')
        }
      }
      return
    }
    resetFade = Math.max(0,resetFade-dt)
    if (phase === 'ready') {
      timer += dt
      const g = grips[hitter]
      if (human(hitter) && g.pose && g.current) {
        placeTossBall()
        const y = g.current.center.y
        g.restingY = Math.min(g.restingY ?? y, y)
        if (g.previous && timer > .16 && y > g.restingY+.11 && (y-g.previous.center.y)/dt > .55) toss()
      }
      if (!human(hitter) && timer >= .85) {
        robotPlans[hitter] = {kind:'serve',aim:scatter()*3,impactAt:now+510}
        toss()
      }
      return
    }

    from.copy(pos)
    fly(ball, dt)
    to.copy(pos)
    trailTime += dt
    if (trailTime >= 1/30) {
      trail.push(xyz(pos)); if (trail.length > 78) trail.shift()
      trailTime -= 1/30
    }
    if (phase === 'toss') {
      timer += dt
      if (trackedContact(dt, 1, now)) return
      if (velocity.y < 0 && pos.y <= .95) ready()
      return
    }
    const floorT = velocity.y < 0 && pos.y <= ballRadius ? clamp((from.y-ballRadius)/(from.y-pos.y),0,1) : Infinity
    const net = now-lastNetHit>55 ? sweepTennisNet(from,to,ballRadius) : undefined
    const collisionT = Math.min(floorT,net?.fraction ?? Infinity)
    if (trackedContact(dt,collisionT,now)) return
    if (net && net.fraction<floorT) {
      deflectNet(net,dt,now)
      return
    }
    if (floorT>1 && stadiumBounce()) {
      looseBall = true
      if (serveInFlight && !bounces) fault()
      else if (bounces) point(sideOf(hitter),text('Barrera','Barrier'))
      else point(nextSide(),text('Fuera','Out'),'out')
      return
    }
    if (floorT <= 1) {
      pos.lerpVectors(from, to, floorT)
      ground()
      if (phase !== 'flight') return
      const remaining = dt*(1-floorT)
      if (remaining > .000001) {
        from.copy(pos)
        fly(ball, remaining)
        to.copy(pos)
        const netAfterBounce = now-lastNetHit>55 ? sweepTennisNet(from,to,ballRadius) : undefined
        if (trackedContact(remaining,netAfterBounce?.fraction ?? 1,now,floorT)) return
        if (netAfterBounce) deflectNet(netAfterBounce,remaining,now)
      }
    }
    if (pending) {
      pending.time -= dt
      if (reachable(pending.player)) { strike(pending.player,pending.command); return }
      if (pending.time <= 0) pending = null
    }

  }

  ready()
  say('start')
  return {
    step(dt, nowMs) {
      const seconds = clamp(dt,0,.25)
      clock = nowMs ?? clock + seconds*1000
      accumulator += seconds
      while (accumulator >= fixedStep) {
        accumulator -= fixedStep
        tick(fixedStep,clock-accumulator*1000)
      }
    }, act, track,
    drainTennisEvents() {
      const events = audio
      audio = []
      return events
    },
    frame() {
      const active = phase === 'ready' || phase === 'toss' ? hitter : receiver
      const nearBall = phase === 'flight' && swingCue(receiver)
      const status = nearBall && human(receiver) ? text('¡Golpea ahora!', 'Swing now!') : cue
      const hint = phase === 'ready' ? (grips[hitter].enabled
        ? text('Levanta la raqueta o pulsa Lanzar pelota. Golpea la pelota en el aire.', 'Raise the racket or tap Toss ball. Swing at the ball in the air.')
        : text(name(hitter)+' al saque · Apunta en diagonal',name(hitter)+' to serve · Aim diagonally')) :
        phase === 'toss' ? text('Golpea la pelota en el aire', 'Meet the ball in the air') :
        phase === 'flight' ? text('Devuelve la pelota delante del cuerpo, antes del segundo bote','Return the ball in front of your body, before the second bounce') :
        phase === 'finished' ? text('Partida terminada','Match complete') : text('Próximo servicio en un momento','Next serve in a moment')
      const controllers: TennisTelemetry['controllers'] = []
      // Rendering may predict a few milliseconds. Only measured poses reach sweepStrings.
      const players = avatars.map(({ flash: _flash, ...p }, player) => {
        const g = grips[player], pose = g.enabled ? g.timeline.sample(clock) : null
        p.faceKey = name(player)
        p.body=config.body?.get(player)
        p.expression = phase === 'finished' && score.winner !== null
          ? (sideOf(player) === score.winner ? 'celebrate' : 'defeat')
          : pointWinner !== undefined ? (sideOf(player) === pointWinner ? 'happy' : 'frustrated')
            : phase === 'flight' && player === receiver && tickTime<surpriseUntil ? 'surprised'
              : phase === 'flight' || phase === 'toss' ? 'focus' : 'ready'
        if (!pose) { p.arm = undefined; return p }
        // The measured arm is already solved if there was no prediction on this frame.
        p.arm = pose === g.pose && p.arm ? p.arm : fuseArm(solveArm(pose, TENNIS_RACKET, player===hitter && (phase==='ready'||phase==='toss')),p.body,.40,[.338,.306])
        if (human(player)) controllers.push({ player, pose, racket: p.arm.rotation })
        return p
      })
      const {x,y,z,w} = ball.rotation
      const frame: GameFrame = {
        entities:[...players,{id:'ball',kind:'ball',...xyz(pos),rotation:{x,y,z,w}}],
        scores:([0,1] as Side[]).map(side=>({label:teamName(side),value:score.games[side]+' · '+score.label(side)})),
        activePlayer:human(active)?active:-1, status,hint,finished:phase==='finished',event,
        tennis:{ presentation: {
            inPlay: phase === 'flight',
            bounceCall,
            targetGames: score.target,
            winner: score.winner ?? undefined,
            resetFade: bounceCall && score.winner === null
              ? clamp(1-timer/resetFadeSeconds,0,1) : resetFade/resetFadeSeconds,
            sides: ([0,1] as Side[]).map(side => ({
              players: (count === 4 ? [side, side+2] : [side]).map(slot => ({name:name(slot),color:avatars[slot].color!,character:avatars[slot].character})),
              points: score.label(side), games: score.games[side],
            })),
          }, ballVelocity:xyz(velocity), ballSpin:xyz(ball.spin), impact, trail:trail.slice(), controllers,
          netRipple: netRipple && clock-lastNetHit<480 ? {...netRipple,age:(clock-lastNetHit)/1000} : undefined,
          collision:{ ballRadius, miss:lastMiss, rackets:grips.flatMap((g,player) => {
            if (!g.current) return []
            const {x,y,z,w} = g.current.rotation
            const returning = phase === 'flight' && sideOf(player) === nextSide() && (!serveInFlight || (receiver === player && bounces > 0))
            return [{player, center:xyz(g.current.center), rotation:{x,y,z,w}, radiusX:TENNIS_RACKET.radiusX,
              radiusY:TENNIS_RACKET.radiusY, margin:returning ? rallyMargin : 0}]
          }) } }
      }
      if (config.mode === 'training') frame.scores.push({label:'🎯',value:practice+'/8'})
      if (score.winner !== null) frame.winner = config.players.findIndex((_,i)=>sideOf(i)===score.winner)
      else if(frame.finished) frame.winner = hitter
      return frame
    }
  }
}
