import { expect, it } from 'vitest'
import { Quaternion, Vector3 } from 'three'
import type { GameConfig } from '../src/core/types'
import type { TennisEvent } from '../src/core/tennisEvents'
import { createGame } from '../src/games/tennis'
import { firstServeBounce, netTop, reboundFromNet, reboundInStadium, sweepTennisNet } from '../src/games/tennisCourt'
import { ballRadius, fly, launchMeasuredShot, makeBall } from '../src/games/tennisPhysics'
import { TennisScore, tennisScoreClips } from '../src/games/tennisScore'
import { tennisNetOffset } from '../src/render/tennisAppearance'
import { buildArena } from '../src/render/arenas'
import { fallbackAppearance } from '../src/characters/catalog'
import voice from '../src/audio/tennisVoiceClips.json'

const config: GameConfig = {sport:'tennis',mode:'quick',difficulty:'normal',doubles:false,
  players:[{id:'one',name:'Ana',color:'#bdf458'},{id:'two',name:'Luis',color:'#da835e'}]}

it('separates a fast mesh rebound, a dead ball and different tape deflections',()=>{
  const sample = (height: number, speed: number, spinX = 0) => {
    const hit = sweepTennisNet({x:0,y:height,z:.8},{x:0,y:height,z:-.8},ballRadius)
    expect(hit).toBeDefined()
    const v = {x:.15,y:0,z:-speed}, spin = {x:spinX,y:0,z:0}
    reboundFromNet(v,spin,hit!)
    return {hit,v,spin}
  }
  const mesh = sample(.70,18), dead = sample(.70,1.3)
  const tape = sample(1.047,18), grazing = sample(1.083,18), lowTape = sample(.96,18)
  expect(mesh.hit!.surface).toBe('mesh')
  expect(mesh.v.z).toBeGreaterThan(2)
  expect(dead.v.z).toBeLessThan(.1)
  expect(tape.hit!.surface).toBe('tape')
  expect(tape.v.y).toBeGreaterThan(1)
  expect(tape.v.y).toBeLessThan(3.5)
  expect(tape.v.z).toBeLessThan(0)
  expect(grazing.v.z).toBeLessThan(tape.v.z)
  expect(lowTape.v.z).toBeGreaterThan(4)
  expect(sample(1.047,18,80).v).not.toEqual(tape.v)
  expect(sweepTennisNet({x:0,y:1.13,z:.2},{x:0,y:1.13,z:-.2},ballRadius)).toBeUndefined()
  const over = sweepTennisNet({x:1,y:1.2,z:0},{x:1,y:.97,z:0},ballRadius)
  expect(over?.surface).toBe('tape')
  expect(over!.y).toBeCloseTo(netTop(1)+ballRadius+.026,3)
})

it.each([[.81,0,.1,'crosses'],[.13,0,0,'short'],[.80,-.81,0,'short'],[.65,-.44,-1,'short']] as const)
  ('makes the quality of the stroke determine whether it clears the net (%s %s %s)',(power,openness,brush,result)=>{
    const ball = makeBall()
    ball.position.set(1,1.18,8)
    launchMeasuredShot(ball,{kind:'forehand',power,openness,brush,aim:0,backhand:false,sideSpin:0,lobStyle:null},-1,4.115,1)
    let outcome = ''
    for (let i=0;i<320;i++) {
      const previous = ball.position.clone()
      fly(ball,1/120)
      if (sweepTennisNet(previous,ball.position,ballRadius) || (ball.position.y<ballRadius && ball.position.z>=0)) {
        outcome = 'short'; break
      }
      if (ball.position.z<-.4) { outcome = 'crosses'; break }
    }
    expect(outcome).toBe(result)
  })

it('replays a net serve only after a legal bounce in the diagonal box',()=>{
  expect(firstServeBounce(-2.2,5.1,1,true)).toBe('let')
  expect(firstServeBounce(2.2,5.1,-1,true)).toBe('let')
  expect(firstServeBounce(-2.2,5.1,1,false)).toBe('good')
  for (const [x,z] of [[2.2,5.1],[-2.2,-.4],[-5,4.2],[-2.2,7]])
    expect(firstServeBounce(x,z,1,true)).toBe('fault')
})

it('emits ordered effects at each physical bounce and announces the point in server order',()=>{
  const game = createGame(config)
  expect(game.drainTennisEvents!()).toEqual([{kind:'call',clips:['start']}])
  game.act(0,{kind:'serve',power:.6,aim:0,spin:0})
  const items = [...game.drainTennisEvents!()]
  expect(items.map(event=>event.kind)).toEqual(['live','strings'])
  for (let i=0;i<720 && !game.frame().tennis!.presentation?.bounceCall;i++) {
    game.step(1/120)
    items.push(...game.drainTennisEvents!())
  }
  const bounces = items.filter((event): event is Extract<TennisEvent,{speed:number}>=>event.kind==='bounce')
  expect(bounces).toHaveLength(2)
  expect(bounces[0].speed).toBeGreaterThan(bounces[1].speed)
  expect(bounces.every(event=>Math.abs(event.at.y-ballRadius)<.002)).toBe(true)
  expect(items.filter(event=>event.kind==='call').flatMap(event=>event.clips)).toEqual(['score-1-0'])
  expect(game.frame().entities.slice(0,2).map(entity=>entity.expression)).toEqual(['happy','frustrated'])
  expect(game.drainTennisEvents!()).toEqual([])
})

it.each(['win','lose'])('uses only the %s line on the match result',clip=>{
  const game = createGame({...config,tennisGames:1})
  const advance = (until: ()=>boolean) => {
    const events: TennisEvent[] = []
    for (let frame=0;frame<1400 && !until();frame++) {
      game.step(1/120)
      events.push(...game.drainTennisEvents!())
    }
    expect(until()).toBe(true)
    return events
  }
  const ready = () => game.frame().status.en==='First serve'
  game.drainTennisEvents!()
  for (let point=0;point<4;point++) {
    const serve = {kind:'serve',power:.6,aim:clip==='win' ? 0 : point%2 ? 1 : -1,spin:0}
    if (clip==='lose') {
      game.act(0,serve)
      const faults = advance(()=>game.frame().status.en==='Second serve')
      expect(faults).toContainEqual({kind:'call',clips:['fault']})
    }
    game.act(0,serve)
    const events = advance(point===3 ? ()=>game.frame().finished : ready)
    const spoken = events.filter(event=>event.kind==='call' || event.kind==='result')
    if (point===3) expect(spoken).toEqual([{kind:'result',clip}])
    else expect(spoken.some(event=>event.kind==='call' && event.clips.some(key=>key.startsWith('score-')))).toBe(true)
  }
})

it('makes a rapid racket swing audible without inventing a ball impact',()=>{
  const game = createGame(config)
  const events: TennisEvent[] = []
  for (let i=0;i<88;i++) {
    const time = i*1000/120
    const q = new Quaternion().setFromAxisAngle(new Vector3(0,1,0),Math.max(0,Math.min(.9,(i-18)*.075)))
    game.track!(1,{q,epoch:0,time,hand:'right',omega:{x:0,y:8,z:0},acceleration:{x:0,y:0,z:0}},time)
    game.step(1/120,time)
    events.push(...game.drainTennisEvents!())
  }
  expect(events.filter(event=>event.kind==='swing')).toHaveLength(1)
  expect(events.some(event=>event.kind==='strings')).toBe(false)
  expect(game.frame().tennis!.impact).toBeUndefined()
})

it('resolves a stadium collision with the corresponding material and anchors the net ripple at the posts',()=>{
  const material: string[] = []
  for (const y of [.5,2.4]) reboundInStadium({x:17,y,z:0},{x:20,z:0},ballRadius,kind=>material.push(kind))
  expect(material).toEqual(['wall','stands'])
  const ripple = {x:1,y:.84,age:0,strength:.8,direction:-1}
  expect(tennisNetOffset(1,.84,ripple)).toBeLessThan(-.2)
  expect(tennisNetOffset(1,.84,{...ripple,age:.38})).toBeCloseTo(0,2)
  expect(tennisNetOffset(6.395,1,ripple)).toBe(0)
  expect(buildArena('tennis').shadowTrees).toHaveLength(8)
})

it('announces deuce, advantage and match point from tennis scoring',()=>{
  const score = new TennisScore(1)
  for (let i=0;i<3;i++) { score.award(0); score.award(1) }
  expect(tennisScoreClips(score,0)).toEqual(['deuce'])
  expect(score.matchPoint).toBe(false)
  score.award(0)
  expect(tennisScoreClips(score,0)).toEqual(['advServer'])
  expect(tennisScoreClips(score,1)).toEqual(['advReceiver'])
  expect(score.matchPoint).toBe(true)
  score.award(0)
  expect(score.winner).toBe(0)
})

it('packs a single English announcer with non-overlapping score and result clips',()=>{
  let end = 0
  for (const [start,duration] of Object.values(voice)) {
    expect(start).toBeGreaterThanOrEqual(end)
    expect(duration).toBeGreaterThan(.1)
    end = start+duration
  }
  for (const key of ['advServer','score-1-2','number-61','win','lose']) expect(voice).toHaveProperty(key)
  for (const key of ['es','doubleBounce','match','victory','defeat']) expect(voice).not.toHaveProperty(key)
})

it('gives legacy entries a stable appearance based on identity',()=>{
  expect(fallbackAppearance('Lucía','woman')).toEqual(fallbackAppearance('Lucía','woman'))
  expect(fallbackAppearance('Lucía','woman')).not.toEqual(fallbackAppearance('Bruno','man'))
})

it('dissipates incoming energy across the tape and mesh',()=>{
  for(const height of [.60,.94,1.01,1.045,1.075]) for(const speed of [1,8,18,35]) for(const spin of [-150,0,150]){
    const hit=sweepTennisNet({x:0,y:height,z:.8},{x:0,y:height,z:-.8},ballRadius)!
    const v={x:0,y:0,z:-speed}
    reboundFromNet(v,{x:spin,y:spin,z:0},hit)
    expect(Math.hypot(v.x,v.y,v.z)).toBeLessThanOrEqual(speed+1e-8)
    expect(v.y).toBeLessThan(3.5)
  }
})
it('can drive long or wide, and brush the same drive shorter',()=>{
  function bounce(power:number,brush=0,aim=0){
    const ball=makeBall()
    ball.position.set(0,1.2,10)
    launchMeasuredShot(ball,{kind:brush?'topspin':'forehand',power,openness:0,brush,aim,backhand:false,sideSpin:0,lobStyle:null},-1,4.115,1)
    for(let i=0;i<400 && ball.position.y>ballRadius;i++){
      const before=ball.position.clone()
      fly(ball,1/240)
      expect(sweepTennisNet(before,ball.position,ballRadius)).toBeUndefined()
    }
    return ball.position
  }
  const flat=bounce(1.1),top=bounce(1.1,1)
  console.info('Drive depths',-flat.z,-top.z)
  expect(-flat.z).toBeGreaterThan(11.92)
  expect(-top.z).toBeLessThan(11.885)
  expect(-bounce(.7).z).toBeLessThan(11.885)
  expect(bounce(.85,0,1.35).x).toBeGreaterThan(4.15)
})
