import { BaseballPresentation } from '../src/render/baseballPresentation'
import { baseballBaseRoute, baseballCenterFieldDepth, baseballFenceHalfWidth, baseballFenceZ, baseballPitchDistance, baseballPitchScale, baseballPlateZ, isFairBaseballPosition } from '../src/core/baseballField'
import { Quaternion, Vector3 } from 'three'
import { describe, expect, it } from 'vitest'
import type { BaseballFrame, GameConfig, GameEngine } from '../src/core/types'
import type { MotionPose } from '../src/motion/types'
import { flatPhone, stringsToPhone } from '../src/motion/grip'
import { pitchDuration, baseballCatchable, baseballCatchOnSegment, baseballMagnusAcceleration, baseballReachedBase, baseballRunnerPosition, createGame } from '../src/games/baseball'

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

function runTimedSwing(variant: number, center = .885, afterContact?: (engine: GameEngine) => void, powerSwing = false, pitchPower = .55, plane?: number) {
  const engine: GameEngine = createGame(config)
  let now = 0
  const hand: MotionPose['hand'] = variant % 2 ? 'left' : 'right'
  const tilt = [0, .16, -.16, .50][variant % 4]
  const post = (angle: number, omega = 0) => {
    now += dt * 1000
    const pose=sample(now, hand, angle, omega, tilt)
    if(plane!==undefined){
      // Device +Y runs along the bat. Elevate it relative to the horizontal before yaw.
      pose.q=new Quaternion().setFromAxisAngle(new Vector3(0,1,0),angle)
        .multiply(new Quaternion().setFromAxisAngle(new Vector3(0,0,1),Math.PI/2-plane))
        .multiply(stringsToPhone(hand))
    }
    engine.track!(0,pose,now)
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

  engine.act(1, { kind: 'pitch', power: pitchPower, aim: 0, spin: 0 })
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

// A full, mirrored drive: the earlier short flicks remain in the acceptance
// suite but no longer get extra exit speed from the reach correction.
function runDrive(variant: number, afterContact?: (engine: GameEngine) => void, offset = -.12) {
  const engine = createGame(config)
  const hand = variant % 2 ? 'left' : 'right'
  const side = hand === 'right' ? 1 : -1
  const tilt = [1.26,1.4,1.57,1.71][Math.floor(variant/2)%4]
  const pitch = variant % 16 < 8 ? .35 : .8
  const duration = [.045,.065,.09][Math.floor(variant/16)%3]
  const center = pitchDuration('fastball',pitch)+offset
  engine.act(1,{kind:'pitch',power:pitch,aim:0,spin:0})
  for(let i=0;i<165;i++){
    const t=i*dt
    const phase=Math.min(1,Math.max(-1,(t-center)/duration))
    const pose=sample(t*1000,hand,phase*1.2*side,Math.abs(phase)<1?side*1.2/duration:0)
    pose.q = new Quaternion().copy(pose.q)
      .multiply(new Quaternion().setFromAxisAngle(new Vector3(0,0,1),tilt*side))
      .multiply(stringsToPhone(hand))
    engine.track!(0,pose,t*1000)
    engine.step(dt,t*1000)
    const result=engine.frame().baseball!.contact
    if(result){
      afterContact?.(engine)
      return result
    }
  }
}

function runImperfectSwing(variant: number) {
  const engine = createGame(config)
  let now = 0
  const fixedDt = 1 / 120
  const hand: MotionPose['hand'] = variant % 2 ? 'left' : 'right'
  const pitchPower = .25 + (variant % 5) * .15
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
  engine.act(1, { kind: 'pitch', power: pitchPower, aim: 0, spin: 0 })
  const pitchLength = pitchDuration('fastball', pitchPower)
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
      expect([...observedPhases]).not.toEqual(expect.arrayContaining(['throw']))
      expect([...observedPhases]).not.toEqual(expect.arrayContaining(['tag']))
      engine.dispose?.()
    } finally {
      Math.random = originalRandom
    }
  })

  it('continues a sensor-batted home run and scores only after the runner touches home', () => {
    let homeRuns = 0
    for (let variant = 0; variant < 48 && !homeRuns; variant++) {
      runDrive(variant, engine => {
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

  it('uses descent to set power while tilt and wrist spin leave the pitch centered with either hand', () => {
    function pitchFromPhone(hand: MotionPose['hand'], yaw: number, tilt: number, twist: number, descent: number) {
      const engine = createGame(config)
      const neutral = new Quaternion().copy(flatPhone).multiply(stringsToPhone(hand))
      const gesture = new Quaternion().setFromAxisAngle(new Vector3(0, 1, 0), yaw)
        .multiply(new Quaternion().setFromAxisAngle(new Vector3(1, 0, 0), tilt)).multiply(neutral)
      const signal = (time: number, q: Quaternion, z: number) => ({
        ...sample(time, hand, 0), q, acceleration: { x: 0, y: -z, z: 0 },
        omega: new Vector3(0, 0, twist).applyQuaternion(q.clone().invert()),
      })
      engine.track!(0, signal(0, neutral, -8), 0)
      engine.track!(0, signal(16, gesture, descent), 16)
      expect(engine.frame().baseball?.phase).toBe('ready')
      engine.track!(1, signal(0, neutral, -8), 0)
      engine.step(dt, 8)
      expect(engine.frame(true).baseball!.diagnostics!.pitch?.stage).toBe('windup')
      engine.track!(1, signal(16, gesture, descent), 16)
      engine.track!(1, signal(32, gesture, descent), 32)
      const pitch = engine.frame(true).baseball!.diagnostics!.pitch!
      expect(pitch.stage).toBe('released')
      expect(pitch.plate).toMatchObject({ x: 0, y: 1.10, z: baseballPlateZ })
      for (let tick = 0; tick < 120 && engine.frame().baseball?.phase === 'pitch'; tick++) engine.step(dt)
      expect(engine.frame().baseball?.result).toBe('strike')
      return pitch
    }
    for (const hand of ['left', 'right'] as const) {
      const soft = pitchFromPhone(hand, 0, 0, 0, 4)
      const hardRight = pitchFromPhone(hand, .48, -.35, 7, 12)
      const hardLeft = pitchFromPhone(hand, -.48, .35, -7, 12)
      expect(hardRight.power).toBeGreaterThan(soft.power)
      expect(hardLeft.power).toBeCloseTo(hardRight.power)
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

  it('resolves grounders immediately when a fielder secures the ball', () => {
    let pickups = 0
    const basesFor = { single: 1, double: 2, triple: 3 } as const
    for (let variant = 0; variant < 40; variant++) {
      runTimedSwing(variant, .885, engine => {
        for (let tick = 0; tick < 1560; tick++) {
          const before = engine.frame().baseball!
          if (before.phase === 'dead') break
          engine.step(dt)
          const frame = engine.frame()
          const play = frame.baseball!
          expect(play.phase).not.toBe('throw')
          expect(play.phase).not.toBe('tag')
          if (before.phase !== 'field' || !play.possession) continue
          const mitt = frame.entities.find(entity => entity.id === play.possession)?.baseballGlove
          expect(mitt).toBeDefined()
          expect(frame.entities.find(entity => entity.id === 'ball')).toMatchObject(mitt!)
          expect(play.phase).toBe('dead')
          expect(['out', 'single', 'double', 'triple']).toContain(play.result)
          if (play.result && play.result in basesFor) {
            const to = basesFor[play.result as keyof typeof basesFor]
            expect(play.advances).toContainEqual({ from: 0, to })
            expect(play.scoreboard?.bases).toEqual([to === 1, to === 2, to === 3])
          } else {
            expect(play.scoreboard?.outs).toBe(1)
          }
          pickups++
        }
      }, false, .25 + (variant % 5) * .15)
    }
    expect(pickups).toBeGreaterThan(0)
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
    for (let i = 0; i < 56; i++) {
      const record = (engine: GameEngine) => {
        for (let tick = 0; tick < 1800 && engine.frame().baseball?.phase !== 'dead'; tick++) engine.step(dt)
        const result = engine.frame().baseball?.result
        expect(result).toBeDefined()
        outcomes[result!] = (outcomes[result!] ?? 0) + 1
      }
      if(i<40) runTimedSwing(i,.885,record)
      else runDrive(i-40,record)
    }
    console.info('Full baseball plays', outcomes)
    expect(Object.values(outcomes).reduce((a,b) => a+b, 0)).toBeGreaterThanOrEqual(54)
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

  it('advances to extra innings after two scoreless halves', () => {
    const engine = createGame({ ...config, baseballInnings: 1 })
    for (const pitcher of [1, 0]) {
      for (let pitch = 0; pitch < 9; pitch++) {
        engine.act(pitcher, { kind: 'pitch', power: .5, aim: 0, spin: 0 })
        expect(engine.frame().baseball?.phase).toBe('pitch')
        for (let frame = 0; frame < 30 && engine.frame().baseball?.phase === 'pitch'; frame++)
          engine.step(.05)
        expect(engine.frame().baseball?.phase).toBe('dead')
        for (let frame = 0; frame < 45 && engine.frame().baseball?.phase === 'dead'; frame++)
          engine.step(.05)
        expect(engine.frame().baseball?.phase).toBe('ready')
      }
      expect(engine.frame().baseball?.scoreboard).toMatchObject({
        inning: pitcher === 1 ? 1 : 2, half: pitcher === 1 ? 'bottom' : 'top', outs: 0,
      })
    }
    expect(engine.frame().finished).toBe(false)
    expect(engine.frame().scores.map(score => score.value)).toEqual(['0', '0'])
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

  it('keeps contact forgiving across imperfect grip, 30–120 Hz samples, latency, drops and pitch speeds', () => {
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

  it('ignores legacy pitch selections and sends the ball directly to the plate without spin', () => {
    function trace(kind: string, aim: number, loft: number, spin: number) {
      const engine = createGame(config)
      engine.act(1, { kind, power: .5, aim, loft, spin })
      expect(engine.frame().baseball?.phase).toBe('ready')
      engine.act(1, { kind: 'pitch', power: .5, aim, loft, spin })
      const pitch = engine.frame(true).baseball!.diagnostics!.pitch!
      expect(pitch.plate).toMatchObject({ x: 0, y: 1.10, z: baseballPlateZ })
      const samples = []
      for (let tick = 0; tick < 150 && engine.frame().baseball?.phase === 'pitch'; tick++) {
        samples.push(engine.frame().entities.find(entity => entity.id === 'ball')!)
        engine.step(dt)
      }
      expect(samples.length).toBeGreaterThan(60)
      expect(engine.frame().baseball?.result).toBe('strike')
      engine.dispose?.()
      return samples
    }

    const baseline = trace('fastball', 0, 0, 0)
    expect(trace('curve', 1, -1, 1)).toEqual(baseline)
    expect(trace('screwball', -1, 1, -1)).toEqual(baseline)
    expect(trace('splitter', .7, .8, -.5)).toEqual(baseline)
    const start = baseline[0]
    for (const ball of baseline) {
      const progress = (ball.z - start.z) / (baseballPlateZ - start.z)
      expect(ball.x).toBeCloseTo(0, 6)
      expect(ball.y).toBeCloseTo(start.y + (1.10 - start.y) * progress + 4.905 * pitchDuration("fastball",.5)**2 * progress*(1-progress), 3)
      expect(ball.rotation).toEqual(start.rotation)
    }
  })

  it('keeps pitching preparation in hand until a downward phone release', () => {
    const engine = createGame(config)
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
    engine.dispose?.()
  })
})

it.each([
  ['single', 1], ['double', 2], ['triple', 3],
] as const)('shows a %s call before the overhead run to the awarded base', (result, to) => {
  const game = createGame(config)
  const presentation = new BaseballPresentation()
  const before = game.frame()
  presentation.show(before)
  const resolved = game.frame()
  const batter = resolved.entities.find(entity => entity.id === 'batter')!
  resolved.baseball!.scoreboard!.bases[to - 1] = true
  Object.assign(resolved.baseball!, { phase: 'dead', result, contact: {}, advances: [{ from: 0, to }] })
  const first = presentation.show(resolved)
  expect(first.baseball?.result).toBe(result)
  expect(first.baseball?.diamond).toBe(false)
  expect(first.baseball?.scoreboard?.bases).toEqual([false, false, false])
  presentation.step(1.7)
  const wide = presentation.show(resolved)
  expect(wide.baseball?.diamond).toBe(true)
  expect(wide.entities.find(entity => entity.id === 'batter')?.x).toBeGreaterThan(batter.x)
  expect(wide.scores[0].value).toBe('0')
  presentation.step(1.28 * to)
  expect(presentation.show(resolved).baseball?.scoreboard?.bases).toEqual(
    [to === 1, to === 2, to === 3],
  )
  expect(resolved.scores[0].value).toBe('0')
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

it('resolves ground hits through triples and supports different home run arcs',()=>{
  const results:Record<string,number>={}
  const peaks:number[]=[]
  const record = (game: GameEngine) => {
    let peak=0
    for(let n=0;n<1500;n++){
      const frame=game.frame()
      peak=Math.max(peak,frame.entities[0].y)
      if(frame.baseball!.phase==='dead'){
        const result=frame.baseball!.result!
        results[result]=(results[result]??0)+1
        if(result==='homeRun')peaks.push(peak)
        break
      }
      game.step(dt)
    }
  }
  for(let i=0;i<160;i++)runTimedSwing(i,.84+.02*(i%6),record,true,.1+.1*(i%9))
  expect(results.homeRun??0).toBe(0)
  for(let i=0;i<48;i++)runDrive(i,record)
  console.info('Power swings',results,Math.min(...peaks),Math.max(...peaks))
  for(const key of ['single','double','triple','out','homeRun'])expect(results[key]).toBeGreaterThan(0)
  expect(Math.max(...peaks)-Math.min(...peaks)).toBeGreaterThan(2)
})

it('requires a reachable swing plane even with good timing',()=>{
  expect(runTimedSwing(0)).toBeDefined()
  for(const tilt of [-1.25,1.25])expect(runTimedSwing(0,.885,undefined,false,.55,tilt)).toBeUndefined()
})

it('separates barrel contact from a glancing hit on the same fast drive with either hand', () => {
  for (const variant of [2,3]) {
    const clean = runDrive(variant)!
    const inside = runDrive(variant, undefined, -.05)!
    const slow = runDrive(variant+32)!
    expect(clean.quality).toBeGreaterThan(.85)
    expect(inside.quality).toBeLessThan(.35)
    expect(clean.speed).toBeGreaterThan(slow.speed)
    expect(Math.abs(clean.outgoing!.z)).toBeGreaterThan(Math.abs(inside.outgoing!.z))
  }
})
