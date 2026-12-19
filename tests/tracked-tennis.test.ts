import {solveArm,TENNIS_RACKET} from '../src/motion/arm'
import { overheadPose } from './overheadPose'
import { describe, expect, it } from 'vitest'
import { Quaternion, Vector3 } from 'three'
import { createGame } from '../src/games/tennis'
import { ballRadius, bounce, fly, makeBall, readStroke, sweepStrings, type StringContact } from '../src/games/tennisPhysics'
import type { GameConfig } from '../src/core/types'
import type { MotionPose } from '../src/motion/types'

const zero = new Vector3(), aroundZ = new Vector3(0, 0, 1)
const q = (angle = 0, axis = aroundZ) => new Quaternion().setFromAxisAngle(axis, angle)
const disc = (z: number, rotation = q()) => ({ center: new Vector3(0, 0, z), rotation })
const dt = 1 / 120
const config: GameConfig = { sport:'tennis', players:[
  { id:'sol', color:'#cbec43', name:'Sol' }, { id:'mar', color:'#ff875a', name:'Mar' },
], difficulty:'normal', mode:'training', doubles:false }
const action = (kind: string) => ({ kind, power:.8, aim:0, spin:0 })

describe('tennis strings, spin and flight', () => {
  it('catches a ball which passes completely through the string plane in a single step and misses outside its rim', () => {
    const from = new Vector3(.10, .02, -1), to = from.clone().setZ(1)
    const impact = sweepStrings(from, to, disc(0), disc(0), dt)
    expect(impact?.fraction).toBeCloseTo((1-ballRadius)/2, 3)
    expect(impact?.point.z).toBeCloseTo(0)
    expect(sweepStrings(from.setX(.53), to.setX(.53), disc(0), disc(0), dt)).toBeNull()
    // A grazing sphere also catches the side of the ellipse without crossing its centre plane.
    expect(sweepStrings(new Vector3(.8,0,.06), new Vector3(.4,0,.06), disc(0), disc(0), dt)).not.toBeNull()
  })

  it('catches a rotating string bed between two clear endpoints, and measures velocity away from the grip', () => {
    const y = new Vector3(0,1,0), a = disc(0,q(-1.22,y)), b = disc(0,q(1.22,y))
    const ball = new Vector3(.31,0,0)
    expect(sweepStrings(ball,ball,a,a,dt)).toBeNull()
    expect(sweepStrings(ball,ball,b,b,dt)).toBeNull()
    const hit = sweepStrings(ball,ball,a,b,dt)
    expect(hit?.fraction).toBeGreaterThan(0)
    expect(hit?.fraction).toBeLessThan(.5)
    expect(hit!.velocity.length()).toBeGreaterThan(1)
  })

  it('applies quadratic drag, signed Magnus lift, gravity and visible spin', () => {
    function flight(spin: number) {
      const b = makeBall()
      b.position.y = 2
      b.velocity.set(0, 3, 17)
      b.spin.set(spin,0,0)
      for (let i=0; i<72; i++) fly(b,dt)
      return b
    }
    const flat = flight(0), top = flight(95), slice = flight(-95)
    expect(flat.velocity.z).toBeLessThan(17)
    expect(flat.velocity.y).toBeLessThan(0)
    expect(top.position.y).toBeLessThan(flat.position.y-.15)
    expect(slice.position.y).toBeGreaterThan(flat.position.y+.15)
    expect(top.rotation.length()).toBeCloseTo(1)
    expect(top.rotation.angleTo(flat.rotation)).toBeGreaterThan(.1)
  })

  it('exchanges speed and spin through friction on a rebounding ball', () => {
    function landing(spin: number) {
      const b = makeBall()
      b.velocity.set(0,-6,9)
      b.spin.x = spin
      bounce(b)
      return b
    }
    expect(landing(0).velocity.y).toBeCloseTo(4.56)
    expect(landing(0).spin.x).toBeGreaterThan(0)
    expect(landing(120).velocity.z).toBeGreaterThan(landing(-120).velocity.z+.3)
  })

  it('reads hand side, timing, face, pace, lift, slice, volley and lob from impact', () => {
    const ball = makeBall()
    ball.velocity.set(0,0,-12)
    const hit: StringContact = { point:new Vector3(-.8,1.3,.4), normal:new Vector3(0,0,1), velocity:new Vector3(0,0,2), fraction:.3 }
    const stroke = (c: Partial<StringContact> = {}, volley = false) =>
      readStroke({...hit,...c},ball,zero,'right',1,false,volley)
    expect(stroke().kind).toBe('forehand')
    expect(stroke({point:new Vector3(.5,1.3,.3)}).kind).toBe('backhand')
    expect(stroke({velocity:new Vector3(0,2.1,2)}).kind).toBe('topspin')
    expect(stroke({velocity:new Vector3(0,-2.1,2)}).kind).toBe('slice')
    expect(stroke({},true).kind).toBe('volley')
    expect(stroke({normal:new Vector3(0,.7,.714),velocity:new Vector3(0,2,2)}).kind).toBe('lob')
    expect(stroke({velocity:new Vector3(0,0,6)}).power).toBeGreaterThan(stroke().power+.25)
    expect(stroke({normal:new Vector3(.5,0,.866)}).aim).toBeGreaterThan(stroke().aim+.35)
    expect(stroke({point:new Vector3(-.8,1.3,.9)}).aim).toBeGreaterThan(stroke({point:new Vector3(-.8,1.3,.15)}).aim+.2)
  })
})

const pose = (time: number, angle: number, hand: MotionPose['hand'] = 'right', epoch = 0): MotionPose =>
  ({ time, hand, epoch, q:q(angle), omega:{x:0,y:0,z:0}, acceleration:{x:0,y:0,z:0} })

describe('two measured rackets in an authoritative tennis match', () => {
  it.each([
    { kind:'topspin', sensorHz:30, screenHz:30 },
    { kind:'slice', sensorHz:30, screenHz:60 },
    { kind:'topspin', sensorHz:60, screenHz:60 },
    { kind:'slice', sensorHz:60, screenHz:120 },
    { kind:'topspin', sensorHz:60, screenHz:30 },
    { kind:'slice', sensorHz:120, screenHz:120 },
  ] as const)('serves, bounces in the box and returns a $kind at $sensorHz Hz input / $screenHz Hz display', ({kind,sensorHz,screenHz}) => {
    const g = createGame(config)
    let serve = false, crossedNet = false, bounced = false, previousY = 0
    let start = Infinity
    const direction = kind === 'topspin' ? -1 : 1
    for (let i=0; i<400; i++) {
      const t = i*dt, ms = t*1000
      if (i % (120/sensorHz) === 0) {
        if (g.frame().status.en === 'Swing now!' && !Number.isFinite(start)) start = t + .10
        const returnProgress = Math.min(1,Math.max(0,(t-start)/.16))
        g.track!(0,{...pose(ms,0),q:overheadPose(t)},ms)
        g.track!(1,pose(ms,.25+(returnProgress-.5)*.8*direction),ms)
      }
      if (i % (120/screenHz) !== 0) continue
      g.step(i ? 1/screenHz : 0,ms)
      if (i === 60) g.act(0,action('toss'))
      const frame = g.frame(), state = frame.tennis!, ball = frame.entities.at(-1)!
      if (state.impact?.player === 0 && !serve) {
        serve = true
        expect(state.impact.kind).toBe('serve')
        expect(ball.y).toBeLessThan(2.8)
        expect(ball.y).toBeGreaterThan(1.5)
        expect(state.ballVelocity.z).toBeLessThan(-11)
      }
      if (serve && ball.z < 0) crossedNet = true
      if (!bounced && crossedNet && state.impact?.player === 0 && previousY < 0 && state.ballVelocity.y > 0) {
        expect(ball.z - state.ballVelocity.z / screenHz).toBeGreaterThan(-6.44)
        bounced = true
      }
      if (state.impact?.player === 1) {
        expect(frame.event).toMatchObject({kind:'hit',id:2})
        expect(state.impact.kind).toBe(kind)
        expect(serve && crossedNet && bounced).toBe(true)
        expect(state.ballVelocity.z).toBeGreaterThan(10)
        expect(Math.sign(state.ballSpin.x)).toBe(kind === 'topspin' ? 1 : -1)
        expect(frame.scores.at(-1)!.value).toBe('1/8')
        return
      }
      previousY = state.ballVelocity.y
    }
    throw Error('A physical serve and measured return must both occur')
  })

  it('does not award a serve to a waist-high lateral swing', () => {
    const g = createGame(config)
    for (let i=0; i<270; i++) {
      const t=i*dt, ms=t*1000
      g.track!(0,pose(ms,-Math.min(.75, Math.max(0,t-.72)*4.2)),ms)
      if (i===60) g.act(0,action('toss'))
      g.step(dt,ms)
      expect(g.frame().tennis!.impact).toBeUndefined()
    }
  })

  it('keeps serve pace stable when sampling or display cadence changes', () => {
    const speeds: number[] = []
    for (const [sensorHz, screenHz] of [[30,60], [60,30], [60,60], [60,120], [120,120]]) {
      const g = createGame(config)
      for (let i=0; i<160; i++) {
        const t = i*dt, ms = t*1000
        if (i % (120/sensorHz) === 0)
          g.track!(0,{...pose(ms,0),q:overheadPose(t)},ms)
        if (i % (120/screenHz) !== 0) continue
        g.step(i ? 1/screenHz : 0,ms)
        if (i === 60) g.act(0,action('toss'))
        const state = g.frame().tennis!
        if (state.impact?.kind === 'serve') {
          const velocity = state.ballVelocity
          speeds.push(Math.hypot(velocity.x,velocity.y,velocity.z))
          break
        }
      }
    }
    expect(speeds).toHaveLength(5)
    expect(Math.max(...speeds) / Math.min(...speeds)).toBeLessThan(1.09)
  })

  it('leaves a reachable return unplayed when the measured strings and ball pass on opposite sides', () => {
    const g = createGame(config)
    let inReach = false
    for (let i=0; i<575; i++) {
      const ms = i*dt*1000
      if (i%2 === 0) g.track!(1,pose(ms,.20),ms)
      if (i===40) g.act(0,action('serve'))
      g.step(dt,ms)
      if (g.frame().status.en==='Swing now!') {
        inReach=true
        g.act(1,action('backhand'))
      }
    }
    expect(inReach).toBe(true)
    expect(g.frame().scores[0].value).toBe('0 · 15')
    expect(g.frame().tennis!.impact?.player).toBe(0)
  })

  it('moves at rest, ignores gesture buttons while tracked, misses a toss with a stationary racket, then accepts touch after disconnect', () => {
    const g = createGame(config)
    for (let i=0; i<42; i++) {
      g.track!(0,pose(i*dt*1000,.25*i/42),i*dt*1000)
      g.step(dt,i*dt*1000)
    }
    const f = g.frame()
    expect(f.entities[0].arm).toBeDefined()
    expect(f.tennis!.controllers[0].racket).toEqual(f.entities[0].arm!.rotation)
    g.act(0,action('forehand'))
    expect(g.frame().event).toBeUndefined()
    g.act(0,action('toss'))
    for(let i=42; i<235; i++){
      g.track!(0,pose(i*dt*1000,.25),i*dt*1000)
      g.step(dt,i*dt*1000)
    }
    expect(g.frame().event).toBeUndefined()
    expect(g.frame().status.en).toBe('First serve')
    g.track!(0,null,2000)
    g.act(0,action('serve'))
    expect(g.frame().event?.kind).toBe('hit')
  })

  it('starts a toss on a measured lift and does not sweep a discontinuity during recalibration', () => {
    const g = createGame(config)
    let toss = false
    for (let i=0; i<165; i++) {
      const t=i*dt, ms=t*1000
      // Raise smoothly then reset calibration while the toss passes the strings.
      if (i%2===0) g.track!(0,pose(ms,i<58 ? -Math.min(.5,Math.max(0,t-.24)*2.8) : 0,'right',i<58 ? 0 : 1),ms)
      g.step(dt,ms)
      if (g.frame().status.en==='Ball toss') toss=true
    }
    expect(toss).toBe(true)
    expect(g.frame().event).toBeUndefined()
  })

  it('expires stale controllers independently and mirrors both players and the service toss for left-handed users', () => {
    const g = createGame(config)
    for(let i=0;i<36;i++){
      const ms=i*dt*1000
      g.track!(0,pose(ms,0,'left'),ms)
      if(i<6) g.track!(1,pose(ms,0,'right'),ms)
      g.step(dt,ms)
    }
    const f=g.frame()
    expect(f.tennis!.controllers.map(c=>c.player)).toEqual([0])
    expect(f.entities[0].arm!.center.x).toBeGreaterThan(.85)
    expect(f.entities[1].arm).toBeUndefined()
    g.act(0,action('toss'))
    expect(g.frame().entities.at(-1)!.x).toBeLessThan(f.entities[0].x)
  })
})

it('tracks a deeper service load and responds to different swing rates',()=>{
  const load={...pose(0,0),q:overheadPose(0)}
  expect(solveArm(load,TENNIS_RACKET,true).center.z).toBeLessThan(solveArm(load).center.z-.15)
  const speeds=[3.5,6,9].map(rate=>{
    const game=createGame(config)
    for(let i=0;i<180;i++){
      const t=i*dt
      game.track!(0,{...pose(t*1000,0),q:overheadPose(.87+(t-.87)*rate/6)},t*1000)
      game.step(dt,t*1000)
      if(i===60)game.act(0,action('toss'))
      const state=game.frame().tennis!
      if(state.impact?.kind==='serve'){
        const v=state.ballVelocity
        return Math.hypot(v.x,v.y,v.z)
      }
    }
    throw Error('Missed overhead swing at '+rate)
  })
  console.info('Service speeds',speeds)
  expect(speeds[2]).toBeGreaterThan(speeds[0]*1.12)
  expect(speeds[1]).toBeGreaterThan(speeds[0])
})
