import { Vector3 } from 'three'
import { beachCourt, type VolleyballHit } from '../core/volleyball'
import { flyBall, makeBall, type CourtBall } from './ballPhysics'
import { clamp } from './sportTools'
import { beachBall, flyVolleyball, volleyballNet, volleyballPower } from './volleyballPhysics'

const probe=makeBall()
const previous=new Vector3()
const step=1/60

function isPlayable(ball:CourtBall, side:number, headingX:number, headingZ:number, elevation:number, speed:number, flutter:boolean) {
  const {width,depth,radius,net}=beachCourt
  const planarSpeed=Math.cos(elevation)*speed
  probe.position.copy(ball.position)
  probe.velocity.set(planarSpeed*headingX,Math.sin(elevation)*speed,planarSpeed*headingZ)
  probe.spin.copy(ball.spin)
  let crossed=false
  for(let n=0;n<150;n++) {
    previous.copy(probe.position)
    if (flutter) flyVolleyball(probe,step,(n+1)*step,false,1)
    else flyBall(probe,beachBall,step,false)
    const position=probe.position
    if (volleyballNet(previous,position)) return false
    if (!crossed && position.z*side<=0) {
      const t=previous.z/(previous.z-position.z)
      const clearance=previous.y+(position.y-previous.y)*t
      if (clearance<net+radius+.045) return false
      crossed=true
    }
    if(position.y<=radius && probe.velocity.y<0) {
      const t=(previous.y-radius)/(previous.y-position.y)
      const x=previous.x+(position.x-previous.x)*t, z=previous.z+(position.z-previous.z)*t
      return crossed && z*side<-.19 && Math.abs(z)<depth-.14 && Math.abs(x)<width-.14
    }
    if (Math.abs(position.x)>width+2 || position.z*side < -depth-1) return false
  }
  return false
}

/** Search launch elevation against the actual net and air. Keep azimuth and
 * spin, and only let a clean jump serve use a bounded increase in speed. */
export function guideAirAttack(ball:CourtBall, side:number, kind:VolleyballHit, canCarryServe:boolean, flutter:boolean) {
  if(kind!=='spike' && kind!=='jumpServe') return
  const speed=ball.velocity.length()
  const horizontal=Math.hypot(ball.velocity.x,ball.velocity.z)
  if (speed<5.4 || horizontal<.1) return
  const x=ball.velocity.x/horizontal, z=ball.velocity.z/horizontal
  const raw=Math.atan2(ball.velocity.y,horizontal)
  const serve=kind==='jumpServe'
  if(z*side>-.58 || raw<-.66 || raw>.53 || ball.position.z*side<0) return

  const min=Math.max(serve?-.37:-.64,raw-(serve?.31:.44))
  const max=Math.min(serve?.66:-.012,raw+(serve?.87:.50))
  if(min>max) return
  const wanted=clamp(raw,min,max)
  const speedLimit=volleyballPower[kind][1]
  const extra=serve && canCarryServe ? Math.min(speedLimit-speed,Math.min(4.8,Math.max(3.1,speed*.48))) : 0
  for(const testSpeed of extra>.1 ? [speed,speed+extra*.55,speed+extra] : [speed]) {
    const apply=(angle:number)=>{
      const planar=Math.cos(angle)*testSpeed
      ball.velocity.set(planar*x,Math.sin(angle)*testSpeed,planar*z)
    }
    if(isPlayable(ball,side,x,z,wanted,testSpeed,flutter)) {
      if(testSpeed!==speed || raw!==wanted) apply(wanted)
      return
    }
    // Visit the nearest elevations first so assistance stays close to the
    // measured motion and the search stops as soon as the shot is legal.
    let testedLower=wanted, testedHigher=wanted
    for(let offset=.024;offset<1.1;offset+=.024) {
      const lower=Math.max(min,wanted-offset), higher=Math.min(max,wanted+offset)
      if(lower<testedLower && isPlayable(ball,side,x,z,lower,testSpeed,flutter)) { apply(lower); return }
      if(higher>testedHigher && isPlayable(ball,side,x,z,higher,testSpeed,flutter)) { apply(higher); return }
      testedLower=lower; testedHigher=higher
      if(lower===min && higher===max) break
    }
  }
  // Keep the ball descending on a committed spike even if the player has
  // aimed it so wide or steep that no reachable shot lands in bounds.
  if(!serve && raw>0) ball.velocity.set(x,-.012,z).setLength(speed)
}
