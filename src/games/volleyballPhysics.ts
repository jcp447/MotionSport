import { Vector3 } from 'three'
import { beachCourt, volleyballTuning, type VolleyballHit } from '../core/volleyball'
import type { Vec3 } from '../motion/types'
import { bounceBall, flyBall, type BallSpec, type CourtBall } from './ballPhysics'
import { sweepContact } from './contactSweep'
import { clamp } from './sportTools'
import { sweepNetSurface, type NetContact } from './tennisCourt'

export const beachBall: BallSpec = {radius:beachCourt.radius,physicalRadius:beachCourt.radius,
  // Keep the lift of slow passes subtle and limit the force on fast, heavily spun shots.
  drag:.033,magnus:(velocity,spin)=>.0037+.026*clamp((velocity.length()-15)/5)*clamp((spin.length()-8)/17),
  magnusLimit:9,restitution:.36,friction:.46,spinDecay:.31}

const air = new Vector3()
export function flyVolleyball(ball: CourtBall, dt: number, flutterAge: number, rotate = true, rate: number = volleyballTuning.ballSpeed) {
  // Keep the ball's velocity and spin in simulation units. Only its clock advances
  // more slowly, so lift, drag and rebound still describe the same spatial arcs.
  flutterAge*=rate
  const flutter = flutterAge > 0 ? Math.exp(-.32*flutterAge)*Math.min(1,ball.velocity.length()/12) : 0
  air.set(Math.sin(8.7*flutterAge)+.46*Math.sin(16.1*flutterAge+.6),.54*Math.sin(11.9*flutterAge),0).multiplyScalar(flutter*2.35)
  flyBall(ball,beachBall,dt*rate,rotate,air)
}
export function bounceVolleyball(ball: CourtBall) { bounceBall(ball,beachBall) }

export interface Platform { a: Vector3; b: Vector3; radius: number; pivot?: Vector3 }
const center = new Vector3(), a = new Vector3(), b = new Vector3(), axis = new Vector3(), point = new Vector3()

function platformClearance(ball:Vector3, platform:Platform) {
  axis.subVectors(platform.b,platform.a)
  const along=clamp(point.subVectors(ball,platform.a).dot(axis)/Math.max(1e-8,axis.lengthSq()))
  return point.copy(platform.a).addScaledVector(axis,along).distanceTo(ball)-beachBall.radius-platform.radius
}

export function platformGap(ball:Vector3, platform:Platform) {
  return Math.max(0,platformClearance(ball,platform))
}

/** Entry into the palm, with the same capsule and tolerance as the general sweep.
 * Test the previous sample first so opening the swing while a ball is inside, or
 * emerging from a rejected back-face entry, cannot manufacture a new contact. */
export function sweepAttackPalm(from:Vector3,to:Vector3,first:Platform,last:Platform,
  previousNormal:Vector3,normal:Vector3,forwardSign:number,allowance=0) {
  const clearance=platformClearance(from,first)
  if (clearance<=.0004) return {ignored:'overlap' as const}
  const hit=sweepPlatform(from,to,first,last) ??
    (allowance>0 && clearance>allowance+.0004 ? sweepPlatform(from,to,first,last,allowance) : undefined)
  if (!hit) return {}
  const face=previousNormal.clone().lerp(normal,hit.t).normalize()
  if (hit.radial.dot(face)<.29) return {ignored:'backOrEdge' as const}
  const closing=hit.carry.clone().add(from).sub(to).dot(hit.radial)
  if (closing<=.00012 || hit.carry.z*forwardSign<=.0009 && hit.carry.y>=-.0009)
    return {ignored:'separating' as const}
  return {hit,face}
}

/** Continuous contact on the moving, joint-bound capsule occupied by the hands or forearms. */
export function sweepPlatform(from: Vector3,to: Vector3,first: Platform,last: Platform,margin=0) {
  const bound = from.distanceTo(to)+Math.max(first.a.distanceTo(last.a),first.b.distanceTo(last.b))+Math.abs(last.radius-first.radius)
  let along = 0
  const t = sweepContact(bound, fraction => {
    center.lerpVectors(from,to,fraction)
    a.lerpVectors(first.a,last.a,fraction)
    b.lerpVectors(first.b,last.b,fraction)
    axis.subVectors(b,a)
    along=clamp(point.subVectors(center,a).dot(axis)/Math.max(1e-8,axis.lengthSq()))
    point.copy(a).addScaledVector(axis,along)
    return point.distanceTo(center)-beachBall.radius-(first.radius+(last.radius-first.radius)*fraction)-margin
  })
  if (t===undefined) return
  const radial=center.clone().sub(point).normalize()
  if (radial.lengthSq()<.5) return
  const handRadius=first.radius+(last.radius-first.radius)*t
  const handPoint=point.clone().addScaledVector(radial,handRadius)
  const pivot=(first.pivot??first.a).clone().lerp(last.pivot??last.a,t)
  // The witness remains on the ball's skin when the timing allowance bridges a gap.
  return {t,point:center.clone().addScaledVector(radial,-beachBall.radius),radial,lever:handPoint.sub(pivot),
    assistance:clamp(point.distanceTo(center)-beachBall.radius-handRadius,0,margin),
    carry:last.a.clone().lerp(last.b,along).sub(first.a.clone().lerp(first.b,along))}
}

const {width,net,meshBottom,radius,antenna}=beachCourt
const top=()=>net

export function volleyballNet(at: Vec3, to: Vec3) {
  if (at.z*to.z>0 && Math.min(Math.abs(at.z),Math.abs(to.z))>radius+.025) return
  const dz=to.z-at.z, dx=to.x-at.x, dy=to.y-at.y
  const frame=(fraction:number)=>({t:fraction,x:at.x+dx*fraction,y:at.y+dy*fraction,z:at.z+dz*fraction})
  // The antenna is an actual vertical cylinder as well as a boundary on crossing.
  let pole:ReturnType<typeof frame>|undefined
  for (const x of [-width,width]) {
    const offset=at.x-x, a=dx*dx+dz*dz, b=offset*dx+at.z*dz, c=offset*offset+at.z*at.z-(radius+.017)**2
    const disc=b*b-a*c
    if (disc<0 || b>=0) continue
    const contact=frame((-b-Math.sqrt(disc))/a)
    if (contact.t>=0 && contact.t<=1 && contact.y>=meshBottom-radius && contact.y<=net+antenna+radius && (!pole||contact.t<pole.t))
      pole=contact
  }
  const hit=sweepNetSurface(at,to,radius,width,top,meshBottom,.025)
  if (pole && (!hit||pole.t<hit.fraction)) return {...pole,kind:'antenna' as const}
  if (hit) return {...hit,t:hit.fraction,kind:hit.surface}
  if (dz===0) return
  const t=-at.z/dz
  if (t<0 || t>1 || at.z===0) return
  const crossing=frame(t)
  if (Math.abs(crossing.x)+radius>width) return {...crossing,kind:'outside' as const}
  if (crossing.y<meshBottom) return {...crossing,kind:'under' as const}
}

export function reboundVolleyballNet(ball: CourtBall, hit: NetContact) {
  const {velocity:v,spin}=ball, {ny,nz}=hit
  const approach=Math.max(0,-v.y*ny-v.z*nz)
  const tape=hit.surface==='tape'
  const grip=tape?.89:.40, restitution=tape?clamp(.19+approach*.013,.19,.47):clamp(.052+approach*.011,.052,.23)
  const tangent=(v.y*nz-v.z*ny)*grip-clamp(spin.x*.012,-.75,.75)*(tape?1:.22)
  v.x=v.x*grip+clamp(spin.y*.008,-.46,.46)*nz
  v.y=approach*restitution*ny+tangent*nz
  v.z=approach*restitution*nz-tangent*ny
  spin.multiplyScalar(tape?.76:.43)
  return approach
}

export interface VolleySurface {
  normal: Vector3
  velocity: Vector3
  angular: Vector3
  radial: Vector3
  palmVelocity?: Vector3
}

export const isVolleyAttack = (kind: VolleyballHit|'ready') => kind==='spike' || kind==='tip' || kind==='jumpServe'
// Simulation m/s. Keep the existing knees and reduce each ceiling by 18%.
export const volleyballPower: Record<VolleyballHit,readonly [knee:number,limit:number]> = {
  underhand:[13,19.68], overhand:[18,21.648], float:[16,20.5], jumpServe:[18,21.648],
  receive:[13.5,18.86], set:[12,17.22], spike:[19,21.648], tip:[8,11.48], block:[12,19.68],
}

function limitVolleySpeed(velocity:Vector3, kind:VolleyballHit) {
  const raw=velocity.length()
  const [knee,limit]=volleyballPower[kind]
  if (raw<=knee) return {raw,limited:raw}
  const range=limit-knee
  const limited=knee-range*Math.expm1(-(raw-knee)/range)
  velocity.multiplyScalar(limited/raw)
  return {raw,limited}
}

function strikeAttack(ball: CourtBall, surface: VolleySurface) {
  const {normal,velocity,radial,palmVelocity}=surface
  const relative=velocity.clone().sub(ball.velocity)
  const approach=Math.max(0,relative.dot(normal))
  const alignment=radial.lengthSq()>.1 ? clamp(radial.dot(normal)) : 1
  const normalBoost=approach*.34*(.68+.32*alignment)
  const drive=Math.max(0,velocity.dot(normal))
  const carry=velocity.clone().addScaledVector(normal,-velocity.dot(normal))
  const limit=beachBall.physicalRadius
  const arm=(radial.lengthSq()>.1 ? radial : normal).clone().multiplyScalar(-limit)
  const contactNormal=arm.clone().normalize()

  // Compare the moving palm with the moving skin of the ball at the actual contact point.
  const palm=(palmVelocity??velocity).clone()
  const slip=palm.sub(ball.velocity).sub(new Vector3().crossVectors(ball.spin,arm))
  slip.addScaledVector(contactNormal,-slip.dot(contactNormal))
  const inertiaPerMass=.44*limit*limit
  const effectiveMass=1+limit*limit/inertiaPerMass
  const grip=slip.divideScalar(effectiveMass).clampLength(0,(drive*.80+normalBoost)*.39)

  // r points from the ball centre to contact. A forward brush on its top gives
  // r × impulse along +X for +Z travel, so (spin × velocity).y is negative.
  ball.spin.addScaledVector(new Vector3().crossVectors(arm,grip),1/inertiaPerMass).clampLength(0,92)
  ball.velocity.copy(normal).multiplyScalar(drive*.83+normalBoost)
    .addScaledVector(arm,-(drive*.83+normalBoost)*.16/limit)
    .addScaledVector(carry,.48).addScaledVector(grip,.48)
}

function strikeBlock(ball:CourtBall, surface:VolleySurface) {
  const {normal,velocity,radial}=surface
  const relative=ball.velocity.clone().sub(velocity)
  const approach=-relative.dot(normal)
  const tangent=relative.addScaledVector(normal,approach)
  const alignment=clamp(radial.dot(normal),0,1)
  const arm=radial.clone().multiplyScalar(-beachBall.physicalRadius)
  const skin=new Vector3().crossVectors(ball.spin,arm)
  skin.addScaledVector(normal,-skin.dot(normal)).clampLength(0,Math.max(0,approach)*.22)
  // The arms absorb most of the incident speed. Retain the component along
  // the palms and let a little of the spinning skin slip across the grip.
  ball.velocity.copy(normal).multiplyScalar(Math.max(0,approach)*(.19+.13*alignment))
    .addScaledVector(tangent,.19).addScaledVector(skin,-.17).addScaledVector(velocity,.23)
  ball.spin.multiplyScalar(.57).addScaledVector(new Vector3().crossVectors(arm,skin),-5.8)
    .addScaledVector(new Vector3().crossVectors(normal,tangent),.8).clampLength(0,92)
}

/** Exchange an impulse with the contacted surface. No position or target is used to launch the ball. */
export function strikeVolleyball(ball: CourtBall, kind: VolleyballHit, surface: VolleySurface) {
  if (kind==='block') {
    strikeBlock(ball,surface)
    return limitVolleySpeed(ball.velocity,kind)
  }
  if (isVolleyAttack(kind)) {
    strikeAttack(ball,surface)
    return limitVolleySpeed(ball.velocity,kind)
  }
  const {normal,velocity,angular,radial}=surface
  const relative=ball.velocity.clone().sub(velocity)
  const separation=radial.lengthSq()>.1 ? Math.abs(radial.dot(normal)) : 1
  const quality=clamp(.61+.39*separation)
  const passing=kind==='receive'||kind==='set'
  const approach=Math.max(0,-relative.dot(normal))
  const impulse=approach*(kind==='receive'?.34:kind==='set'?.25:.31)*quality
  const tangential=relative.addScaledVector(normal,-relative.dot(normal))
  const outgoing=ball.velocity.copy(velocity).multiplyScalar(passing?.74:.83)
    .addScaledVector(normal,impulse).addScaledVector(tangential,passing?.09:.055)
  ball.spin.multiplyScalar(passing?.25:.17)
    .addScaledVector(new Vector3().crossVectors(normal,tangential),passing?.77:1.55)
    .addScaledVector(angular,passing?.64:1.47)
    .addScaledVector(new Vector3().crossVectors(radial,normal),approach*(1-separation)*1.23).clampLength(0,92)
  return limitVolleySpeed(outgoing,kind)
}

export function measuredVolleySurface(kind: VolleyballHit, normal: Vector3, acceleration:Vector3,
  angular:Vector3, handVelocity:Vector3, radial:Vector3, palmLever?:Vector3): VolleySurface {
  const block=kind==='block'
  if (block) return {normal,velocity:handVelocity.clone().clampLength(0,6),angular:new Vector3(),radial}
  const pass=kind==='receive'||kind==='set'
  const underhand=kind==='underhand'
  const attack=isVolleyAttack(kind)
  const effort=acceleration.length()*(pass?.19:attack?.21:.25)+angular.length()*(pass?.31:underhand?.48:attack?.45:.94)
  const face=pass || attack ? normal : normal.clone().addScaledVector(radial,.18).normalize()
  const velocity=handVelocity.clone().clampLength(0,4).multiplyScalar(pass?.40:.53)
    .addScaledVector(face,effort).addScaledVector(acceleration,pass?.174:underhand?.59:attack?.24:.31)
  if (!attack) velocity.add(new Vector3().crossVectors(angular,normal).multiplyScalar(pass?.078:.145))
  // Transport the measured wrist rotation to the contact point on the moving hand.
  const palmVelocity=attack ? new Vector3().crossVectors(angular,palmLever ?? new Vector3(0,.12,0)).add(velocity) : undefined
  return {normal:face,velocity,angular,radial,palmVelocity}
}

/** Buttons and AI drive a virtual hand. The same collision and impulse apply to all inputs. */
export function virtualVolleySurface(kind:VolleyballHit, power:number, aim:number, spin:number,
  forward:number, radial:Vector3, handVelocity:Vector3, placement?:Vector3, pitch?:number): VolleySurface {
  const pass=kind==='receive'||kind==='set'
  const serving=kind==='underhand'||kind==='overhand'||kind==='jumpServe'||kind==='float'
  const normal=new Vector3(-forward*aim,pass?.98:kind==='block'?.22:serving?.63:kind==='tip'?.58:-.13,-forward)
  if (kind==='block') return measuredVolleySurface(kind,normal.normalize(),new Vector3(),new Vector3(),handVelocity,radial)
  const velocity=normal.clone()
  if (placement) velocity.copy(placement)
  else if (pass) velocity.set(-forward*aim*(2.5+power*7),2.1+power*7,-forward*(spin<-.45 ? -.9-power*4 : 1.4+power*5.7))
  else if (serving) {
    const trim=kind==='overhand' ? clamp((power-.66)*5,0,.36) : 0
    const lift=kind==='jumpServe' ? .72+power*2.15 : 2.2+power*7.8-trim
    velocity.set(-forward*aim*(2.1+power*5.7),lift,-forward*(4.5+power*10.4))
  }
  else {
    const speed=kind==='tip'?4.1+power*2:5.1+power*15.1
    velocity.set(-forward*aim*(2.4+power*10.5),pitch===undefined ? kind==='tip'?3.5:-1.55-power*2.7 : pitch*speed,-forward*speed)
  }
  const angular=new Vector3(-forward*spin*12,spin*6,0)
  // A virtual swing brushes in the direction a spinning ball's skin would move
  // at contact. This is a hand velocity, so incoming spin and friction still matter.
  const palmVelocity=isVolleyAttack(kind) ? new Vector3().crossVectors(
    new Vector3(-forward*spin*62,0,0),radial).multiplyScalar(-beachBall.physicalRadius)
    .addScaledVector(radial,velocity.dot(radial)).addScaledVector(handVelocity,.22) : undefined
  return {normal:velocity.clone().normalize(),velocity:velocity.addScaledVector(handVelocity,.11),angular,radial,palmVelocity}
}
