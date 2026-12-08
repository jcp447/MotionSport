import { tennisResultWon } from '../games/tennisScore'
import { Quaternion, Vector3 } from 'three'
import type { GameFrame } from '../core/types'
import { volleyballHands } from '../motion/volleyballHands'
import { solveArm } from '../motion/arm'

const rest = {x:0,y:0,z:0}
const x = new Vector3(1,0,0), y = new Vector3(0,1,0), z = new Vector3(0,0,1)

export function animateTennisResult(frame: GameFrame, time: number, variant: number): GameFrame {
  const rise = Math.min(1,time*2.7), settled = Math.min(time,4)
  return {...frame,entities:frame.entities.map(entity=>{
    if (entity.kind !== 'player') return entity
    const slot = Number(entity.id.slice(1)), won = tennisResultWon(frame,slot)
    const hand = entity.arm?.hand ?? 'right', mirror = hand === 'right' ? 1 : -1
    const style = (variant+slot)%3
    const cheer = won ? Math.sin(settled*(style===0 ? 8 : 5))*.17 : 0
    const q = new Quaternion().setFromAxisAngle(x,(won ? .08 : .30)*rise)
      .multiply(new Quaternion().setFromAxisAngle(y,(style===1 ? .23 : -.13)*rise))
      .multiply(new Quaternion().setFromAxisAngle(z,mirror*((won ? -.88-style*.14 : .62+style*.12)*rise+cheer)))
    const arm = solveArm({ hand,epoch:0,time,q,omega:rest,acceleration:rest })
    const hop = won && style !== 2 ? Math.pow(Math.max(0,Math.sin(settled*6.2)),1.6)*rise*.28*Math.max(0,1-time/4) : 0
    return {...entity,arm,y:entity.y+hop,action:won ? 'tennis-victory' : 'tennis-defeat'}
  })}
}

export function animateVolleyballResult(frame: GameFrame,time: number,variant: number): GameFrame {
  const winner=frame.volleyball?.winner
  return {...frame,entities:frame.entities.map(entity=>{
    if (entity.kind!=='player' || winner===undefined) return entity
    const slot=Number(entity.id.slice(1)), won=slot%2===winner
    const style=(variant+slot)%3
    const rise=Math.min(1,time*3)
    const leap=won && style!==2 ? Math.max(0,Math.sin(time*(style===0?7:5)))**1.5*.24*rise*Math.max(0,1-time/4) : 0
    return {...entity,y:leap,airborne:leap>.002,crouch:won ? 0 : .065*rise,
      hands:volleyballHands(won ? 'block' : 'ready',won ? 0 : .065*rise,undefined,0,
        won ? -.54*(1-rise)+Math.sin(time*(style===1?8:4))*.06 : -.19*rise),
      action:won?'volleyball-victory':'volleyball-defeat' }
  })}
}
