import { describe,expect,it } from 'vitest'
import * as THREE from 'three'
import { bowlingLane,bowlingPinBands } from '../src/core/bowling'
import type { GameConfig,GameFrame } from '../src/core/types'
import { createGame } from '../src/games/bowling'
import { bowlingBallGeometry,bowlingFingerHoles,bowlingPinGeometry } from '../src/render/bowlingEquipment'

describe('bowling equipment',()=>{
  it('keeps a round shell with three empty openings and a closed floor inside each bore',()=>{
    const geometry=bowlingBallGeometry()
    const shell=new THREE.MeshBasicMaterial()
    const interior=new THREE.MeshBasicMaterial({side:THREE.DoubleSide})
    const ball=new THREE.Mesh(geometry,[shell,interior])
    const r=bowlingLane.ballRadius
    const position=geometry.getAttribute('position'), point=new THREE.Vector3()
    for(let i=0;i<geometry.groups[0].count;i++)
      expect(Math.abs(point.fromBufferAttribute(position,i).length()-r)).toBeLessThan(1e-6)
    const check=(direction:THREE.Vector3)=>{
      const ray=new THREE.Raycaster(direction.clone().multiplyScalar(.5),direction.clone().negate())
      return ray.intersectObject(ball)[0]
    }
    for(const direction of [new THREE.Vector3(1,0,0),new THREE.Vector3(0,1,0),new THREE.Vector3(0,-1,0)]) {
      const touch=check(direction)
      expect(touch?.face?.materialIndex).toBe(0)
      expect(touch.point.length()).toBeCloseTo(r,3)
    }
    for(const hole of bowlingFingerHoles) {
      const {x,z,depth}=hole
      const axis=new THREE.Vector3(x,Math.sqrt(r*r-x*x-z*z),z).normalize()
      const touch=check(axis)
      expect(touch?.face?.materialIndex).toBe(1)
      expect(touch.point.length()).toBeCloseTo(r-depth,2)
    }
    geometry.dispose();shell.dispose();interior.dispose()
  })

  it('renders the two bands on the neck of a continuous pin',()=>{
    const pin=bowlingPinGeometry()
    pin.computeBoundingBox()
    expect(pin.boundingBox!.max.y).toBeCloseTo(.423,4)
    expect(pin.boundingBox!.min.y).toBeCloseTo(0,4)
    const positions=pin.getAttribute('position'),colors=pin.getAttribute('color')
    const stripe=new THREE.Color('#c0192f')
    const rows=[...new Set(Array.from({length:positions.count},(_,i)=>i)
      .filter(i=>Math.abs(colors.getY(i)-stripe.g)<1e-5).map(i=>positions.getY(i)))]
    for(const [a,b] of bowlingPinBands) {
      expect(rows.some(y=>Math.abs(y-a)<1e-5)).toBe(true)
      expect(rows.some(y=>Math.abs(y-b)<1e-5)).toBe(true)
    }
    expect(rows.every(y=>bowlingPinBands.some(([a,b])=>y>=a-1e-5&&y<=b+1e-5))).toBe(true)
    pin.dispose()
  })
})

const config:GameConfig={sport:'bowling',players:[{id:'one',name:'Sol',color:'#bdf458'},{id:'two',name:'Mar',color:'#ab879a'}],
  mode:'quick',difficulty:'normal',doubles:false}
const pins=(frame:GameFrame)=>frame.entities.filter(e=>e.kind==='pin')
const roll={kind:'roll',power:.6,aim:0,spin:0}
it('retains the old scene until covered and reveals the next bowler with a complete rack',async()=>{
  const game=await createGame(config)
  try {
    const untilResult=()=>{
      for(let i=0;i<720;i++) {
        game.step(1/100)
        const f=game.frame()
        if(f.bowling?.phase==='result') return f
      }
      throw new Error('Delivery did not settle')
    }
    for(let attempt=0;attempt<2;attempt++) {
      game.act(0,{...roll,aim:1})
      const result=untilResult()
      expect(result.bowling?.call).toBe('gutter')
      let previous=result, covered=false, revealed=false
      for(let i=0;i<340;i++) {
        game.step(1/120)
        const f=game.frame(), b=f.bowling!
        if(b.turn===previous.bowling!.turn) expect(pins(f)).toEqual(pins(previous))
        else {
          expect(b.resetFade).toBe(1)
          expect(pins(f)).toHaveLength(10)
          expect(f.view).toBe('approach')
          expect(f.activePlayer).toBe(attempt)
          covered=true
        }
        if(covered && b.resetFade>0 && b.resetFade<1) revealed=true
        if(covered && b.phase==='reset') {
          game.act(attempt,roll)
          expect(game.frame().bowling?.phase).toBe('reset')
        }
        previous=f
        if(covered&&b.phase==='aim') break
      }
      expect(covered&&revealed).toBe(true)
      expect(previous.bowling?.resetFade).toBe(0)
    }
    expect(game.frame().activePlayer).toBe(1)
  } finally { game.dispose?.() }
})

it('rolls on the added wooden surface without registering a gutter',async()=>{
  const game=await createGame(config)
  try {
    expect(bowlingLane.halfWidth*2).toBe(1.50)
    expect(bowlingLane.foulLine-bowlingLane.headPin).toBeCloseTo(18.31)
    for(let i=0;i<30;i++) game.act(0,{kind:'bowl-shift',power:0,aim:1,spin:0})
    game.act(0,roll)
    for(let i=0;i<150;i++) game.step(1/120)
    const frame=game.frame(true)
    const ball=frame.entities.find(entity=>entity.kind==='ball')!
    expect(frame.bowling?.phase).toBe('rolling')
    expect(ball.x).toBeGreaterThan(.525)
    expect(ball.x).toBeLessThan(bowlingLane.halfWidth)
    expect(ball.y).toBeCloseTo(bowlingLane.ballRadius,2)
    expect(frame.bowling?.rollingContact).toBe(1)
    expect(frame.status.en).toBe('Ball in play')
  } finally { game.dispose?.() }
})
