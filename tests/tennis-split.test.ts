import { expect, it } from 'vitest'
import { courtViewports, usesSplitTennis } from '../src/render/courtViewports'
import type { Entity, GameConfig } from '../src/core/types'
import { tennisHandleTail, tennisColors } from '../src/render/tennisAppearance'
import { TennisLocomotion } from '../src/render/tennisLocomotion'

const players = [{id:'phone-a',name:'Ana',color:'#9fbd42'},{id:'phone-b',name:'Leo',color:'#dc8e6e'}]
const config: GameConfig = {sport:'tennis',mode:'quick',difficulty:'normal',doubles:false,players}
const peers = players.map(({id})=>({id,connected:true}))

it('splits only a match between two connected singles players using phones',()=>{
  expect(usesSplitTennis(config,peers)).toBe(true)
  expect(usesSplitTennis(config,peers.slice(0,1))).toBe(false)
  expect(usesSplitTennis(config,[peers[0],{...peers[1],connected:false}])).toBe(false)
  expect(usesSplitTennis({...config,mode:'training'},peers)).toBe(false)
  expect(usesSplitTennis({...config,doubles:true},peers)).toBe(false)
  expect(usesSplitTennis({...config,players:[players[0],{...players[1],id:'local'}]},peers)).toBe(false)
  expect(usesSplitTennis({...config,sport:'badminton'},peers)).toBe(false)
})

it('tiles one buffer in either orientation, including an odd pixel at the divider',()=>{
  expect(courtViewports(1061,533,true)).toEqual([
    {x:0,y:0,width:530,height:533},{x:530,y:0,width:531,height:533},
  ])
  expect(courtViewports(421,445,true)).toEqual([
    {x:0,y:0,width:421,height:222},{x:0,y:222,width:421,height:223},
  ])
  expect(courtViewports(421,445,false)).toEqual([{x:0,y:0,width:421,height:445}])
})

it.each([0,Math.PI])('turns towards the run and returns smoothly to the racket stance from yaw %s',court=>{
  const runner = new TennisLocomotion()
  const player: Entity = {id:'p0',kind:'player',x:0,z:10,y:0,yaw:court}
  const seconds = 1/60
  runner.update(player,seconds)
  for (let i=0;i<32;i++) {
    const previous = runner.yaw
    player.x += .07
    runner.update(player,seconds)
    expect(Math.abs(runner.yaw-previous)).toBeLessThan(.18)
  }
  expect(Math.sin(runner.yaw)).toBeGreaterThan(.97)
  expect(runner.forward).toBeGreaterThan(3.9)
  for (let i=0;i<28;i++) {
    const previous = runner.yaw
    player.x += .03
    runner.update(player,seconds,true)
    expect(Math.abs(runner.yaw-previous)).toBeLessThan(.18)
  }
  expect(Math.cos(runner.yaw-court)).toBeGreaterThan(.997)
})

it('uses a neutral white seam and a red panel with very little green and blue',()=>{
  expect(tennisColors.lime).toBe('#e9fb67')
  expect(tennisColors.seam).toBe('#ffffff')
  const [red,green,blue] = tennisColors.red.match(/\w{2}/g)!.map(v=>parseInt(v,16))
  expect(red).toBeGreaterThan(150)
  expect(red).toBeLessThan(220)
  expect(Math.max(green,blue)).toBeLessThan(36)
  expect(tennisHandleTail).toBeLessThan(.05)
})
