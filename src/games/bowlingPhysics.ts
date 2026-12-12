import RAPIER from '@dimforge/rapier3d-compat'
import { bowlingLane, bowlingPinProfile } from '../core/bowling'
import { clamp } from './sportTools'

export const bowlingStep = 1 / 120
const pinCollisionGroups = 0x0001ffff
const surfaceCollisionGroups = 0x0004ffff
export const deadBallCollisionGroups = 0x00020004
const { ballRadius: radius, release, headPin } = bowlingLane
export function pinColliders() {
  // Overlapping convex sections retain the narrow neck. The mass distribution
  // is belly-heavy, as on a ten-pin rack.
  return [bowlingPinProfile.slice(0, 7), bowlingPinProfile.slice(6)].map((rows,index) => {
    const points = rows.flatMap(([y, r]) => Array.from({length: 12}, (_, i) => {
      const angle = i * Math.PI / 6
      return [r * Math.cos(angle), y, r * Math.sin(angle)]
    }).flat())
    return RAPIER.ColliderDesc.convexHull(new Float32Array(points))!
      .setCollisionGroups(pinCollisionGroups).setMass(index ? .13 : 1.40).setFriction(.42).setRestitution(.26)
      .setActiveEvents(RAPIER.ActiveEvents.COLLISION_EVENTS)
  })
}

export function createLane(world: RAPIER.World) {
  const { halfWidth } = bowlingLane
  const slab = (x:number,y:number,z:number,w:number,h:number,d:number,friction:number,restitution:number) =>
    world.createCollider(RAPIER.ColliderDesc.cuboid(w,h,d).setTranslation(x,y,z)
      .setCollisionGroups(surfaceCollisionGroups).setFriction(friction).setRestitution(restitution))
  const lane = slab(0,-.08,.72,halfWidth,.08,12.37,.34,.06)
  const channels = [-1,1].map(side=>slab(side*(halfWidth+.085),-.17,-.55,.085,.075,10.45,.31,.06))
  slab(0,-.25,-11.85,.78,.08,.42,.48,.04)
  return { lane, channels }
}

export function launchSpeed(power: number) {
  return 3.9 + 6.8 * clamp(power,0,1)**.78
}

export function launchBall(world: RAPIER.World, startX: number, yaw: number, power: number, spin: number, loft: number, originZ: number=release, originY=radius+.025+.045*Math.max(0,loft)) {
  const speed = launchSpeed(power)
  const vx = Math.sin(yaw) * speed, vz = -Math.cos(yaw) * speed
  const angular = {x: vz / radius * .74, y: spin * 23, z: -vx / radius * .74 - spin * 39}
  const ball = world.createRigidBody(RAPIER.RigidBodyDesc.dynamic()
    .setTranslation(startX,originY,originZ)
    .setLinvel(vx, loft * .69, vz).setAngvel(angular)
    .setCcdEnabled(true).setCanSleep(false))
  world.createCollider(RAPIER.ColliderDesc.ball(radius).setMass(6.6).setRestitution(.16).setFriction(0)
    .setFrictionCombineRule(RAPIER.CoefficientCombineRule.Min)
    .setActiveEvents(RAPIER.ActiveEvents.COLLISION_EVENTS),ball)
  return { ball, speed }
}

export function rollOnLane(ball:RAPIER.RigidBody) {
  const p = ball.translation(), v = ball.linvel(), w = ball.angvel()
  const dry = clamp((1.2-p.z)/(1.2-headPin),0,1)
  const friction = .00055 + .197*dry**1.85
  // v_contact = v_com + omega × r, r = (0,-radius,0).
  const sx = v.x+w.z*radius, sz = v.z-w.x*radius
  const slip = Math.hypot(sx,sz)
  if (p.y > radius+.014 || Math.abs(v.y) > .3 || Math.abs(p.x) > bowlingLane.halfWidth || p.z < headPin-.8)
    return { friction:0, slip }
  // The sphere's effective mass at a tangent contact is m/(1+m*r²/I).
  // Bound the cancellation impulse by the Coulomb limit for this surface.
  const k = Math.min(ball.mass()/3.5, friction*ball.mass()*9.81*bowlingStep/Math.max(.0001,slip))
  if (slip>.001) ball.applyImpulseAtPoint({x:-sx*k,y:0,z:-sz*k},{x:p.x,y:p.y-radius,z:p.z},true)
  const drag = Math.min(.13*bowlingStep,Math.hypot(v.x,v.z))
  const speed = Math.max(.001,Math.hypot(v.x,v.z))
  ball.applyImpulse({x:-v.x/speed*drag*ball.mass(),y:0,z:-v.z/speed*drag*ball.mass()},true)
  return { friction, slip }
}
