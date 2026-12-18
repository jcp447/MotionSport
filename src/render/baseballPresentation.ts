import { baseballBaseRoute as route } from '../core/baseballField'
import type { GameFrame, Entity } from '../core/types'

const clamp = (x:number) => Math.max(0,Math.min(1,x))
const ease = (x:number) => clamp(x)**2*(3-2*clamp(x))
const offense = (e:Entity) => e.id==='batter'||/^r[123]$/.test(e.id)
const baseOf = (e:Entity) => e.id==='batter'?0:Number(e.id[1])
const callTime = .88, start = 1.48, leg = 1.28

/** Retain the original lineup. Only the rules engine can retire or award runners.
 * During the wide shot we hold its dead-ball clock, never replay the hit. */
export class BaseballPresentation {
  private before?: GameFrame
  private contact?: Entity[]
  private clock = 0
  private end = 0
  private homer = false
  private settled = false
  private settling = 0
  private footstep = false

  takeStepSound() {
    const sound=this.footstep
    this.footstep=false
    return sound
  }

  step(dt:number) {
    if (!this.end) return dt
    const previous=this.clock
    this.clock += dt
    this.footstep=this.clock>=start && this.clock<this.end-.46 &&
      Math.floor((this.clock-start)*5)>Math.floor((previous-start)*5)
    // A home run is already decided at the fence. Let the engine complete
    // its actual touches while showing the slower lead-in and wide shot.
    if (!this.settled) return dt*2.35
    if (this.settling<.4) {
      this.settling+=dt
      return dt
    }
    if (this.clock < this.end) return 0
    // Fast-forward only the remaining stationary part of the call.
    if (this.settling<1.4) {
      const remaining=1.4-this.settling
      this.settling=1.4
      return remaining
    }
    return dt
  }

  show(frame:GameFrame):GameFrame {
    const play=frame.baseball
    if (!play) return frame
    if (play.phase==='ready'||play.phase==='pitch') {
      this.before=frame
      this.contact=undefined
      this.clock=this.end=this.settling=0
      this.homer=this.settled=false
      return frame
    }
    const before=this.before
    if (!before || !play.contact) return frame
    const elapsed=play.elapsed??0
    if (!this.contact) this.contact=before.entities.filter(offense)
    if (play.phase==='flight' && elapsed<.31) {
      // Finish the measured swing with planted feet, even as the logical
      // runner clock starts for the fielding race.
      const hitter=frame.entities.find(e=>e.id==='batter')
      if (hitter?.baseballBat) this.contact=this.contact.map(e=>e.id==='batter'?
        {...hitter,x:e.x,z:e.z,action:'swing'}:e)
    }
    const advances=play.advances
    const resolved=play.phase==='dead'||play.phase==='home-run'
    if (resolved && !advances?.length) {
      if (frame.finished) return frame
      return {...frame,entities:[...frame.entities.filter(e=>!offense(e)),...this.contact]}
    }
    if (resolved && !this.end) {
      this.homer=play.phase==='home-run'
      this.end=start+leg*Math.max(...advances!.map(a=>a.to-a.from))+.46
    }
    this.settled=play.phase==='dead'
    const t=this.clock
    if (frame.finished && t>=this.end) return frame
    const wide=t>=callTime+.24
    const moving=Math.max(0,(t-start)/leg)
    const entities=frame.entities.filter(e=>!offense(e))
    const occupied:[boolean,boolean,boolean]=[false,false,false]
    let scored=0
    for (const player of this.contact) {
      const from=baseOf(player)
      const advance=advances?.find(a=>a.from===from)
      if (!wide || !advance) {
        if (wide && (!from || play.retired?.includes(player.id))) continue
        entities.push(player)
        if (from) occupied[from-1]=true
        continue
      }
      const distance=advance.to-from
      const progress=from+Math.min(distance,moving)
      const at=Math.floor(progress)
      if (at===4) {
        scored++
        // Clear home before the next runner arrives.
        if (from) {
          const exit=clamp((moving-distance)*1.6)
          entities.push({...player,x:-exit*5,z:route[4][1]+exit*3,yaw:-1.03,
            action:exit<1?'field-run':'baseball-celebrate'})
          continue
        }
      }
      const i=Math.min(3,at)
      const [x,z]=route[i], [nx,nz]=route[i+1]
      const f=progress-i
      const running=moving>0 && moving<distance
      if (at>0 && at<4 && !running) occupied[at-1]=true
      entities.push({...player,x:x+(nx-x)*f,z:z+(nz-z)*f,yaw:Math.atan2(nx-x,nz-z),
        baseballBat:undefined,hands:undefined,crouch:0,
        action:running?'field-run':at===4?'baseball-celebrate':'stance'})
    }
    if (!resolved) return {...frame,entities}
    const side=before.baseball!.scoreboard!.half==='top'?0:1
    const scores=before.scores.map((s,i)=>i===side?
      {...s,value:String(Math.min(+frame.scores[i].value,+s.value+scored))}:s)
    const fade=Math.min(ease((t-callTime)/.16),1-ease((t-callTime-.38)/.22))
    const board=before.baseball!.scoreboard!
    return {...frame,entities,scores,finished:false,view:this.homer?'home-run':frame.view,
      baseball:{...play,diamond:wide, runsShown:Math.min(scored,+scores[side].value-(+before.scores[side].value)),
        battingOrder:before.baseball!.battingOrder,rbi:before.baseball!.rbi,
        scoreboard:{...board,bases:occupied,outs:play.scoreboard?.half===board.half?play.scoreboard.outs:3},
        resetFade:Math.max(fade,play.resetFade??0)}}
  }
}
