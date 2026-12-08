import { Vector3 } from 'three'
import { robotPose, type RobotStroke } from '../src/games/tennisRobot'
import { worldRacket, readStroke, makeBall, sweepStrings } from '../src/games/tennisPhysics'
import { solveArm } from '../src/motion/arm'
import { afterEach, expect, it, vi } from 'vitest'
import type { Entity, GameConfig } from '../src/core/types'
import { createGame } from '../src/games/tennis'
import { TennisScore, tennisResultWon } from '../src/games/tennisScore'
import { animateTennisResult } from '../src/render/tennisResult'
import { calfLength, solveTennisLegs, TennisLocomotion, thighLength } from '../src/render/tennisLocomotion'
import { ankleHeight, heelPivot, toePivot } from '../src/render/tennisFoot'

afterEach(()=>vi.restoreAllMocks())

it.each([1,2,3,4,5,6])('finishes after the selected target of %i regular games', target=>{
  const score = new TennisScore(target)
  for (let point=0;point<target*4-1;point++) score.award(0)
  expect(score.winner).toBeNull()
  score.award(0)
  expect(score.games).toEqual([target,0])
  expect(score.winner).toBe(0)
  if (target===1) return
  const tied = new TennisScore(target)
  for (let game=0;game<target*2;game++) for (let point=0;point<4;point++) tied.award(game%2 as 0|1)
  expect(tied.tiebreak).toBe(true)
  for (let i=0;i<6;i++) { tied.award(0); tied.award(1) }
  tied.award(1)
  expect(tied.winner).toBeNull()
  tied.award(1)
  expect(tied.games).toEqual([target,target+1])
  expect(tied.winner).toBe(1)
})

it.each([0,Math.PI])('retains the lengths and support foot across a sprint and reversal (yaw %s)', yaw=>{
  const walk = new TennisLocomotion()
  const e: Entity = {x:0,y:0,z:9,id:'p0',kind:'player',yaw}
  for (let i=0;i<140;i++) {
    e.x += i<44 ? .095 : i<88 ? -.10 : 0
    e.z += i<44 ? .052 : i<88 ? -.038 : 0
    walk.update(e,1/60)
    const {legs} = solveTennisLegs(e,walk)
    const sole = (ankle: Vector3,pitch: number,z: number) => ankle.y-ankleHeight*Math.cos(pitch)-z*Math.sin(pitch)
    expect(legs.some(({ankle,pitch})=>Math.abs(sole(ankle,pitch,pitch<0 ? heelPivot : toePivot))<.001)).toBe(true)
    for (const {hip,knee,ankle,pitch} of legs) {
      expect(hip.distanceTo(knee)).toBeCloseTo(thighLength,8)
      expect(knee.distanceTo(ankle)).toBeCloseTo(calfLength,8)
      expect(sole(ankle,pitch,heelPivot)).toBeGreaterThanOrEqual(-1e-8)
      expect(sole(ankle,pitch,toePivot)).toBeGreaterThanOrEqual(-1e-8)
    }
  }
})

const config: GameConfig = {sport:'tennis',mode:'quick',difficulty:'normal',doubles:false,
  tennisGames:2,players:[{id:'p0',name:'Sol',color:'#caeb54'}]}
const serve = {kind:'serve',power:.7,aim:-1,spin:0}
it('has the CPU serve physically, win a short set and present both results',()=>{
  vi.spyOn(Math,'random').mockReturnValue(.5)
  const game = createGame(config)
  let served = false
  for (let i=0;i<120*65 && !game.frame().finished;i++) {
    const f = game.frame(), hit = f.tennis?.impact
    if (hit?.player===1) {
      expect(hit.kind).toBe('serve')
      expect(hit.racketVelocity).toBeDefined()
      expect(hit.position.y).toBeGreaterThan(1.99)
      served = true
    }
    if (f.activePlayer===0 && /^(First|Second) serve$/.test(f.status.en)) game.act(0,serve)
    game.step(1/120)
  }
  expect(served).toBe(true)
  const outcome = game.frame()
  expect(outcome.finished).toBe(true)
  expect(outcome.tennis?.presentation?.winner).toBe(1)
  expect(tennisResultWon(outcome,0)).toBe(false)
  expect(tennisResultWon(outcome,1)).toBe(true)
  const a = animateTennisResult(outcome,.7,0), b = animateTennisResult(outcome,.7,1)
  expect(a.entities[0].action).toBe('tennis-defeat')
  expect(a.entities[1].action).toBe('tennis-victory')
  expect(a.entities[1].arm).not.toEqual(b.entities[1].arm)
})

it.each([
  ['flat','forehand',false],['backhand','backhand',true],['topspin','topspin',false],
  ['slice','slice',false],['lob','lob',false],['drop','drop',false],
  ['volley','volley',false],['backVolley','volley',true],['smash','smash',false],
] as const)('measures a CPU %s as a real %s through string contact', (kind, expected, backhand)=>{
  const at = (time:number)=>worldRacket(solveArm(robotPose({kind:kind as RobotStroke,aim:0,impactAt:0},time)),new Vector3(),0)
  const frame = at(0), normal = new Vector3(0,0,1).applyQuaternion(frame.rotation)
  const from = frame.center.clone().addScaledVector(normal,.25), to = frame.center.clone().addScaledVector(normal,.05)
  const contact = sweepStrings(from,to,at(-8),frame,1/120)!
  expect(contact).not.toBeNull()
  const past = at(-33)
  contact.velocity.copy(contact.string).applyQuaternion(frame.rotation).add(frame.center)
    .sub(contact.string.clone().applyQuaternion(past.rotation).add(past.center)).divideScalar(.033)
  const ball = makeBall()
  ball.velocity.z = -10
  expect(readStroke(contact,ball,new Vector3(),'right',1,false,expected==='volley')).toMatchObject({kind:expected,backhand})
})
