import { Vector3 } from 'three'
import { beachCourt, type VolleyballHit } from '../core/volleyball'
import type { Vec3 } from '../motion/types'
import { aimBall, bounceBall, flyBall, type BallSpec, type CourtBall } from './ballPhysics'
import { clamp } from './sportTools'

export const beachBall: BallSpec = {radius:beachCourt.radius,physicalRadius:beachCourt.radius,
  drag:.033,magnus:.0037,restitution:.36,friction:.46,spinDecay:.31}

const air = new Vector3()
export function flyVolleyball(ball: CourtBall, dt: number, flutterAge: number, rotate = true) {
  const flutter = flutterAge > 0 ? Math.exp(-.32*flutterAge)*Math.min(1,ball.velocity.length()/12) : 0
  air.set(Math.sin(8.7*flutterAge)+.46*Math.sin(16.1*flutterAge+.6),.54*Math.sin(11.9*flutterAge),0).multiplyScalar(flutter*2.35)
  flyBall(ball,beachBall,dt,rotate,air)
}
export function bounceVolleyball(ball: CourtBall) { bounceBall(ball,beachBall) }

export interface Platform { a: Vector3; b: Vector3; radius: number }
const center = new Vector3(), a = new Vector3(), b = new Vector3(), axis = new Vector3(), point = new Vector3()

/** Conservative advancement against the moving capsule between the contact surfaces. */
export function sweepPlatform(from: Vector3,to: Vector3,first: Platform,last: Platform) {
  const radius = beachBall.radius+last.radius
  const distance = from.distanceTo(to)+Math.max(first.a.distanceTo(last.a),first.b.distanceTo(last.b))
  let t = 0
  for (let i=0;i<24 && t<=1;i++) {
    center.lerpVectors(from,to,t)
    a.lerpVectors(first.a,last.a,t)
    b.lerpVectors(first.b,last.b,t)
    axis.subVectors(b,a)
    const along = clamp(point.subVectors(center,a).dot(axis)/Math.max(1e-8,axis.lengthSq()))
    point.copy(a).addScaledVector(axis,along)
    const gap = point.distanceTo(center)-radius
    if (gap<.0005) return {t,point:point.clone(),carry:last.a.clone().lerp(last.b,along).sub(first.a.clone().lerp(first.b,along))}
    if (distance<1e-8) return
    t += gap/distance
  }
}

export function volleyballNet(at: Vec3, to: Vec3) {
  const r = beachCourt.radius
  if (at.z===to.z) return
  const crossing = -at.z/(to.z-at.z)
  const plane = (at.z>=0 ? r : -r)
  const face = (plane-at.z)/(to.z-at.z)
  if (crossing<0 || face>1) return
  const t = Math.max(0,face)
  const x = at.x+(to.x-at.x)*t, y = at.y+(to.y-at.y)*t
  if (Math.abs(Math.abs(x)-beachCourt.width)<r+.018 && y>beachCourt.meshBottom-r && y<beachCourt.net+.8+r)
    return {t,kind:'antenna' as const}
  if (Math.abs(x)>beachCourt.width) return crossing<=1 ? {t:crossing,kind:'outside' as const} : undefined
  if (y<beachCourt.meshBottom-r) return crossing<=1 ? {t:crossing,kind:'under' as const} : undefined
  if (y>beachCourt.net+r) return
  return {t,kind:y>beachCourt.net-r*.65 ? 'tape' as const : 'mesh' as const}
}

export function reboundVolleyballNet(ball: CourtBall, kind: 'tape'|'mesh') {
  const {velocity:v,spin} = ball
  if (kind==='mesh') { v.x*=.57; v.y=Math.min(.35,v.y*.24); v.z*=-.19 }
  else {
    v.x*=.79
    v.y=Math.max(.22,Math.abs(v.z)*.23+v.y*.25+spin.x*.017)
    v.z*=ball.position.y>=beachCourt.net ? .43 : -.43
  }
  spin.multiplyScalar(kind==='mesh' ? .43 : .71)
}

export interface VolleyStroke {
  kind: VolleyballHit
  power: number
  aim: number
  spin: number
  tilt: number
  quality: number
}

export function volleyLaunch(ball: CourtBall, stroke: VolleyStroke, side: number, partner: Vec3) {
  const {kind,power,aim,spin,tilt,quality} = stroke
  const from = ball.position, serving = ['underhand','overhand','jumpServe','float'].includes(kind)
  if (kind==='receive' || kind==='set') {
    const set = kind==='set'
    const depth = set ? (tilt>.53 ? Math.abs(from.z)+1.2+tilt*1.15 : 1.42+tilt*.87) : Math.abs(from.z)*.55+.45
    const z = side*clamp(depth,1.20,6.7)
    const direction = new Vector3(
      clamp(partner.x-side*aim*((set ? 2.45 : 1.65)+(1-quality)*.82),-4.75,4.75),
      set ? 2.72 : 1.54,z,
    )
    ball.spin.set(-side*(set ? 4 : 11)*spin,spin*6,0)
    aimBall(ball,beachBall,direction,(set ? 1.30 : 1.02)+.30*power+.12*Math.max(0,tilt))
    if (kind==='receive') ball.velocity.multiplyScalar(.80+.20*quality).addScaledVector(new Vector3(aim,0,.14*side),1-quality)
    return
  }

  const x = clamp(from.x*.27-side*aim*(3.92+1.6*power),-6.5,6.5)
  const z = -side*(kind==='tip' ? 2.4+1.65*power : kind==='block' ? 1.7+2.6*power : serving ? 3.25+4.4*power : 3.1+4.6*power)
  ball.spin.set(-side*(kind==='float' ? .7 : 12+spin*20),kind==='float' ? 0 : spin*19,spin*6)
  const target = new Vector3(x,beachBall.radius,z)
  const duration = serving ? (kind==='underhand' ? 1.74 : kind==='jumpServe' ? 1.25 : 1.52)-.13*power
    : kind==='tip' ? .99 : kind==='block' ? .65+.40*(1-power) : 1.04-.30*power
  aimBall(ball,beachBall,target,duration)
  // Low power, a downward face and edge contact can each put the ball into the net.
  ball.velocity.y += 1.9*tilt-1.6*(1-quality) - (serving ? 2.1 : 1.3)*clamp((.36-power)*2.1)
  if (kind==='block') ball.velocity.y += .70*(1-power)
  ball.velocity.multiplyScalar(.88+.12*quality)
}
