import { expect, it } from 'vitest'
import { Euler, Vector3 } from 'three'
import type { Entity } from '../src/core/types'
import { ankleHeight, heelPivot, tennisFootGeometry, toePivot } from '../src/render/tennisFoot'
import { calfLength, solveTennisLegs, TennisLocomotion, thighLength } from '../src/render/tennisLocomotion'

const athlete: Entity = {id:'p0',kind:'player',x:0,y:0,z:0,yaw:0}
const soleHeight = (ankle: Vector3,pitch: number,z: number) => ankle.y-ankleHeight*Math.cos(pitch)-z*Math.sin(pitch)

it('has an elongated foot with distinct narrower heels and wider forefeet',()=>{
  const geometry = tennisFootGeometry()
  geometry.computeBoundingBox()
  const bounds = geometry.boundingBox!
  const size = bounds.getSize(new Vector3())
  expect(size.z).toBeCloseTo(toePivot-heelPivot)
  expect(size.z/size.x).toBeGreaterThan(1.8)
  const p = geometry.getAttribute('position')
  const halfWidth = (depth:number) => Math.max(...Array.from({length:p.count},(_,i)=>
    Math.abs(p.getZ(i)-depth)<.001 ? Math.abs(p.getX(i)) : 0))
  expect(halfWidth(.152)).toBeGreaterThan(halfWidth(heelPivot)*1.8)
  expect(bounds.min.y).toBeCloseTo(-ankleHeight)
  geometry.dispose()
})

it('walks through heel strike, flat loading, toe push-off and swing in order',()=>{
  const gait = new TennisLocomotion(), player = {...athlete}
  const dt = 1/120
  const phases: string[] = []
  gait.update(player,dt)
  for (let frame=0;frame<250;frame++) {
    player.z += 1.65*dt
    gait.update(player,dt)
    const {ankle,pitch} = solveTennisLegs(player,gait).legs[0]
    const heel = soleHeight(ankle,pitch,heelPivot), toe = soleHeight(ankle,pitch,toePivot)
    const phase = heel>.006 && toe>.006 ? 'flight' : pitch<-.08 ? 'heel' : pitch>.12 ? 'toe' : 'flat'
    if (phase!==phases.at(-1)) phases.push(phase)
  }
  expect(phases.join(' ')).toContain('flight heel flat toe flight heel')
})

it.each([30,60,120])('keeps push-off pivots locked with constant limbs at %i FPS',fps=>{
  const gait = new TennisLocomotion(), player = {...athlete}
  const dt = 1/fps
  const geometry = tennisFootGeometry()
  const vertices = geometry.getAttribute('position')
  gait.update(player,dt)
  let previous: {pivot: number; point: Vector3}[] = []
  let locked = 0, runningContacts = 0
  for (let frame=0;frame<fps*5;frame++) {
    const t = frame*dt
    const velocity = t<.7 ? 1.55 : t<2.1 ? 8.3 : t<3.1 ? -5.7 : 0
    player.z += velocity*dt*.8
    player.x += velocity*dt*.6
    gait.update(player,dt,t>=2.8)
    const {legs,offset} = solveTennisLegs(player,gait)
    if (t>1.3 && t<2.1) expect(Math.hypot(offset.x,offset.z)).toBeLessThan(.45)
    const c = Math.cos(gait.yaw), s = Math.sin(gait.yaw)
    const contacts = legs.map(({hip,knee,ankle,pitch,yaw},index)=>{
      expect(hip.distanceTo(knee)).toBeCloseTo(thighLength,8)
      expect(knee.distanceTo(ankle)).toBeCloseTo(calfLength,8)
      const rotation = new Euler(pitch,yaw,0,'YXZ')
      const vertex = new Vector3()
      for (let i=0;i<vertices.count;i++) {
        vertex.fromBufferAttribute(vertices,i).applyEuler(rotation).add(ankle)
        expect(vertex.y).toBeGreaterThan(-1e-7)
      }
      const pivot = pitch<0 ? heelPivot : toePivot
      const contact = new Vector3(0,-ankleHeight,pivot).applyEuler(rotation).add(ankle)
      if (contact.y>1e-7) return {pivot,point:contact}
      contact.set(player.x+c*contact.x+s*contact.z,contact.y,player.z-s*contact.x+c*contact.z)
      const foot = gait.feet[index]
      const anchor = new Vector3(foot.x+Math.sin(foot.yaw)*pivot,0,foot.z+Math.cos(foot.yaw)*pivot)
      expect(contact.distanceTo(anchor)).toBeCloseTo(0,8)
      const last = previous[index]
      if (last && last.pivot===pivot && last.point.y<1e-7) {
        expect(contact.distanceTo(last.point)).toBeCloseTo(0,8)
        locked++
      }
      if (t>1.3 && t<2.1 && pitch>.04 && pitch<.1) runningContacts++
      return {pivot,point:contact}
    })
    previous = contacts
  }
  expect(locked).toBeGreaterThan(fps)
  expect(runningContacts).toBeGreaterThan(2)
  expect(gait.feet.every(foot=>foot.lift===0 && foot.pitch===0)).toBe(true)
  geometry.dispose()
})
