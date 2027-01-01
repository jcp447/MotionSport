import RAPIER from '@dimforge/rapier3d-compat'
import { bowlingLane, bowlingPinProfile } from '../core/bowling'
import { clamp } from './sportTools'

export const bowlingStep = 1 / 240
export const bowlingBallMass = 6.9
export const bowlingPinMass = 2.05
const pinCollisionGroups = 0x0001ffff
const surfaceCollisionGroups = 0x0004ffff
export const deadBallCollisionGroups = 0x00020004
const { ballRadius: radius, release, headPin, halfWidth, deckEnd, pitEnd, pitDepth, gutterDepth, gutterWidth, dividerWidth, apronEnd, foulLine } = bowlingLane
const softRestitution = RAPIER.CoefficientCombineRule.Min
// Settle the base directly on the contact skins instead of starting
// each rack with the pin already penetrating the lane.
const laneSkin = .0035, pinSkin = .001
export const rackHeight = laneSkin + pinSkin

export function rackPin(x:number,z:number) {
  return RAPIER.RigidBodyDesc.dynamic().setTranslation(x,rackHeight,z)
    .setLinearDamping(2.45).setAngularDamping(2.05)
    .setCcdEnabled(true).setSoftCcdPrediction(.040).setAdditionalSolverIterations(4)
}

export function pinColliders() {
  // Two convex, closed pieces share a neck section. The bulk of the pin's
  // mass is in the maple belly. Rapier derives the tensor from both parts.
  const collar=bowlingPinProfile.findIndex(([y])=>y===.302)
  return [bowlingPinProfile.slice(0,collar+1),bowlingPinProfile.slice(collar)].map((rows,index)=>{
    const points=rows.flatMap(([y,r])=>Array.from({length:16},(_,i)=>{
      const angle=i*Math.PI/8
      return [r*Math.cos(angle),y,r*Math.sin(angle)]
    }).flat())
    return RAPIER.ColliderDesc.convexHull(new Float32Array(points))!
      .setCollisionGroups(pinCollisionGroups).setMass(bowlingPinMass*(index ? .075 : .925))
      .setFriction(.30).setRestitution(.055).setRestitutionCombineRule(softRestitution)
      .setContactSkin(pinSkin).setActiveEvents(RAPIER.ActiveEvents.CONTACT_FORCE_EVENTS)
      .setContactForceEventThreshold(5)
  })
}

export function createLane(world:RAPIER.World) {
  function surface(x:number,y:number,z:number,w:number,h:number,d:number,friction:number,restitution:number) {
    return world.createCollider(RAPIER.ColliderDesc.cuboid(w,h,d).setTranslation(x,y,z)
      .setCollisionGroups(surfaceCollisionGroups).setFriction(friction)
      .setFrictionCombineRule(RAPIER.CoefficientCombineRule.Min)
      .setRestitution(restitution).setRestitutionCombineRule(softRestitution).setContactSkin(laneSkin))
  }
  const span=(a:number,b:number)=>({mid:(a+b)*.5,half:(b-a)*.5})
  const main=span(deckEnd,foulLine), apron=span(foulLine,apronEnd), gutter=main, pocket=span(pitEnd,deckEnd)
  const lane=surface(0,-.30,main.mid,halfWidth,.30,main.half,.32,.045)
  surface(0,-.30,apron.mid,halfWidth+gutterWidth,.30,apron.half,.32,.045)
  const channels=[-1,1].map(side=>surface(side*(halfWidth+gutterWidth*.5),-gutterDepth-.214,gutter.mid,
    gutterWidth*.5+.002,.214,gutter.half,.35,.035))
  const pit=surface(0,-pitDepth-.095,pocket.mid,halfWidth+gutterWidth+.045,.095,pocket.half+.022,.62,.018)
  const back=surface(0,-.09,pitEnd-.12,halfWidth+gutterWidth+.10,.94,.12,.76,.012)
  const safety=span(pitEnd-.22,headPin+.8)
  surface(0,-pitDepth-.088,safety.mid,halfWidth+gutterWidth+.11,.060,safety.half,.59,.018)
  // Low rails along each channel are part of the lane divider. At the deck,
  // full-height side panels and the back cushion enclose the collection bay.
  const halfDivider=dividerWidth*.5
  for(const side of [-1,1]) {
    const x=side*(halfWidth+gutterWidth+halfDivider)
    surface(x,-.035,gutter.mid,halfDivider,.185,gutter.half,.48,.025)
    const deck=span(pitEnd,headPin+.72)
    surface(x,.29,deck.mid,halfDivider,.95,deck.half,.59,.012)
  }
  return {lane,channels,pit,back}
}

export function launchSpeed(power:number) {
  return 3.9+6.8*clamp(power,0,1)**.78
}

export function launchBall(world:RAPIER.World,startX:number,yaw:number,power:number,spin:number,loft:number,
  originZ:number=release,originY=radius+.021+.047*Math.max(0,loft)) {
  const speed=launchSpeed(power)
  const vx=Math.sin(yaw)*speed,vz=-Math.cos(yaw)*speed
  const angular={x:vz/radius*.74,y:spin*23,z:-vx/radius*.74-spin*39}
  const ball=world.createRigidBody(RAPIER.RigidBodyDesc.dynamic()
    .setTranslation(startX,originY,originZ).setLinvel(vx,loft*.69,vz).setAngvel(angular)
    .setCcdEnabled(true).setSoftCcdPrediction(.040).setCanSleep(false))
  world.createCollider(RAPIER.ColliderDesc.ball(radius).setMass(bowlingBallMass).setRestitution(.12)
    // Floor contacts use Min: rollOnLane supplies the oil-dependent impulse.
    // Pin contacts use Average, so spin transfers tangential momentum.
    .setFriction(0)
    .setRestitutionCombineRule(softRestitution)
    .setActiveEvents(RAPIER.ActiveEvents.CONTACT_FORCE_EVENTS).setContactForceEventThreshold(6),ball)
  return {ball,speed}
}

export function rollOnLane(ball:RAPIER.RigidBody,gutter=false) {
  const p=ball.translation(),v=ball.linvel(),w=ball.angvel()
  const height=gutter?-gutterDepth:0
  if(p.y>height+radius+.014 || Math.abs(v.y)>.36 || p.z<deckEnd ||
    gutter && Math.abs(p.x)<halfWidth || !gutter&&Math.abs(p.x)>halfWidth) return {friction:0,slip:0}
  const dry=clamp((1.2-p.z)/(1.2-headPin),0,1)
  const friction=gutter?.11:.00055+.197*dry**1.85
  // v_contact = v_com + omega × r, r = (0,-radius,0).
  const sx=v.x+w.z*radius, sz=v.z-w.x*radius
  const slip=Math.hypot(sx,sz)
  const k=Math.min(ball.mass()/3.5,friction*ball.mass()*9.81*bowlingStep/Math.max(.0001,slip))
  if(slip>.001) ball.applyImpulseAtPoint({x:-sx*k,y:0,z:-sz*k},{x:p.x,y:p.y-radius,z:p.z},true)
  const speed=Math.hypot(v.x,v.z)
  const drag=Math.min((gutter?.24:.13)*bowlingStep,speed)/Math.max(.001,speed)
  ball.applyImpulse({x:-v.x*drag*ball.mass(),y:0,z:-v.z*drag*ball.mass()},true)
  return {friction,slip}
}

const pinVertices=bowlingPinProfile.flatMap(([y,r])=>Array.from({length:16},(_,i)=>({
  x:r*Math.cos(i*Math.PI/8),y,z:r*Math.sin(i*Math.PI/8)
})))

/** Bounds and per-vertex depth in the three actual stepped floor regions. */
export function pinBounds(body:RAPIER.RigidBody) {
  const pos=body.translation(), q=body.rotation()
  const a=1-2*(q.y*q.y+q.z*q.z), b=2*(q.x*q.y-q.z*q.w), c=2*(q.x*q.z+q.y*q.w)
  const d=2*(q.x*q.y+q.z*q.w), e=1-2*(q.x*q.x+q.z*q.z), f=2*(q.y*q.z-q.x*q.w)
  const g=2*(q.x*q.z-q.y*q.w), h=2*(q.y*q.z+q.x*q.w), i=1-2*(q.x*q.x+q.y*q.y)
  const rx=Math.sqrt(Math.max(0,1-b*b)), ry=Math.sqrt(Math.max(0,1-e*e)), rz=Math.sqrt(Math.max(0,1-h*h))
  let bottom=Infinity,extent=0,nearest=Infinity,farthest=-Infinity
  for(const [height,r] of bowlingPinProfile) {
    bottom=Math.min(bottom,pos.y+height*e-r*ry)
    extent=Math.max(extent,Math.abs(pos.x+height*b)+r*rx)
    nearest=Math.min(nearest,pos.z+height*h-r*rz)
    farthest=Math.max(farthest,pos.z+height*h+r*rz)
  }
  if(bottom>=0) return {extent,penetration:0}
  if(nearest>deckEnd+.004 && extent<halfWidth-.003) return {extent,penetration:-bottom}
  if(farthest<deckEnd-.004) return {extent,penetration:Math.max(0,-pitDepth-bottom)}
  let penetration=0
  for(const vertex of pinVertices) {
    const x=Math.abs(pos.x+a*vertex.x+b*vertex.y+c*vertex.z)
    const z=pos.z+g*vertex.x+h*vertex.y+i*vertex.z
    // At exterior seams the other adjacent box is intentionally lower.
    if(Math.abs(z-deckEnd)<.004 || z>=deckEnd && Math.abs(x-halfWidth)<.003) continue
    const floor=z<deckEnd?-pitDepth:x>halfWidth?-gutterDepth:0
    const y=pos.y+d*vertex.x+e*vertex.y+f*vertex.z
    penetration=Math.max(penetration,floor-y)
  }
  return {extent,penetration}
}
