import { TennisLocomotion } from '../src/render/tennisLocomotion'
import { heelPivot, toePivot } from '../src/render/tennisFoot'
import { it,expect } from 'vitest'
import { Quaternion, Vector3 } from 'three'
import { GripFusion } from '../src/motion/fusion'
import { flatPhone, stringsToPhone } from '../src/motion/grip'
import { baseballBat, baseballRadius } from '../src/core/baseballBat'
import { baseballPlateZ } from '../src/core/baseballField'
import { createGame, pitchDuration } from '../src/games/baseball'
import { pathRuling, occupy, advanceAward, automaticSteal, countsBeforeThird, forceActive, infieldFly, pitchCall, strikeZone, winningRuns } from '../src/games/baseballRules'
import type { GameConfig } from '../src/core/types'

const config: GameConfig = {sport:'baseball',mode:'quick',difficulty:'normal',doubles:false,
  players:['A','B'].map(id=>({id,name:id,color:'#229944'}))}
const gameOf = (regular=false) => createGame({...config,baseballInnings:1,baseballRules:regular?'regular':'arcade'})
function send(game: ReturnType<typeof gameOf>, power = .5) {
  const pitcher = game.frame().baseball!.scoreboard!.half === 'top' ? 1 : 0
  game.act(pitcher, { kind: 'pitch', aim: 0, power, spin: 0 })
  expect(game.frame().baseball!.phase).toBe('pitch')
  game.step(1.2)
  const frame = game.frame()
  if (!frame.finished) game.step(1.8)
  return frame
}
function startExtraInnings() {
  const game = gameOf(true)
  for(let half=0;half<18;half++){
    const board=game.frame().baseball!
    expect(board.scoreboard!.inning).toBe(1+Math.floor(half/2))
    expect(board.battingOrder).toBe(1+(Math.floor(half/2)*3)%9)
    expect(board.scoreboard!.bases).toEqual([false,false,false])
    for(let i=0;i<9;i++)send(game)
  }
  return game
}
it('plays nine innings and puts the previous batter at second in each extra half', () => {
  const game = startExtraInnings()
  expect(game.frame().baseball).toMatchObject({automaticRunner:9,battingOrder:1,scoreboard:{inning:10,bases:[false,true,false]}})
  for(let i=0;i<9;i++)send(game)
  expect(game.frame().baseball).toMatchObject({automaticRunner:9,scoreboard:{half:'bottom',bases:[false,true,false]}})
  expect(game.frame().finished).toBe(false)
})
it('uses a plate-sized strike zone including tangency and excludes the rounded corner',()=>{
  expect(strikeZone(.18+baseballRadius,1,true)).toBe(true)
  expect(strikeZone(.24,1.34,true)).toBe(false)
  expect(strikeZone(.4,1,false)).toBe(true)
})
it('calls a strike in regular play when the old aim would have targeted the batter', () => {
  const game = gameOf(true)
  game.act(1, { kind: 'pitch', aim: -.41, loft: -.3, power: .5, spin: 1 })
  game.step(1.2)
  expect(game.frame().baseball).toMatchObject({
    result: 'strike', battingOrder: 1, scoreboard: { balls: 0, strikes: 1, bases: [false, false, false] },
  })
})
it.each([
  ['foul','foul',true],['foulBunt','out',true],['tip','foul',false],['tip','out',true],
  ['called','out',true],['swing','liveThird',false],['ball','walk',true]
] as const)('resolves %s at full count as %s (caught %s)',(event,call,caught)=>{
  expect(pitchCall(event,3,2,1,false,caught)).toBe(call)
})
it('keeps the third strike live with first occupied only with two outs',()=>{
  expect(pitchCall('swing',1,2,1,true,false)).toBe('out')
  expect(pitchCall('swing',1,2,2,true,false)).toBe('liveThird')
})
it('removes the force after a trailing out',()=>{
  expect(forceActive(3,[true,true,true],new Set())).toBe(true)
  expect(forceActive(3,[true,true,true],new Set(['r1']))).toBe(false)
  expect(forceActive(2,[false,true,false],new Set())).toBe(false)
})
it('scores only before a timing out and never on a force or third out before first',()=>{
  expect(countsBeforeThird(1,2,'force')).toBe(false)
  expect(countsBeforeThird(1,2,'beforeFirst')).toBe(false)
  expect(countsBeforeThird(1,2,'missedBase')).toBe(false)
  expect(countsBeforeThird(1,2,'tag')).toBe(true)
  expect(countsBeforeThird(2,2,'tag')).toBe(false)
})
it('limits the winning run except on an over-the-fence home run',()=>{
  expect(winningRuns(3,-1,true,false)).toBe(2)
  expect(winningRuns(4,0,true,true)).toBe(4)
})
it('distinguishes an ordinary infield fly from a bunt, line drive, difficult catch or two outs',()=>{
  const bases=[true,true,false]
  expect(infieldFly(bases,1,false,6,true)).toBe(true)
  expect(infieldFly(bases,1,true,6,true)).toBe(false)
  expect(infieldFly(bases,2,false,6,true)).toBe(false)
  expect(infieldFly(bases,0,false,2,true)).toBe(false)
  expect(infieldFly(bases,0,false,6,false)).toBe(false)
})
it('awards runners without adding a batter and avoids stealing an occupied base',()=>{
  const bases=[true,false,true]
  expect(automaticSteal(bases,1,1,1)).toBe(true)
  expect(advanceAward(bases,1)).toBe(1)
  expect(bases).toEqual([false,true,false])
  expect(automaticSteal(bases,1,1,1)).toBe(false)
})
it('samples a short real trail and clears it after the pitch',()=>{
  const game=gameOf()
  game.act(1,{kind:'pitch',power:.5,aim:0,spin:0})
  game.step(.2)
  const frame=game.frame()
  expect(frame.baseball!.trail).toHaveLength(10)
  expect(frame.entities[0]).toMatchObject(frame.baseball!.trail!.at(-1)!)
  game.step(1)
  expect(game.frame().baseball!.trail).toHaveLength(0)
})

// Approximate frontal projections from a two-handed grip. Depth and timing are synthetic.
for(const hand of ['right','left'] as const) {
  const mirror=hand==='right'?1:-1
  const phone=(roll:number,yaw:number)=>new Quaternion().setFromAxisAngle(new Vector3(0,1,0),yaw*mirror)
    .multiply(new Quaternion().setFromAxisAngle(new Vector3(0,0,1),roll*mirror))
  const load=phone(-.68,.14), impact=phone(1.27,.06), finish=phone(.42,1.46)
  it('replays gyro samples from flat calibration through three grip phases '+hand,()=>{
    const game=gameOf(), fusion=new GripFusion(true)
    let last=flatPhone.clone(), now=0
    const feet=new TennisLocomotion()
    const turns:number[]=[], grip:Vector3[]=[]
    function post(q:Quaternion) {
      const diff=last.clone().invert().multiply(q)
      const rotation=new Vector3(diff.x,diff.y,diff.z).setLength(2*Math.acos(Math.min(1,diff.w))*180/Math.PI*120)
      last=q.clone()
      now+=1000/120
      const pose=fusion.update({rotation,gravity:null,orientation:null,t:now,linear:{x:0,y:0,z:0}},hand)
      if(pose) game.track!(0,pose,now)
      game.step(1/120,now)
      if (now>840) {
        const hitter=game.frame().entities[1]
        feet.update(hitter,1/120)
        for(const foot of feet.feet) for(const end of [heelPivot,toePivot]){
          expect(Math.abs(Math.abs(foot.x+Math.sin(foot.yaw)*end)-.69)).toBeLessThan(.36)
          expect(Math.abs(foot.z+Math.cos(foot.yaw)*end-6.015)).toBeLessThan(.635)
        }
        turns.push(hitter.baseballBat!.turn!)
        grip.push(new Vector3().copy(hitter.baseballBat!.position))
      }
    }
    for(let i=0;i<100;i++)post(flatPhone)
    for(const to of [load,impact,finish]) {
      const from=last.clone()
      for(let i=1;i<=38;i++)post(from.clone().slerp(to,i/38))
      post(to);post(to)
      const hitter=game.frame().entities.find(e=>e.id==='batter')!
      const axis=new Vector3(0,0,1).applyQuaternion(hitter.baseballBat!.rotation)
      expect(axis.angleTo(new Vector3(0,1,0).applyQuaternion(to))).toBeLessThan(.02)
      const [a,b]=hitter.hands!
      expect(new Vector3().copy(a.wrist).distanceTo(b.wrist)).toBeCloseTo(.12,3)
    }
    expect(Math.max(...turns)-Math.min(...turns)).toBeGreaterThan(.45)
    expect(Math.max(...grip.slice(1).map((point,i)=>point.distanceTo(grip[i])))).toBeLessThan(.10)
    expect(grip[39].distanceTo(grip[79])).toBeGreaterThan(.24)
  })
  it('contacts once with a two-handed swing '+hand,()=>{
    let hits=0
    for(let i=0;i<20;i++){
      const game=gameOf()
      const power = .35 + (i % 5) * .075
      game.act(1,{kind:'pitch',power,aim:0,spin:0})
      const center=pitchDuration('fastball',power)-.035+(i%4-1.5)*.009
      for(let j=0;j<125;j++){
        const t=j/120, progress=(t-center)/.20
        const phoneQ=progress<=0 ? load.clone().slerp(impact,Math.max(0,progress+1)) : impact.clone().slerp(finish,Math.min(progress,1))
        const q=phoneQ.multiply(stringsToPhone(hand))
        game.track!(0,{time:t*1000,hand,q,omega:{x:0,y:0,z:Math.abs(progress)<1?mirror*9:0},
          acceleration:{x:0,y:0,z:0},epoch:1},t*1000)
        game.step(1/120,t*1000)
      }
      const pulses=game.drainBaseballContacts!()
      expect(pulses.length).toBeLessThanOrEqual(1)
      hits+=pulses.length
    }
    console.info('Two-handed sweep',hand,hits)
    expect(hits).toBeGreaterThanOrEqual(19)
  })
}

it('separates interference, delayed protection and an immediate obstruction award',()=>{
  expect(pathRuling(false,true,false,false,false,false)).toBe('interference')
  expect(pathRuling(false,true,true,false,false,false)).toBe('live')
  expect(pathRuling(false,false,false,true,false,false)).toBe('interference')
  expect(pathRuling(false,false,false,false,true,false)).toBe('delayed')
  expect(pathRuling(false,false,false,false,true,true)).toBe('obstruction')
  const bases=[true,true,true]
  expect(occupy(bases,1)).toBe(1)
})
it('advances on a reversed delivery with runners, without adding a ball or changing the batter', () => {
  const game = startExtraInnings()
  const signal = (time: number, z: number) => game.track!(1, {
    time, epoch: 1, hand: 'right', q: flatPhone, omega: { x: 0, y: 0, z: 0 }, acceleration: { x: 0, y: 0, z },
  }, time)
  signal(600_000, -7)
  signal(600_030, 2.7)
  signal(600_060, -6)
  expect(game.frame().baseball).toMatchObject({ phase: 'dead', call: { en: 'Balk · advance one base' },
    battingOrder: 1, scoreboard: { balls: 0, strikes: 0, bases: [false, false, true] } })
})
it('does not call a balk on reconnection or a pause in preparation', () => {
  const game = startExtraInnings()
  const pose = { epoch: 1, hand: 'right' as const, q: flatPhone, omega: { x: 0, y: 0, z: 0 } }
  for (const [time, z, epoch] of [
    [600_000, -7, 1], [600_030, 2.7, 1], [600_060, -6, 2],
    [600_100, -7, 2], [600_130, 2.7, 2], [601_300, -6, 2],
  ]) game.track!(1, { ...pose, epoch, time, acceleration: { x: 0, y: 0, z } }, time)
  expect(game.frame().baseball).toMatchObject({ phase: 'ready', scoreboard: { bases: [false, true, false] } })
})
it('times the fixed-step pitch by power for every legacy kind', () => {
  const settleTimes = [.15, .55, .9].map(power => {
    const duration = pitchDuration('fastball', power)
    for (const kind of ['curve', 'screwball', 'splitter', undefined] as const)
      expect(pitchDuration(kind, power)).toBe(duration)

    const game = gameOf()
    game.act(1, { kind: 'pitch', aim: 0, spin: 0, power })
    let ticks = 0
    let before=game.frame().entities[0]
    while (game.frame().entities[0].z < baseballPlateZ && ticks < 180) {
      before=game.frame().entities[0]
      game.step(1 / 120)
      ticks++
    }
    const after=game.frame().entities[0]
    expect(after.z).toBeGreaterThanOrEqual(baseballPlateZ)
    const fraction=(baseballPlateZ-before.z)/(after.z-before.z)
    expect(after.x).toBeCloseTo(0,6)
    expect(before.y+(after.y-before.y)*fraction).toBeCloseTo(1.10,3)
    expect(Math.abs(ticks / 120 - duration)).toBeLessThan(1 / 120 + 1e-8)
    return ticks
  })
  expect(settleTimes[0]).toBeGreaterThan(settleTimes[1])
  expect(settleTimes[1]).toBeGreaterThan(settleTimes[2])
})

it('receives pitches of different speeds and keeps each ball in the pocket through the call', () => {
  for (const power of [.15, .5, .95]) {
    const game = gameOf()
    game.act(1, { kind: 'pitch', aim: 0, power, spin: 0 })
    for (let i = 0; i < 140 && game.frame().baseball!.phase === 'pitch'; i++) game.step(1 / 120)
    expect(game.frame().baseball?.result).toBe('strike')
    for (let i = 0; i < 6; i++) {
      const frame = game.frame()
      expect(frame.baseball?.possession).toBe('catcher')
      const pocket = frame.entities.find(entity => entity.id === 'catcher')!.baseballGlove!
      expect(frame.entities[0]).toMatchObject(pocket)
      game.step(.1)
    }
    expect(game.drainBaseballSounds!().filter(event => event.kind === 'glove')).toHaveLength(1)
  }
})

it('preserves the last lineup while the third out is on screen and switches under cover',()=>{
  const game=gameOf()
  for(let i=0;i<9;i++){
    game.act(1,{kind:'pitch',aim:0,loft:-.2,power:.5,spin:0})
    game.step(.5)
    expect(game.frame().entities.find(e=>e.id==='pitcher')!.faceKey).toBe('B')
    game.step(.5)
    if(i<8) game.step(1.82)
  }
  expect(game.frame().baseball!.scoreboard!.half).toBe('bottom')
  expect(game.frame().entities.find(e=>e.id==='pitcher')!.faceKey).toBe('B')
  game.step(1.7)
  expect(game.frame().baseball!.resetFade).toBeGreaterThan(.98)
  game.step(.05)
  expect(game.frame().entities.find(e=>e.id==='pitcher')!.faceKey).toBe('A')
  expect(game.frame().baseball!.resetFade).toBeGreaterThan(.9)
})

for (const hand of ['right','left'] as const) {
  it('keeps the whole bat outside the torso and the throwing hand clear for '+hand,()=>{
    const game=gameOf()
    for(let i=0;i<360;i++) {
      const q=new Quaternion().setFromAxisAngle(new Vector3(0,1,0),i*Math.PI/90)
        .multiply(new Quaternion().setFromAxisAngle(new Vector3(1,0,0),Math.sin(i*.07)*1.5))
      const pose={hand,time:i*10,epoch:1,q,acceleration:{x:0,y:0,z:0},omega:{x:0,y:1,z:0}}
      for(const player of [0,1]) game.track!(player,pose,i*10)
      game.step(.01,i*10)
      const [_,b,p]=game.frame().entities
      expect(Math.sign(b.yaw!-Math.PI)).toBe(hand==='right'?-1:1)
      const bat=b.baseballBat!
      const axis=new Vector3(0,0,1).applyQuaternion(bat.rotation)
      const t=Math.max(-baseballBat.lowerHand,Math.min(baseballBat.tip-baseballBat.lowerHand,-(bat.position.x*axis.x+bat.position.z*axis.z)/Math.max(1e-8,axis.x**2+axis.z**2)))
      const near=axis.multiplyScalar(t).add(bat.position)
      expect(Math.hypot(near.x,near.z)).toBeGreaterThan(.35)
      for(const arm of b.hands!)expect(new Vector3().copy(arm.wrist).distanceTo(arm.shoulder)).toBeLessThan(.7)
      const wrist=p.hands![hand==='right'?1:0].wrist
      expect(Math.hypot(wrist.x,wrist.z)).toBeGreaterThan(.35)
    }
  })
  for(const tilt of [-1.12,0,.84]) it('requires world descent after gyro calibration '+hand+' at '+tilt,()=>{
    function run(x:number,y:number,z:number,spin=0){
      const game=gameOf(), fusion=new GripFusion(true)
      let tick=0
      const post=(rotation:Vector3,linear:Vector3)=>{
        const t=++tick*10
        const pose=fusion.update({rotation,linear,gravity:null,orientation:null,t},hand)
        if(pose) game.track!(1,pose,t)
        game.step(.01,t)
      }
      for(let i=0;i<100;i++)post(new Vector3(),new Vector3())
      for(let i=0;i<40;i++)post(new Vector3(tilt*180/Math.PI/.4,0,0),new Vector3())
      const mount=flatPhone.clone().multiply(new Quaternion().setFromAxisAngle(new Vector3(1,0,0),tilt)).invert()
      for(let i=0;i<15;i++)post(new Vector3(0,0,spin),new Vector3(x,y,z).applyQuaternion(mount))
      return game.frame(true).baseball!.diagnostics!.pitch!
    }
    for(const [x,y,z,spin] of [[0,6,0],[0,0,9],[0,0,-8],[9,0,0],[-8,0,0],[0,0,0,180],[0,-.2,0]])
      expect(run(x,y,z,spin).stage).not.toBe('released')
    const soft=run(0,-1.15,0), left=run(-3,-13,0,50), right=run(3,-13,0,-50)
    for(const p of [soft,left,right])expect(p.stage).toBe('released')
    expect(soft.power).toBeLessThan(left.power)
    expect(right.power).toBeCloseTo(left.power, 1)
    for (const pitch of [soft, left, right])
      expect(pitch.plate).toMatchObject({ x: 0, y: 1.10, z: baseballPlateZ })
  })
}
