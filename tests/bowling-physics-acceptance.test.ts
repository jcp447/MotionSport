import { mkdirSync,writeFileSync } from 'node:fs'
import { dirname } from 'node:path'
import { expect,it } from 'vitest'
import { bowlingLane } from '../src/core/bowling'
import type { GameConfig,GameEngine } from '../src/core/types'
import { createGame } from '../src/games/bowling'

const config:GameConfig={sport:'bowling',players:[{id:'local',name:'Sol',color:'#bdf458'}],mode:'quick',difficulty:'normal',doubles:false}
const aim=(side:number,turn:number)=>({side,turn})
const lanes=[aim(0,0),aim(0,.14),aim(0,-.14),aim(.29,-.46),aim(-.29,.46),aim(.36,.60),aim(-.36,-.60),aim(.18,-.22)]
const setup=[.28,-.35,.49,-.53,.39,-.44] as const
const powers=[.14,.44,.74,1]
const spins=[-.84,0,.84]
const physicsLimit=bowlingLane.halfWidth+bowlingLane.gutterWidth
const ball=(g:GameEngine)=>g.frame(true).entities.find(e=>e.kind==='ball')
const state=(g:GameEngine)=>g.frame(true).bowling!

function proceed(g:GameEngine,phase:'aim'|'result') {
  let pit=false, belowFloor=false
  for(let n=0;n<600;n++) {
    g.step(1/40)
    const snapshot=g.frame(true)
    const sphere=snapshot.entities.find(e=>e.kind==='ball')
    if(sphere) {
      pit ||= sphere.z<bowlingLane.deckEnd && sphere.y<-.12
      belowFloor ||= sphere.z>bowlingLane.deckEnd+.24 &&
        Math.abs(sphere.x)<bowlingLane.halfWidth-.13 && sphere.y<bowlingLane.ballRadius-.012
    }
    if(snapshot.bowling?.phase===phase) return {state:snapshot.bowling,pit,belowFloor,seconds:(n+1)/40}
  }
  throw new Error('Physics did not settle to '+phase)
}

it('contains all pins and records physical results for 144 varied deliveries including retained racks',async()=>{
  const results=[]
  for(const [i,lane] of lanes.entries()) for(const [p,power] of powers.entries()) for(const spin of spins) {
    const rack=[[undefined],...[setup[(i+p)%setup.length],setup[(i+p+2)%setup.length]].map(shot=>[shot])]
    for(const [ind,[first]] of rack.entries()) {
      // The first pass covers every combination with a full rack. The
      // additional 48 cases start after a physical first shot.
      if(ind>0 && (i+p+(spin===0?0:1))%4!==0) continue
      const g=await createGame(config)
      try {
        let before=state(g).players[0].frames[0]?.length??0
        if(first!==undefined) {
          g.act(0,{kind:'roll',power:.69,aim:first,spin:0})
          const initial=proceed(g,'result').state
          if(initial.knocked===10 || initial.knocked===0) continue
          proceed(g,'aim')
          before=state(g).players[0].frames[0].length
        }
        const count=g.frame(true).entities.filter(e=>e.kind==='pin').length
        for(let shift=0;shift<Math.round(Math.abs(lane.side)/.027);shift++)
          g.act(0,{kind:'bowl-shift',power:0,aim:Math.sign(lane.side),spin:0})
        g.act(0,{kind:'roll',power,aim:lane.turn,spin})
        const {state:result,pit,belowFloor,seconds}=proceed(g,'result')
        const d=result.debug!
        results.push({first,previousBalls:before,count,power,direction:lane.turn,offset:lane.side,spin,
          knocked:result.knocked,call:result.call??null,pit,pinsInPit:d.inPit,ballBelowPlayingField:belowFloor,seconds,
          peakPinSpeed:d.peakPinSpeed,maxPinX:d.maximumPinX,maxPenetration:d.maximumPenetration,
          floorPenetration:d.floorPenetration,contactEnergy:d.pinEnergy,contacts:d.contacts})
      } finally {g.dispose?.()}
    }
  }
  const summary={shots:results.length,full:results.filter(x=>x.count===10).length,partial:results.filter(x=>x.count<10).length,
    strikes:results.filter(x=>x.call==='strike').length,spares:results.filter(x=>x.call==='spare').length,
    gutters:results.filter(x=>x.call==='gutter').length,ballInPit:results.filter(x=>x.pit).length,
    pinsInPit:results.filter(x=>x.pinsInPit>0).length,
    maxPinX:Math.max(...results.map(x=>x.maxPinX)),maxPinSpeed:Math.max(...results.map(x=>x.peakPinSpeed)),
    maxPenetration:Math.max(...results.map(x=>x.maxPenetration)),floorPenetration:Math.max(...results.map(x=>x.floorPenetration))}
  console.log('Bowling stable rack',JSON.stringify(summary))
  const path=process.env.MOTIONSPORT_BOWLING_REPORT
  if(path) {
    mkdirSync(dirname(path),{recursive:true})
    writeFileSync(path,JSON.stringify({summary,shots:results},null,2)+'\n')
  }
  expect(summary.shots).toBeGreaterThanOrEqual(125)
  expect(summary.partial).toBeGreaterThanOrEqual(25)
  expect(summary.strikes).toBeGreaterThan(0)
  expect(summary.gutters).toBeGreaterThan(0)
  expect(summary.ballInPit).toBeGreaterThan(95)
  expect(summary.pinsInPit).toBeGreaterThan(10)
  expect(results.every(r=>r.knocked<=r.count&&(!r.ballBelowPlayingField))).toBe(true)
  expect(summary.maxPinX).toBeLessThan(physicsLimit+.013)
  expect(summary.floorPenetration).toBeLessThan(.012)
  expect(summary.maxPenetration).toBeLessThan(.015)
},360_000)

it('keeps the same visual ball position on the release tick from either hand',async()=>{
  const game=await createGame(config)
  try {
    for(const handed of [1,-1]) {
      game.act(0,{kind:'bowl-grip',power:0,aim:handed,spin:0})
      const before=ball(game)!
      expect(state(game).held).toBe(true)
      game.act(0,{kind:'roll',power:.44,aim:1,spin:0,loft:0})
      const after=ball(game)!
      expect(Math.hypot(before.x-after.x,before.y-after.y,before.z-after.z)).toBeLessThan(.003)
      proceed(game,'result')
      proceed(game,'aim')
    }
  } finally {game.dispose?.()}
})
