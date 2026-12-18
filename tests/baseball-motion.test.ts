import { BaseballPresentation } from '../src/render/baseballPresentation'
import { baseballBaseRoute, baseballCenterFieldDepth, baseballFenceHalfWidth, baseballFenceZ, baseballMoundZ, baseballPitchDistance, baseballPitchScale, baseballPlateZ, isFairBaseballPosition } from '../src/core/baseballField'
import { Quaternion, Vector3 } from 'three'
import { describe, expect, it } from 'vitest'
import type { BaseballFrame, GameConfig, GameEngine } from '../src/core/types'
import type { MotionPose } from '../src/motion/types'
import { flatPhone, stringsToPhone } from '../src/motion/grip'
import { pitchDuration, baseballCatchable, baseballCatchOnSegment, baseballMagnusAcceleration, baseballReachedBase, baseballRunnerPosition, baseballRunnerTagged, baseballTagUpDestination, createGame } from '../src/games/baseball'

const config: GameConfig = {
  sport: 'baseball',
  mode: 'quick',
  difficulty: 'normal',
  doubles: false,
  players: [
    { id: 'batter', name: 'Batter', color: '#347c92' },
    { id: 'pitcher', name: 'Pitcher', color: '#bb654b' },
  ],
}
const dt = 1 / 120

function sample(time: number, hand: MotionPose['hand'], angle: number, angularSpeed = 0, tilt = 0): MotionPose {
  const q = new Quaternion().setFromAxisAngle(new Vector3(0, 1, 0), angle)
    .multiply(new Quaternion().setFromAxisAngle(new Vector3(1, 0, 0), tilt))
  return {
    q: { x: q.x, y: q.y, z: q.z, w: q.w },
    omega: { x: 0, y: angularSpeed, z: 0 },
    acceleration: { x: 0, y: 0, z: 0 },
    time,
    epoch: 1,
    hand,
  }
}

function runTimedSwing(variant: number, center = .885, afterContact?: (engine: GameEngine) => void, powerSwing=false) {
  const engine: GameEngine = createGame(config)
  let now = 0
  const hand: MotionPose['hand'] = variant % 2 ? 'left' : 'right'
  const pitchType = (['fastball', 'curve', 'screwball', 'splitter'] as const)[variant % 4]
  const aim = pitchType === 'curve' ? -.22 : pitchType === 'screwball' ? .22 : 0
  const tilt = pitchType === 'splitter' ? .50 : pitchType === 'curve' || pitchType === 'screwball' ? .16 : 0
  const post = (angle: number, omega = 0) => {
    now += dt * 1000
    engine.track!(0, sample(now, hand, angle, omega, tilt), now)
    engine.step(dt, now)
  }
  post(-.45)
  const before = engine.frame().entities.find(entity => entity.id === 'batter')?.baseballBat?.position
  post(.12)
  post(.62)
  const after = engine.frame().entities.find(entity => entity.id === 'batter')?.baseballBat?.position
  expect(before).toBeDefined()
  expect(after).toBeDefined()
  expect(Math.hypot(after!.x - before!.x, after!.y - before!.y, after!.z - before!.z)).toBeGreaterThan(.04)

  engine.act(1, { kind: pitchType, power: .55, aim, spin: 0 })
  engine.act(1, { kind: 'pitch', power: .55, aim, spin: 0 })
  if (powerSwing) engine.act(0,{kind:'power',power:.8,spin:((variant%11)-5)/5,aim:((variant%17)-8)/8,loft:((variant%19)-9)/9})
  const swingCenter = center + ((variant % 9) - 4) * .003
  const arc = .9 + (variant % 5) * .08
  let hit = false
  for (let frame = 0; frame < 180 && !hit; frame++) {
    const state = engine.frame()
    const pitchBall = state.entities.find(entity => entity.id === 'ball')!
    const progress = 1 + (pitchBall.z - baseballPlateZ) / baseballPitchDistance * baseballPitchScale
    const from = swingCenter - .075, to = swingCenter + .075
    const phase = progress <= from ? 0 : progress >= to ? 1 : (progress - from) / (to - from)
    const angle = -arc / 2 + arc * phase
    const speed = phase > 0 && phase < 1 ? arc / (.15 * 1.4) : 0
    post(angle, speed)
    hit = engine.frame().baseball?.phase === 'flight' && !!engine.frame().baseball?.contact
  }
  const result = engine.frame().baseball?.contact
  expect(engine.drainBaseballContacts?.()).toHaveLength(result ? 1 : 0)
  if (result) afterContact?.(engine)
  engine.dispose?.()
  return result
}

function runImperfectSwing(variant: number) {
  const engine = createGame(config)
  let now = 0
  const fixedDt = 1 / 120
  const hand: MotionPose['hand'] = variant % 2 ? 'left' : 'right'
  const pitchType = (['fastball', 'curve', 'screwball', 'splitter'] as const)[variant % 4]
  const aim = ((variant % 5) - 2) * .12
  const tilt = ((variant % 7) - 3) * .035
  const gripOffset = ((variant % 9) - 4) * .012
  const sampleEvery = [4, 2, 1][variant % 3]
  const latency = [0, 6, 12, 18][variant % 4]
  const send = (angle: number, omega: number, frame: number) => {
    now += fixedDt * 1000
    if (frame % sampleEvery !== 0 || frame % (sampleEvery * 13) === 0) return
    const noise = (((frame * 17 + variant * 13) % 11) - 5) * .004
    engine.track!(0, sample(Math.max(0, now - latency), hand, angle + gripOffset + noise, omega, tilt), now)
  }
  send(0, 0, 0)
  engine.step(fixedDt, now)
  engine.act(1, { kind: pitchType, power: .55, aim, spin: .2 })
  engine.act(1, { kind: 'pitch', power: .55, aim, spin: .2 })
  const pitchLength = pitchDuration(pitchType,.55)
  const center = 1 - (1 - .885) / baseballPitchScale + (variant % 5 - 2) * .004
  const duration = .13 + (variant % 3) * .015
  const arc = .88 + (variant % 5) * .04
  const start = pitchLength * center - duration * .5
  let result: BaseballFrame['contact']
  for (let frame = 0; frame < 180 && !result; frame++) {
    const elapsed = frame * fixedDt
    const phase = Math.max(0, Math.min(1, (elapsed - start) / duration))
    const angle = -arc * .5 + arc * phase
    const omega = phase > 0 && phase < 1 ? arc / duration : 0
    send(angle, omega, frame + 1)
    engine.step(fixedDt, now)
    result = engine.frame().baseball?.contact
  }
  const miss = engine.frame(true).baseball?.diagnostics?.lastMiss ?? (result ? 'contact' : 'unknown')
  engine.dispose?.()
  return { contact: result, miss }
}

describe('continuous baseball bat tracking', () => {
  it('keeps the ends of the outfield wall on both foul lines', () => {
    for (const x of [-baseballFenceHalfWidth, baseballFenceHalfWidth]) {
      const z=baseballFenceZ(x)
      expect(z).toBeCloseTo(baseballPlateZ-Math.abs(x))
      expect(isFairBaseballPosition(x,z)).toBe(true)
      expect(isFairBaseballPosition(x,z+.1)).toBe(false)
    }
    expect(baseballFenceZ(0)).toBeLessThan(baseballFenceZ(baseballFenceHalfWidth))
  })

  it('requires a new measured segment after controller reconnection before it can hit', () => {
    const engine = createGame(config)
    let now = 0
    engine.track!(0,sample(now,'left',-.7),now)
    engine.step(dt,now)
    engine.act(1,{kind:'fastball',power:.55,aim:0,spin:0})
    engine.act(1,{kind:'pitch',power:.55,aim:0,spin:0})
    for (let frame=0; frame<52; frame++) {
      now += dt*1000
      engine.step(dt,now)
    }
    engine.track!(0,null,now)
    now += dt*1000
    engine.track!(0,{...sample(now,'left',.4,28),epoch:2},now)
    engine.step(dt,now)
    expect(engine.frame().baseball?.phase).toBe('pitch')
    expect(engine.frame().baseball?.contact).toBeUndefined()
    expect(engine.frame(true).baseball?.diagnostics?.bat?.speed).toBe(0)
    expect(engine.drainBaseballContacts?.()).toHaveLength(0)
  })
  it('keeps Magnus force perpendicular to velocity and reverses it with spin', () => {
    const velocity = { x: 0, y: 0, z: 12 }
    const spin = { x: 0, y: 24, z: 0 }
    const force = baseballMagnusAcceleration(spin, velocity)
    const reversed = baseballMagnusAcceleration({ x: 0, y: -24, z: 0 }, velocity)
    const rotated = baseballMagnusAcceleration({ x: 0, y: 24, z: 0 }, { x: 12, y: 0, z: 0 })
    expect(force.x).toBeGreaterThan(0)
    expect(force.dot(new Vector3(velocity.x, velocity.y, velocity.z))).toBeCloseTo(0)
    expect(reversed.x).toBeCloseTo(-force.x)
    expect(rotated.z).toBeCloseTo(-force.x)
  })

  it('allows fielders to catch only a nearby airborne ball', () => {
    const defender = { x: 2, y: 0, z: -4 }
    expect(baseballCatchable({ x: 2.3, y: 1.18, z: -4.3 }, defender)).toBe(true)
    expect(baseballCatchable({ x: 2, y: 3, z: -4 }, defender)).toBe(true)
    expect(baseballCatchable({ x: 3, y: 1.18, z: -4 }, defender)).toBe(false)
    expect(baseballCatchable({ x: 2, y: 3.8, z: -4 }, defender)).toBe(false)
    expect(baseballCatchable({ x: 2, y: .2, z: -4 }, defender)).toBe(false)
    expect(baseballCatchOnSegment({ x: 1, y: 1.5, z: -4 }, { x: 3, y: 1.5, z: -4 }, defender)).toBe(true)
    expect(baseballCatchOnSegment({ x: 1, y: 4, z: -4 }, { x: 3, y: 4, z: -4 }, defender)).toBe(false)
  })

  it('uses the enlarged diamond, mound and outfield for game geometry', () => {
    const engine = createGame(config)
    const pitcher = engine.frame().entities.find(entity => entity.id === 'pitcher')!
    const paths = baseballBaseRoute.slice(1).map(([x, z], i) =>
      Math.hypot(x - baseballBaseRoute[i][0], z - baseballBaseRoute[i][1]))
    paths.forEach(path => expect(path).toBeCloseTo(19.80, 2))
    expect(baseballPlateZ - pitcher.z).toBeCloseTo(14.45)
    expect(baseballPlateZ - baseballFenceZ(0)).toBe(baseballCenterFieldDepth)
    for (const x of [-baseballFenceHalfWidth, baseballFenceHalfWidth])
      expect(baseballFenceZ(x)).toBeCloseTo(baseballPlateZ - Math.abs(x))
    engine.dispose?.()
  })

  it('moves runners along the base path and carries home runs through home plate', () => {
    expect(baseballRunnerPosition(0, 4, 0)).toEqual({ x: 0, y: 0, z: 6 })
    const moving = baseballRunnerPosition(1, 2, .5)
    expect(moving.x).toBeLessThan(baseballBaseRoute[1][0])
    expect(moving.z).toBeLessThan(baseballBaseRoute[1][1])
    expect(baseballRunnerPosition(0, 4, 11)).toEqual({ x: 0, y: 0, z: 6 })
    expect(baseballReachedBase(0, 1, .9)).toBe(0)
    expect(baseballReachedBase(0, 1, 2.75)).toBe(1)
    expect(baseballReachedBase(2, 4, 5.5)).toBe(4)
  })

  it('holds tag-up runners at their bag until a fly is caught and checks throw contact', () => {
    expect(baseballTagUpDestination(1, .5)).toBe(1)
    expect(baseballTagUpDestination(1, 2.75)).toBe(2)
    expect(baseballTagUpDestination(3, .5)).toBe(3)
    expect(baseballTagUpDestination(3, 2.75)).toBe(4)
    expect(baseballRunnerTagged({x: 2, z: 1}, {x: 2.6, z: 1})).toBe(true)
    expect(baseballRunnerTagged({x: 2, z: 1}, {x: 3, z: 1})).toBe(false)
  })

  it('moves the held bat before the pitch without triggering a swing action', () => {
    const engine = createGame(config)
    let now = 0
    const neutral = sample(now, 'right', 0)
    engine.track?.(0, neutral, now)
    engine.step(dt, now)
    const first = engine.frame().entities.find(entity => entity.id === 'batter')?.baseballBat?.rotation
    now += 1000 / 60
    engine.track?.(0, sample(now, 'right', .65), now)
    engine.step(dt, now)
    const moved = engine.frame().entities.find(entity => entity.id === 'batter')?.baseballBat?.rotation
    expect(engine.frame().baseball?.phase).toBe('ready')
    expect(first && moved && Math.abs(first.y - moved.y)).toBeGreaterThan(.05)
    engine.dispose?.()
  })

  it('does not turn a touch swing button into an automatic hit', () => {
    const engine = createGame(config)
    engine.act(1, { kind: 'fastball', power: .6, aim: 0, spin: 0 })
    engine.act(1, { kind: 'pitch', power: .6, aim: 0, spin: 0 })
    const before = engine.frame().entities.find(entity => entity.id === 'ball')
    engine.act(0, { kind: 'power', power: 1, aim: .8, spin: 1 })
    expect(engine.frame().baseball?.phase).toBe('pitch')
    expect(engine.frame().baseball?.contact).toBeUndefined()
    expect(engine.frame().entities.find(entity => entity.id === 'ball')).toEqual(before)
    engine.dispose?.()
  })

  it('uses the swept bat and contact physics for an AI batter', () => {
    const originalRandom = Math.random
    Math.random = () => .5
    try {
      const engine = createGame({ ...config, players: [config.players[0]] })
      for (let tick = 0; tick < 480 && engine.frame().baseball?.scoreboard?.half === 'top'; tick++)
        engine.step(.25)
      expect(engine.frame().status.es).toContain('↓')
      for (let tick = 0; tick < 10 && engine.frame().baseball?.phase === 'dead'; tick++) engine.step(.25)
      engine.act(0, { kind: 'fastball', power: .6, aim: 0, spin: 0 })
      engine.act(0, { kind: 'pitch', power: .6, aim: 0, spin: 0 })
      for (let frame = 0; frame < 180 && !engine.frame().baseball?.contact; frame++)
        engine.step(dt)
      expect(engine.frame().baseball?.contact?.speed).toBeGreaterThan(1.15)
      const observedPhases = new Set<string>()
      for (let frame = 0; frame < 1560 && engine.frame().baseball?.phase !== 'dead'; frame++) {
        engine.step(dt)
        observedPhases.add(engine.frame().baseball!.phase)
      }
      const state = engine.frame().baseball
      expect(state?.phase).toBe('dead')
      const caught = state?.result === 'out' && engine.drainBaseballSounds?.().some(sound => sound.kind === 'glove')
      expect(observedPhases.has('field') || observedPhases.has('home-run') || caught).toBe(true)
      engine.dispose?.()
    } finally {
      Math.random = originalRandom
    }
  })

  it('continues a sensor-batted home run and scores only after the runner touches home', () => {
    let homeRuns = 0
    for (let variant = 0; variant < 48 && !homeRuns; variant++) {
      runTimedSwing(variant, .90, engine => {
        let advancing = false
        let traveledAfterFence = 0
        let previousZ: number | undefined
        for (let tick = 0; tick < 1560; tick++) {
          const frame = engine.frame()
          if (frame.baseball?.phase === 'dead') break
          if (frame.baseball?.phase === 'home-run') {
            const ball = frame.entities.find(entity => entity.id === 'ball')!
            const runner = frame.entities.find(entity => entity.id === 'batter')!
            if (previousZ !== undefined) traveledAfterFence += Math.abs(ball.z - previousZ)
            previousZ = ball.z
            expect(frame.scores[0].value).toBe('0')
            if (runner.z < 1) advancing = true
          }
          engine.step(dt)
        }
        if (previousZ === undefined) return
        expect(advancing).toBe(true)
        expect(traveledAfterFence).toBeGreaterThan(.8)
        expect(engine.frame().baseball?.result).toBe('homeRun')
        expect(engine.frame().baseball?.phase).toBe('dead')
        expect(engine.frame().scores[0].value).toBe('1')
        expect(engine.drainBaseballSounds?.().filter(event => event.kind === 'crowd')).toHaveLength(1)
        homeRuns++
      })
    }
    expect(homeRuns).toBe(1)
  })

  it('uses the calibrated pitch gesture to aim, change elevation and apply signed wrist spin with either hand', () => {
    function pitchFromPhone(hand: MotionPose['hand'], yaw: number, tilt: number, twist: number) {
      const engine = createGame(config)
      const neutral = new Quaternion().copy(flatPhone).multiply(stringsToPhone(hand))
      const gesture = new Quaternion().setFromAxisAngle(new Vector3(0, 1, 0), yaw)
        .multiply(new Quaternion().setFromAxisAngle(new Vector3(1, 0, 0), tilt)).multiply(neutral)
      const signal = (time: number, q: Quaternion, z: number) => ({
        ...sample(time, hand, 0), q, acceleration: { x: 0, y: -z, z: 0 },
        omega: new Vector3(0, 0, twist).applyQuaternion(q.clone().invert()),
      })
      engine.track!(0, signal(0, neutral, -8), 0)
      engine.track!(0, signal(16, gesture, 12), 16)
      expect(engine.frame().baseball?.phase).toBe('ready')
      engine.track!(1, signal(0, neutral, -8), 0)
      engine.step(dt, 8)
      expect(engine.frame(true).baseball!.diagnostics!.pitch?.stage).toBe('windup')
      engine.track!(1, signal(16, gesture, 12), 16)
      engine.track!(1, signal(32, gesture, 12), 32)
      const pitch = engine.frame(true).baseball!.diagnostics!.pitch!
      expect(pitch.stage).toBe('released')
      for (let tick = 0; tick < 120 && engine.frame().baseball?.phase === 'pitch'; tick++) engine.step(dt)
      expect(engine.frame().baseball?.result).toBe('strike')
      return pitch
    }
    for (const hand of ['left', 'right'] as const) {
      const rightHigh = pitchFromPhone(hand, .48, -.35, 7)
      const leftLow = pitchFromPhone(hand, -.48, .35, -7)
      expect(rightHigh.plate!.x).toBeGreaterThan(leftLow.plate!.x + .55)
      expect(rightHigh.plate!.y).toBeGreaterThan(leftLow.plate!.y + .28)
      expect(rightHigh.spin).toBeCloseTo(7 / 13)
      expect(leftLow.spin).toBeCloseTo(-7 / 13)
    }
  })

  it('does not release a pitch using old preparation after an interruption', () => {
    const engine = createGame(config)
    const post = (time: number, z: number, epoch = 1) =>
      engine.track!(1, { ...sample(time, 'right', 0), acceleration: { x: 0, y: -z, z: 0 }, epoch }, time)
    post(0, -6)
    post(120, 10)
    expect(engine.frame().baseball?.phase).toBe('ready')
    post(136, -6)
    post(152, 10, 2)
    expect(engine.frame().baseball?.phase).toBe('ready')
    post(168, -6, 2)
    post(184, 10, 2)
    post(200, 10, 2)
    expect(engine.frame().baseball?.phase).toBe('pitch')
  })

  it('runs a batted ball through fielder pursuit, pickup and an animated throw', () => {
    let sawField = false, sawThrow = false, finalResult: BaseballFrame['result']
    for (let variant = 0; variant < 40 && !sawThrow; variant++) {
      runTimedSwing(variant, .885, engine => {
        for (let frame = 0; frame < 1560 && engine.frame().baseball?.phase !== 'dead'; frame++) {
          const before=engine.frame()
          engine.step(dt)
          const after=engine.frame()
          const phase = after.baseball?.phase
          const owner=after.baseball?.possession
          if(owner) {
            const mitt=after.entities.find(e=>e.id===owner)!.baseballGlove!
            expect(mitt).toBeDefined()
            expect(after.entities[0]).toMatchObject(mitt)
          }
          if(before.baseball?.possession && !owner && phase==='throw')
            expect(new Vector3().copy(after.entities[0]).distanceTo(before.entities[0])).toBeLessThan(.27)
          if (before.baseball?.phase === 'field' && phase === 'throw') {
            const from=before.entities.find(entity=>entity.id==='ball')!
            const to=after.entities.find(entity=>entity.id==='ball')!
            expect(Math.hypot(to.x-from.x,to.y-from.y,to.z-from.z)).toBeLessThan(.25)
          }
          sawField ||= phase === 'field'
          sawThrow ||= phase === 'throw'
        }
        finalResult = engine.frame().baseball?.result
      })
    }
    expect(sawField).toBe(true)
    expect(sawThrow).toBe(true)
    expect(['out', 'single', 'double', 'triple', 'homeRun', 'grandSlam']).toContain(finalResult)
  })

  it('keeps caught flies in the glove through the out call',()=>{
    let catches=0
    for(let i=0;i<40;i++)runTimedSwing(i,.885,game=>{
      for(let tick=0;tick<1500;tick++){
        const was=game.frame().baseball!.phase
        game.step(dt)
        const f=game.frame()
        if(f.baseball!.phase!=='dead')continue
        if(was==='flight' && f.baseball!.result==='out'){
          const id=f.baseball!.possession
          expect(id).toBeTruthy()
          for(let j=0;j<4;j++) {
            const scene=game.frame()
            expect(scene.entities.find(e=>e.id===id)!.baseballGlove).toMatchObject({x:scene.entities[0].x,y:scene.entities[0].y,z:scene.entities[0].z})
            game.step(.2)
          }
          catches++
        }
        break
      }
    })
    expect(catches).toBeGreaterThan(0)
  })

  it('resolves full plays with varied outcomes on the deep field', () => {
    const outcomes: Record<string, number> = {}
    for (let i = 0; i < 40; i++) {
      runTimedSwing(i, .885, engine => {
        for (let tick = 0; tick < 1800 && engine.frame().baseball?.phase !== 'dead'; tick++) engine.step(dt)
        const result = engine.frame().baseball?.result
        expect(result).toBeDefined()
        outcomes[result!] = (outcomes[result!] ?? 0) + 1
      })
    }
    console.info('Full baseball plays', outcomes)
    expect(Object.values(outcomes).reduce((a,b) => a+b, 0)).toBeGreaterThanOrEqual(38)
    expect(Object.keys(outcomes).length).toBeGreaterThanOrEqual(3)
    expect(outcomes.out).toBeGreaterThan(0)
  })

  it('starts with the pitcher, catcher and seven fielders in assigned positions', () => {
    const engine = createGame(config)
    const frame = engine.frame()
    const defenders = frame.entities.filter(entity => [
      'pitcher', 'catcher', 'first-base', 'second-base', 'third-base', 'shortstop',
      'left-field', 'center-field', 'right-field',
    ].includes(entity.id))
    expect(defenders).toHaveLength(9)
    expect(defenders.every(entity => [entity.x, entity.y, entity.z].every(Number.isFinite))).toBe(true)
    engine.dispose?.()
  })

  it('plays through the top and bottom halves and ends a one-inning game on a forced walk', () => {
    const engine = createGame({ ...config, baseballInnings: 1 })
    const deliver = (pitcher: number, aim: number) => {
      engine.act(pitcher, { kind: 'fastball', power: .5, aim, spin: 0 })
      engine.act(pitcher, { kind: 'pitch', power: .5, aim, spin: 0 })
      expect(engine.frame().baseball?.phase).toBe('pitch')
      for (let frame = 0; frame < 30 && engine.frame().baseball?.phase === 'pitch'; frame++)
        engine.step(.05)
      expect(engine.frame().baseball?.phase).toBe('dead')
      if (!engine.frame().finished) {
        for (let frame = 0; frame < 45 && engine.frame().baseball?.phase === 'dead'; frame++)
          engine.step(.05)
        expect(engine.frame().baseball?.phase).toBe('ready')
      }
    }

    for (let pitch = 0; pitch < 9; pitch++) deliver(1, 0)
    expect(engine.frame().baseball?.scoreboard).toMatchObject({ inning: 1, half: 'bottom', outs: 0 })

    for (let pitch = 0; pitch < 16 && !engine.frame().finished; pitch++) deliver(0, 1)
    const final = engine.frame()
    expect(final.finished).toBe(true)
    expect(final.winner).toBe(1)
    expect(final.scores.map(score => score.value)).toEqual(['0', '1'])
    engine.dispose?.()
  })

  it('contacts at least 95 of 100 well-timed, reachable sensor swings with either hand', () => {
    const results = Array.from({ length: 100 }, (_, index) => runTimedSwing(index))
    const contacts = results.filter(Boolean)
    console.info('Baseball sensor contact acceptance', { valid: results.length, contacts: contacts.length })
    expect(contacts.length).toBeGreaterThanOrEqual(95)
    expect(contacts.every(contact => contact!.speed > 1.15 && contact!.quality >= 0 && contact!.quality <= 1)).toBe(true)
    expect(contacts.some(contact => contact!.bearing < -.02)).toBe(true)
    expect(contacts.some(contact => contact!.bearing > .02)).toBe(true)
  })

  it('keeps contact forgiving across imperfect grip, 30–120 Hz samples, latency, drops and pitch varieties', () => {
    const results = Array.from({ length: 120 }, (_, index) => runImperfectSwing(index))
    const contacts = results.filter(result => result.contact)
    const missCounts = Object.fromEntries([...new Set(results.map(result => result.miss))]
      .map(miss => [miss, results.filter(result => result.miss === miss).length]))
    const groups = [4, 2, 1].map((samples, group) => ({
      samples,
      valid: results.filter((_, index) => index % 3 === group).length,
      contacts: results.filter((result, index) => index % 3 === group && result.contact).length,
    }))
    console.info('Baseball imperfect-sensor acceptance', { valid: results.length, contacts: contacts.length, groups, missCounts })
    expect(contacts.length).toBeGreaterThanOrEqual(100)
    expect(groups.every(group => group.contacts >= 34)).toBe(true)
    expect(contacts.some(result => result.contact!.bearing < -.02)).toBe(true)
    expect(contacts.some(result => result.contact!.bearing > .02)).toBe(true)
  })

  it('still allows early and late swings to miss', () => {
    expect(runTimedSwing(1, .60)).toBeUndefined()
    expect(runTimedSwing(2, 1.08)).toBeUndefined()
  })

  it.each(['curve', 'screwball', 'splitter'] as const)('exposes a distinct %s pitch state', kind => {
    const engine = createGame(config)
    engine.act(1, { kind, power: .5, aim: 0, spin: 0 })
    expect(engine.frame().baseball?.phase).toBe('ready')
    engine.act(1, { kind: 'pitch', power: .5, aim: 0, spin: 0 })
    expect(engine.frame().baseball?.pitchType).toBe(kind)
    expect(engine.frame().baseball?.phase).toBe('pitch')
    engine.dispose?.()
  })

  it('rotates the baseball model with the pitch spin', () => {
    const engine = createGame(config)
    engine.act(1, { kind: 'curve', power: .5, aim: 0, spin: 0 })
    engine.act(1, { kind: 'pitch', power: .5, aim: 0, spin: 0 })
    const initial = engine.frame().entities.find(entity => entity.id === 'ball')!.rotation!
    engine.step(dt)
    const rotated = engine.frame().entities.find(entity => entity.id === 'ball')!.rotation!
    expect(Math.abs(initial.y - rotated.y) + Math.abs(initial.w - rotated.w)).toBeGreaterThan(0)
    engine.dispose?.()
  })

  it('gives curve, screwball and splitter pitches different physical paths', () => {
    const samplePitch = (kind: 'fastball' | 'curve' | 'screwball' | 'splitter') => {
      const engine = createGame(config)
      engine.act(1, { kind, power: .5, aim: 0, spin: .5 })
      engine.act(1, { kind: 'pitch', power: .5, aim: 0, spin: .5 })
      let ball = engine.frame().entities.find(entity => entity.id === 'ball')!
      for (let frame = 0; frame < 120; frame++) {
        engine.step(dt)
        ball = engine.frame().entities.find(entity => entity.id === 'ball')!
        if ((ball.z - baseballMoundZ) / baseballPitchDistance >= .88) break
      }
      engine.dispose?.()
      return ball
    }
    const fastball = samplePitch('fastball')
    const curve = samplePitch('curve')
    const screwball = samplePitch('screwball')
    const splitter = samplePitch('splitter')
    expect(curve.x).toBeGreaterThan(fastball.x)
    expect(screwball.x).toBeLessThan(fastball.x)
    expect(splitter.y).toBeLessThan(fastball.y)
  })

  it('keeps pitching preparation in hand until a downward phone release', () => {
    const engine = createGame(config)
    engine.act(1, { kind: 'screwball', power: .5, aim: .2, spin: 0 })
    let now = 0
    const track = (z: number) => {
      now += 10
      engine.track?.(1, { ...sample(now, 'right', 0), acceleration: { x: 0, y: -z, z: 0 } }, now)
    }
    track(-3)
    expect(engine.frame().baseball?.phase).toBe('ready')
    track(4.5)
    track(4.5)
    expect(engine.frame().baseball?.phase).toBe('pitch')
    expect(engine.frame().baseball?.pitchType).toBe('screwball')
    engine.dispose?.()
  })
})

it('separates the defensive race from the diamond shot without awarding bases or runs twice',()=>{
  const results=new Set<string>()
  for(const i of [...Array.from({length:40},(_,i)=>i),212,654]) {
    const presentation=new BaseballPresentation()
    const original=createGame(config).frame()
    presentation.show(original)
    runTimedSwing(i,i>=40?.868:.885,game=>{
      let wide=false, result='', announced=false, above=false
      for(let tick=0;tick<650;tick++) {
        const raw=game.frame()
        const frame=presentation.show(raw)
        const play=frame.baseball!
        if (play.phase==='ready') {
          expect(announced).toBe(true)
          if (result==='single'||result==='double'||result==='triple'||result==='homeRun') {
            expect(wide).toBe(true)
            expect(above).toBe(true)
            expect(+frame.scores[0].value).toBe(result==='homeRun'?1:0)
            results.add(result)
          }
          break
        }
        if(play.result && !play.diamond) {
          announced=true
          result=play.result
        }
        if(play.diamond) {
          expect(announced).toBe(true)
          wide=true
          const runner=frame.entities.find(e=>e.id==='batter')
          if (runner && runner.x>4) above=true
          expect(+frame.scores[0].value).toBeLessThanOrEqual(+raw.scores[0].value)
        }
        game.step(presentation.step(1/30))
        expect(tick).toBeLessThan(649)
      }
    },i>=40)
  }
  expect(results.has('double')).toBe(true)
  expect(results.has('triple')).toBe(true)
  expect(results.has('single')).toBe(true)
  expect(results.has('homeRun')).toBe(true)
})

it('shows a bases-loaded homer one crossing at a time without mutating the resolved scoreboard',()=>{
  const game=createGame(config)
  const before=game.frame()
  const batter=before.entities.find(e=>e.id==='batter')!
  before.baseball!.scoreboard!.bases=[true,true,true]
  for(let i=1;i<=3;i++) before.entities.push({...batter,id:'r'+i,x:baseballBaseRoute[i][0],z:baseballBaseRoute[i][1]})
  const presentation=new BaseballPresentation()
  presentation.show(before)
  const resolved=game.frame()
  resolved.scores[0].value='4'
  Object.assign(resolved.baseball!,{phase:'dead',result:'grandSlam',contact:{},advances:[0,1,2,3].map(from=>({from,to:4}))})
  const scores=new Set<string>()
  for(let i=0;i<430;i++){
    scores.add(presentation.show(resolved).scores[0].value)
    presentation.step(1/60)
  }
  expect([...scores]).toEqual(['0','1','2','3','4'])
  expect(resolved.scores[0].value).toBe('4')
})
