import { Vector3 } from 'three'
import type { Action, Entity, GameConfig, GameEngine, GameFrame, LocalText } from '../core/types'
import { solveArm } from '../motion/arm'
import { PoseTimeline } from '../motion/timeline'
import type { MotionPose, TennisTelemetry, Vec3 } from '../motion/types'
import { opposite, TennisScore, type Side } from './tennisScore'
import { aimFlight, ballRadius, bounce, fly, makeBall, readStroke, sweepStrings, worldRacket, xyz,
  type PhysicalShot, type RacketFrame, type StringContact, type StrokeKind } from './tennisPhysics'

const halfLength = 11.885, serviceLine = 6.4, fixedStep = 1 / 120
const text = (es: string, en: string): LocalText => ({ es, en })
const clamp = (n: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, n))
const sideOf = (slot: number) => (slot % 2) as Side
const signOf = (side: Side) => side === 0 ? 1 : -1
type Avatar = Entity & { flash: number }
type Phase = 'ready' | 'toss' | 'flight' | 'between' | 'finished'
type Grip = { timeline: PoseTimeline; enabled: boolean; previous?: RacketFrame; current?: RacketFrame;
  pose?: MotionPose; restingY?: number; footVelocity: Vector3 }
const strokeNames: Record<StrokeKind, LocalText> = {
  serve: text('Saque', 'Serve'), volley: text('Volea', 'Volley'), forehand: text('Derecha', 'Forehand'),
  backhand: text('Revés', 'Backhand'), lob: text('Globo', 'Lob'), topspin: text('Liftado', 'Topspin'), slice: text('Cortado', 'Slice'),
}

export function createGame(config: GameConfig): GameEngine {
  const count = config.doubles || config.players.length > 2 ? 4 : 2
  const width = count === 4 ? 5.485 : 4.115
  const score = new TennisScore()
  const colors = ['#d3fa5c', '#ff8152', '#4ad5bc', '#efbe69']
  const avatars: Avatar[] = Array.from({ length: count }, (_, n) => ({
    id: 'p' + n, kind: 'player', x: 0, y: 0, z: 0, yaw: sideOf(n) ? 0 : Math.PI,
    color: config.players[n]?.color || colors[n], flash: 0
  }))
  const grips: Grip[] = avatars.map(() => ({ timeline: new PoseTimeline(), enabled: false, footVelocity: new Vector3() }))
  const name = (slot: number) => config.players[slot]?.name ?? 'CPU ' + String(slot + 1)
  const teamName = (side: Side) => count === 2 ? name(side) : name(side) + ' / ' + name(side + 2)
  const human = (slot: number) => Boolean(config.players[slot])
  const ball = makeBall(), pos = ball.position, velocity = ball.velocity
  let phase: Phase = 'ready', hitter = 0, receiver = 1, faults = 0, bounces = 0
  let serveInFlight = false, netTouch = false, timer = 0, accumulator = 0, clock = 0, practice = 0
  let expectedX = 0, cpuWillSwing = true, cue = text('Primer servicio', 'First serve')
  let pending: { player: number; command: Action; time: number } | null = null
  let event: GameFrame['event'], impact: TennisTelemetry['impact']
  let trail: Vec3[] = [], trailTime = 0
  let intercept: Vector3 | null = null, contactOffsetX = 0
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
      const serverTeam = sideOf(i) === sideOf(hitter)
      const deep = i === hitter || i === receiver
      p.x = deep ? (serverTeam ? boxSign * 2.5 : -boxSign * 2.6) : (serverTeam ? -boxSign : boxSign) * 2.1
      p.z = signOf(sideOf(i)) * (deep ? halfLength + (i === hitter ? 0.4 : 0.65) : 3.8)
      grips[i].previous = grips[i].current = undefined
      grips[i].restingY = undefined
    })
    pos.set(avatars[hitter].x, 1.4, avatars[hitter].z - s * .25)
    velocity.set(0, 0, 0)
    ball.spin.set(0, 0, 0)
    trail = []
    intercept = null
    cue = faults === 0 ? text('Primer servicio', 'First serve') : text('Segundo servicio', 'Second serve')
  }

  function point(side: Side, reason: LocalText) {
    score.award(side)
    faults = 0
    pending = null
    velocity.set(0, 0, 0)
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
    if (faults === 1) { point(nextSide(), text('Doble falta', 'Double fault')); return }
    faults++
    phase = 'between'
    cue = text('Falta de servicio', 'Service fault')
    timer = 1.1
    pending = null
    velocity.set(0, 0, 0)
    emit('miss')
  }

  function nearestSlot(side: Side, x: number, z: number) {
    if (count === 2) return side
    const cost = (i: number) => Math.abs(avatars[i].x - x) + Math.abs(avatars[i].z - z) * .32
    return cost(side) < cost(side + 2) ? side : side + 2
  }

  // Pick a playable waist-to-chest-high intercept along the actual trajectory. The feet move
  // toward a fixed location for this shot: turning the wrist never drags the ball or the feet.
  function findIntercept() {
    const probe = makeBall(), p = avatars[receiver], s = signOf(nextSide())
    probe.position.copy(pos); probe.velocity.copy(velocity); probe.spin.copy(ball.spin)
    let bounced = false, best = Infinity
    intercept = null
    for (let i = 1; i <= 105; i++) {
      fly(probe, 1 / 36, false)
      const v = probe.position
      if (v.y <= ballRadius && probe.velocity.y < 0) {
        if (bounced) break
        bounced = true
        bounce(probe)
      }
      if (s*v.z < 1 || v.y < .57 || v.y > 2.15 || (serveInFlight && !bounced)) continue
      const time = i / 36
      const travel = Math.hypot(v.x-p.x, v.z-p.z)
      const score = Math.abs(v.y-1.42)*2.1 + travel*.12 + Math.max(0, travel-5.8*time)*2.6
      if (score < best) { best = score; intercept = v.clone() }
    }
    if (intercept) {
      const grip = grips[receiver], dominant = s * (grip.pose?.hand === 'left' ? -1 : 1)
      // A ball heading across the body invites a backhand. A player already holding the
      // racket across the chest can also choose that side on a ball near the middle.
      const across = (intercept.x-p.x)*dominant < -1.35 || (p.arm && -s*p.arm.center.x*dominant < -.16)
      contactOffsetX = dominant * (across ? -.48 : .78)
    }
  }

  function strike(player: number, command: Action, contact?: { shot: PhysicalShot; point: Vector3 }) {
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
    let targetX: number, targetZ: number
    if (serving) {
      if (!shot) pos.set(avatars[player].x, 2.58, avatars[player].z)
      const boxSign = Math.sign(avatars[player].x)
      targetX = -boxSign*2.1 + aim*2.45
      targetZ = forward*(2.4 + power*3.9)
    } else {
      const pull = timing * (backhand ? 1 : -1) * s
      targetX = aim*(width-.32) + (shot ? 0 : pull*(1.14+power*1.24))
      targetZ = forward*(volley ? 3.4+power*7.4 : 5.2+power*7)*(shot ? .96 : .73+clean*.27)
    }
    const distance = Math.hypot(targetX-pos.x, targetZ-pos.z)
    const pace = serving ? 13+power*8 : (10+12*power)*(shot ? 1 : .73+.27*clean)
    let duration = Math.max(volley ? .59 : .71, distance / pace)
    if (shot) duration *= 1 + clamp(shot.openness, -.65, .70)*.24
    if (kind === 'lob') duration = Math.max(1.75, duration*1.45)
    // Keep an ordinary, clean swing playable. A poor face angle can still miss the box.
    if (serving && shot) duration = Math.max(1.12, duration)
    ball.spin.set(forward*brush*110, shot ? shot.sideSpin*92 : command.spin*forward*32,
      forward*brush*aim*26)
    aimFlight(ball, new Vector3(targetX, ballRadius, targetZ), duration)
    expectedX = targetX
    hitter = player
    bounces = 0
    netTouch = false
    serveInFlight = serving
    if (!serving) receiver = nearestSlot(nextSide(), targetX, targetZ)
    findIntercept()
    phase = 'flight'
    pending = null
    const missChance = { easy: .27, normal: .14, hard: .055 }[config.difficulty]
    cpuWillSwing = config.mode === 'training' || Math.random() >= missChance*(.65+power*.6)
    if (!shot) { avatars[player].action = kind; avatars[player].flash = .4 }
    cue = strokeNames[kind]
    if (!serving && human(player) && Math.abs(timing) > .49 && !shot)
      cue = timing > 0 ? text(cue.es+' · Temprano', cue.en+' · Early') : text(cue.es+' · Tarde', cue.en+' · Late')
    impact = { position: xyz(contact?.point ?? pos), player, kind }
    trail = [xyz(pos)]
    trailTime = 0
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

  function placeTossBall() {
    const p = avatars[hitter], grip = grips[hitter], facing = -signOf(sideOf(hitter))
    const hand = grip.pose?.hand ?? 'right'
    pos.set(p.x+(hand === 'right' ? -1 : 1)*facing*.78, 1.14, p.z+facing*.36)
  }

  function toss() {
    placeTossBall()
    phase = 'toss'
    timer = 0
    velocity.set(0, 4.38, 0)
    ball.spin.set(0, 0, 0)
    trail = [xyz(pos)]
    cue = text('Pelota al aire', 'Ball toss')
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
      g.enabled = true
      if (pending?.player === player) pending = null
      if (state !== 'reset') return
    } else {
      g.timeline.clear()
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
      p.arm = solveArm(pose)
      g.current = worldRacket(p.arm, p, p.yaw!)
    }
  }

  function ground() {
    const localZ = pos.z*signOf(nextSide())
    if (bounces === 0) {
      if (serveInFlight) {
        const boxSign = signOf(sideOf(hitter)) * (score.pointNumber % 2 === 0 ? 1 : -1)
        if (localZ <= 0 || localZ > serviceLine+.033 || Math.abs(pos.x) > 4.148 || pos.x*boxSign > .033) { fault(); return }
        if (netTouch) {
          phase = 'between'
          cue = text('Let · Repite el saque', 'Let · Serve again')
          timer = 1
          return
        }
      } else if (localZ <= 0 || localZ > halfLength+.033 || Math.abs(pos.x) > width+.033) {
        point(nextSide(), text('Fuera', 'Out'))
        return
      }
    } else { point(sideOf(hitter), text('Segundo bote', 'Double bounce')); return }
    bounces++
    bounce(ball)
  }

  function positionPlayers(dt: number) {
    const side = nextSide(), s = signOf(side)
    avatars.forEach((p, i) => {
      if (sideOf(i) !== side) return
      const closest = i === receiver
      let x = closest ? (bounces ? pos.x : expectedX) : -expectedX*.45
      let z = s*(closest ? (serveInFlight ? 8.7 : count === 4 && Math.abs(p.z)<6 ? 4.3 : 9.6) : 4)
      let run = 3.4
      if (closest && grips[i].enabled && intercept) {
        x = intercept.x - contactOffsetX
        z = intercept.z + s*.42
        run = 5.7
      }
      const dx = clamp(clamp(x,-width-1.5,width+1.5)-p.x,-6*dt,6*dt)
      const dz = clamp(z-p.z,-run*dt,run*dt)
      p.x += dx
      p.z += dz
      grips[i].footVelocity.set(dx/dt, 0, dz/dt)
    })
  }

  const from = new Vector3(), to = new Vector3()
  function trackedContact(dt: number, before: number, now: number, start = 0) {
    const serving = phase === 'toss'
    let best: { player: number; contact: StringContact } | undefined
    for (let i = 0; i < count; i++) {
      const g = grips[i]
      if (!g.pose || !g.previous || !g.current) continue
      if (serving ? (i !== hitter || timer < .13) :
        (sideOf(i) !== nextSide() || (serveInFlight && (i !== receiver || !bounces)))) continue
      const previous = start ? {
        center: g.previous.center.clone().lerp(g.current.center, start),
        rotation: g.previous.rotation.clone().slerp(g.current.rotation, start),
      } : g.previous
      const c = sweepStrings(from, to, previous, g.current, dt)
      if (!c || c.fraction > before || (best && c.fraction >= best.contact.fraction)) continue
      // A held 30 Hz sample can advance several physics ticks at once on arrival.
      // Measure the speed of THIS string in sender time, independently of display cadence.
      const earlier = g.timeline.sample(now - 33, false)
      const seconds = earlier ? (g.pose.time - earlier.time) / 1000 : 0
      if (earlier && seconds > .004 && seconds < .081) {
        const previousGrip = worldRacket(solveArm(earlier), avatars[i], avatars[i].yaw!)
        const was = c.string.clone().applyQuaternion(previousGrip.rotation).add(previousGrip.center)
        c.velocity.copy(c.string).applyQuaternion(g.current.rotation).add(g.current.center)
          .sub(was).divideScalar(seconds).add(g.footVelocity)
      } else {
        c.velocity.copy(g.footVelocity)
      }
      if (serving && c.velocity.length() < .72) continue
      best = { player: i, contact: c }
    }
    if (!best) return false
    const { player, contact } = best
    pos.lerpVectors(from, to, contact.fraction)
    const hand = grips[player].pose!.hand
    const shot = readStroke(contact, ball, avatars[player], hand, -signOf(sideOf(player)), serving, !bounces)
    strike(player, { kind: shot.kind, aim: shot.aim, power: shot.power, spin: shot.brush }, { shot, point: contact.point })
    if (phase === 'flight') fly(ball, dt*(1-contact.fraction))
    return true
  }

  function tick(dt: number, now: number) {
    avatars.forEach(p => { if ((p.flash -= dt) <= 0) p.action = undefined })
    for (const g of grips) g.footVelocity.set(0,0,0)
    if (phase === 'flight') positionPlayers(dt)
    updateGrips(now)
    if (phase === 'finished') return
    if (phase === 'between') { if ((timer -= dt) <= 0) ready(); return }
    if (phase === 'ready') {
      timer += dt
      const g = grips[hitter]
      if (g.pose && g.current) {
        placeTossBall()
        const y = g.current.center.y
        g.restingY = Math.min(g.restingY ?? y, y)
        if (g.previous && timer > .16 && y > g.restingY+.11 && (y-g.previous.center.y)/dt > .55) toss()
      }
      if (!human(hitter) && timer >= 1.35)
        strike(hitter, { kind:'serve', power:.64+Math.random()*.2, aim:scatter()*.65, spin:scatter()*.22 })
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
    if (from.z*pos.z < 0) {
      const at = from.z/(from.z-pos.z)
      const x = from.x+(pos.x-from.x)*at, y = from.y+(pos.y-from.y)*at
      const netHeight = .914+.156*Math.abs(x)/(width+.91)
      if (Math.abs(x) <= width+.91 && y <= netHeight+ballRadius && at < floorT) {
        if (serveInFlight && y > netHeight+ballRadius-.09) { netTouch = true; velocity.z *= .76; velocity.y *= .72 }
        else { if (serveInFlight) fault(); else point(nextSide(),text('Red','Net')); return }
      }
    }
    if (trackedContact(dt, floorT, now)) return
    if (floorT <= 1) {
      pos.lerpVectors(from, to, floorT)
      ground()
      if (phase !== 'flight') return
      const remaining = dt*(1-floorT)
      if (remaining > .000001) {
        from.copy(pos)
        fly(ball, remaining)
        to.copy(pos)
        if (trackedContact(remaining, 1, now, floorT)) return
      }
    }
    if (pending) {
      pending.time -= dt
      if (reachable(pending.player)) { strike(pending.player,pending.command); return }
      if (pending.time <= 0) pending = null
    }
    if (!human(receiver) && cpuWillSwing && reachable(receiver) && (bounces || Math.abs(pos.z-avatars[receiver].z)<1.8)) {
      strike(receiver,{ kind:scatter()<0?'backhand':'forehand', power:.48+Math.random()*.43, aim:scatter()*.85, spin:scatter()*.6 })
    }
  }

  ready()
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
    frame() {
      const active = phase === 'ready' || phase === 'toss' ? hitter : receiver
      const nearBall = phase === 'flight' && reachable(receiver)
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
        if (!pose) { p.arm = undefined; return p }
        // The measured arm is already solved if there was no prediction on this frame.
        p.arm = pose === g.pose && p.arm ? p.arm : solveArm(pose)
        controllers.push({ player, pose, racket: p.arm.rotation })
        return p
      })
      const {x,y,z,w} = ball.rotation
      const frame: GameFrame = {
        entities:[...players,{id:'ball',kind:'ball',...xyz(pos),rotation:{x,y,z,w}}],
        scores:([0,1] as Side[]).map(side=>({label:teamName(side),value:score.games[side]+' · '+score.label(side)})),
        activePlayer:human(active)?active:-1, status,hint,finished:phase==='finished',event,
        tennis:{ ballVelocity:xyz(velocity), ballSpin:xyz(ball.spin), impact, trail:trail.slice(), controllers }
      }
      if (config.mode === 'training') frame.scores.push({label:'🎯',value:practice+'/8'})
      if (score.winner !== null) frame.winner = config.players.findIndex((_,i)=>sideOf(i)===score.winner)
      else if(frame.finished) frame.winner = hitter
      return frame
    }
  }
}
