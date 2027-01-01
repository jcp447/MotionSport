import {it,expect} from 'vitest'
import {countdownAt,missingPlayer} from '../src/ui/MatchGate'
it('waits for every selected handset, ignoring spectators and local camera seats',()=>{
  const seats=['local','camera-2','ana','leo'].map(id=>({id,name:id,color:'#333333'}))
  const peers=seats.slice(2).map(p=>({...p,calibrated:true,connected:true,rtt:null,loss:0}))
  expect(missingPlayer(seats,peers)).toBeUndefined()
  expect(missingPlayer(seats,peers.slice(0,1))).toEqual({name:'leo',offline:true})
  peers[0].calibrated=false
  expect(missingPlayer(seats,peers)).toEqual({name:'ana',offline:false})
  expect(missingPlayer(seats.slice(0,2),peers)).toBeUndefined()
})
it('includes GO before accepting any actions',()=>{
  expect([0,999,1000,2000,3000,3479,3480].map(countdownAt)).toEqual([3,3,2,1,0,0,null])
})
