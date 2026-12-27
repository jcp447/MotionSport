import { bowlingLane } from '../core/bowling'
import { baseballBaseOffset, baseballCenterFieldDepth, baseballMoundZ, baseballPitchDistance, baseballPlateZ } from '../core/baseballField'
import type { GameFrame, SportId } from '../core/types'

type Position = [number, number, number]
interface CameraShot { eye: Position; target: Position; fov: number }
const clamp = (n: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, n))

export const baseballShowsCatcher = (frame: GameFrame) => frame.view !== 'bat' &&
  !(frame.baseball?.phase === 'flight' && (frame.baseball.elapsed ?? 0) < .32) &&
  !(frame.baseball?.phase === 'dead' && ['homeRun', 'grandSlam'].includes(frame.baseball.result ?? ''))

/** Positions and lens angles are authored for MotionSport's own stage dimensions. */
export function cameraShot(sport: SportId, frame: GameFrame, aspect: number, depth: number, focus = 'p0', time=Infinity): CameraShot {
  const b = frame.entities.find(e => e.id === 'ball')
  const bounce = frame.tennis?.presentation?.bounceCall
  const x = bounce?.at.x ?? b?.x ?? 0, y = bounce ? 0 : b?.y ?? 0, z = bounce?.at.z ?? b?.z ?? 0
  const portrait = Math.max(0, 1.45 - aspect)
  switch (sport) {
    case 'tennis': {
      const player = frame.entities.find(e => e.id === focus)
        ?? frame.entities.find(e => e.kind === 'player')
      // Keep the chosen end of the court across changes of possession.
      const side = player?.yaw === 0 || (player?.yaw === undefined && (player?.z ?? 0) < 0) ? -1 : 1
      const px = player?.x ?? 0, pz = side * (player?.z ?? depth)
      if (player && frame.finished) {
        const tight = clamp((1.5-aspect)*1.8,0,1)
        return {
          eye:[px-1.6*side,2.50+tight,player.z-side*(5.2+tight*2.2)],
          target:[px,.96,player.z],
          fov:40+tight*10,
        }
      }
      const deepBall = clamp((z * side - pz - 1) / 8, 0, 1)
      const pan = clamp(px * (.75 - .17*deepBall) + x * (.25 + .17*deepBall), -5.8, 5.8)
      const tight = clamp((1.70 - aspect) / .95, 0, 1)
      const highBall = clamp(y - 2, 0, 5)
      const spread = clamp((Math.abs(px-x)-4)/7,0,1)
      const eyeZ = Math.max(15.3, pz + 7.8, z * side + 8.05) + tight * 4.5 + spread * 1.25
      return {
        eye: [pan, 5.9 + tight * 3.2 + highBall * .23, eyeZ * side],
        target: [clamp(px * (.31 - .08*deepBall) + x * (.24 + .12*deepBall), -3.2, 3.2), .70 + highBall * .36,
          side * clamp(pz - 8.9 + z * side * (.12 + .2*deepBall), -6.5, 4.5)],
        fov: 47 + tight * (11 + spread * 3) + highBall * .65,
      }
    }
    case 'volleyball': {
      const player=frame.entities.find(e=>e.id===focus)
      const side=player?.yaw===0 ? -1 : 1
      const px=player?.x??0, pz=(player?.z??depth)*side
      const narrow=clamp((1.62-aspect)*1.12,0,1.35)
      if (frame.finished && player) return {
        eye:[px-1.6*side,2.4+narrow,player.z-side*(5.2+narrow)],
        target:[px,1.35,player.z],fov:42+narrow*9,
      }
      const height=clamp(y,1.2,8)
      const opening=clamp(1-time/.92,0,1)**2
      const scale=depth/8
      return {eye:[clamp(px*.65+x*.28,-4.5*scale,4.5*scale),4.15*scale+height*.48+narrow*2.7+opening*.85,
        side*(Math.max(11.25*scale,pz+5.55*scale,z*side+5.55*scale)+narrow*3.1+opening*1.35)],
        target:[clamp(px*.21+x*.42,-3.3*scale,3.3*scale),1.07+height*.43,side*clamp((pz-5*scale)*.37+z*side*.17,-2.5*scale,4.1*scale)],
        fov:48+narrow*10+height*.7+opening*2.4}
    }
    case 'bowling': {
      const bowler=frame.entities.find(e=>e.kind==='player')
      const px=bowler?.x??0, pz=bowler?.z??bowlingLane.approachStart
      const lane=frame.bowling
      if(lane?.phase==='finished') return {
        eye:[px-1.6,2.5,pz-4.9-portrait],target:[px,.99,pz],fov:43+portrait*6,
      }
      if(frame.view==='approach') {
        const heading=lane?.aim.yaw??0, center=lane?.aim.x??0
        const rise=1-(lane?.aim.ghost??1)
        const behind=2.76+portrait*1.24+rise*.29, eyeZ=pz+behind
        const onAim=(z:number)=>center+Math.tan(heading)*(bowlingLane.release-z)
        const targetZ=pz-10.4
        return {eye:[onAim(eyeZ),1.47+portrait*.14+rise*.18,eyeZ],
          target:[onAim(targetZ),.28-rise*.08,targetZ],fov:49+portrait*13}
      }
      if(frame.view==='deck') return {eye:[1.05,1.24,-6.32],target:[0,.23,bowlingLane.deckEnd+.46],fov:39+portrait*15}
      const progress=clamp((bowlingLane.release-z)/18.19,0,1)
      return {eye:[x*.89,1.41-progress*.35,z+3.68+portrait*.84],
        target:[x*.54,.36,Math.max(bowlingLane.deckEnd+.43,z-4.12)],fov:49+portrait*10-progress*8}
    }
    case 'golf': {
      const flag = frame.entities.find(e => e.kind==='flag')
      const dx = (flag?.x ?? 0) - x, dz = (flag?.z ?? -6) - z
      const d = Math.hypot(dx, dz)
      const bearing = frame.golf?.bearing ?? Math.atan2(dx, dz)
      const ux = Math.sin(bearing), uz = Math.cos(bearing)
      if (frame.view === 'flight') {
        return { eye: [x - ux*5.7 - uz*1.6, 3.6 + y * .61, z - uz*5.7 + ux*1.6], target: [x+ux, y*.7, z+uz], fov: 45 + portrait * 10 }
      }
      const close = frame.view === 'putt'
      const behind = close ? 3.5 : 6.0
      return { eye: [x - ux * behind - uz * 1.7, close ? 2.3 : 3.25, z - uz * behind + ux * 1.7],
        target: [x + ux * Math.min(d, close ? 1.9 : 5), close ? .27 : .56, z + uz * Math.min(d, close ? 1.9 : 5)], fov: 43 + portrait * 10 }
    }
    case 'baseball': {
      if (frame.baseball?.diamond) {
        const center=baseballPlateZ-baseballBaseOffset
        const rise=baseballBaseOffset*Math.max(2.06,2.38/aspect)
        return {eye:[0,rise,center+rise*.74],target:[0,0,center+2.2],fov:51}
      }
      if (frame.finished) {
        const battingSide = frame.baseball?.scoreboard?.half === 'bottom' ? 1 : 0
        const player = frame.entities.find(entity => entity.id === (Number(focus.slice(1)) === battingSide ? 'batter' : 'pitcher'))
        if (player) {
          const sign = player.yaw === 0 ? 1 : -1
          return { eye: [player.x + 2.45, 2.15 + portrait * .7, player.z + sign * (3.4 + portrait)],
            target: [player.x, 1.15, player.z], fov: 47 + portrait * 7 }
        }
      }
      const play = frame.baseball
      const elapsed = play?.elapsed ?? 0
      if (play?.phase === 'dead' && frame.view!=='home-run' && (play.result === 'homeRun' || play.result === 'grandSlam')) {
        const hitter = frame.entities.find(entity => entity.id === 'batter')!
        return {eye:[hitter.x + 1.8, 1.6, hitter.z - 3.2], target:[hitter.x,1.12,hitter.z],fov:44 + portrait * 12}
      }
      if (frame.view === 'home-run' && !play?.advances?.length && elapsed > 1) {
        const runner = frame.entities.find(entity => entity.id === 'batter')!
        return {eye:[runner.x * .58 + 5, 9 + portrait * 4, runner.z + 11],
          target:[runner.x, .7, runner.z - 1], fov:47 + portrait * 12}
      }
      if (frame.view === 'home-run') {
        const carry = Math.max(baseballPlateZ - baseballCenterFieldDepth - 6, z)
        return { eye: [5 + x * .54, 9.4 + portrait * 5, carry + 23],
          target: [x * .78, Math.min(7, y * .65), carry],
          fov: 47 + portrait * 12 }
      }
      if (frame.view === 'pitcher') return { eye: [-1.4, 2.26 + portrait * .62, baseballMoundZ - 3.40],
        target: [0, 1.13, baseballPlateZ - baseballPitchDistance * .24], fov: 44 + portrait * 14 }
      if (frame.view === 'field') {
        const depth = clamp((baseballPlateZ - z) / baseballCenterFieldDepth, 0, 1)
        if (play?.phase === 'dead' && play.possession) {
          // Look out from the infield so neither dugout masks the catch.
          return {eye:[x-Math.tanh(x/6)*4,4.2+portrait*2,z+5.6],target:[x,.88,z],fov:42+portrait*12}
        }
        if (play?.phase === 'field' || play?.phase === 'dead' || play?.phase === 'tag') {
          return {eye:[x - 3.8*Math.tanh(x/7), 6.4 + portrait * 3, z + 10], target:[x,.68,z], fov:44 + portrait * 14}
        }
        const slide = .43 + depth * .49
        const throwView = frame.baseball?.phase === 'throw'
        const height = 6.4 + depth * 8 + portrait * 6
        return { eye: [x * slide + (throwView ? 7.1 : 4.1 + depth * 2.8), height, z * slide + 10.2 - depth * 1.2],
          target: [x * (.69 + depth * .28), Math.min(10, y * .83), z - 2.9 + depth * 1.9], fov: 48 + portrait * 13 }
      }
      const hitter = frame.entities.find(entity => entity.id === 'batter')
      const side = (hitter?.x ?? -.45) > 0 ? -1 : 1
      const narrow = clamp((1.68 - aspect) / .95, 0, 1)
      return { eye: [side * (1.38 - narrow * .73), 1.52 + narrow * .15, baseballPlateZ + 3.56 + narrow * .36],
        target: [-side * .62, .94, baseballPlateZ - baseballPitchDistance * .52], fov: 47 + narrow * 14 }
    }
    case 'pingpong': {
      const pan=clamp(x,-1,1)*.39
      return {eye:[1.08+pan,2.66+portrait*.64,4.78+portrait*1.5],target:[pan,.99,z*.095],fov:41+portrait*15}
    }
    case 'sword': {
      const [front,back]=frame.entities
      const center=(front.z+back.z)*.5
      const winner=frame.entities.find(e=>e.boxing?.champion)
      if(winner)return {eye:[winner.x+3.18+portrait,1.55,winner.z+(winner===front?-2.24:2.24)],target:[winner.x,1.42,winner.z],fov:56+portrait*15}
      const duel=frame.fight?.duel
      if(duel?.falling.length){
        const index=duel.falling.includes(Number(focus.slice(1)))?Number(focus.slice(1)):duel.falling[0]
        const e=frame.entities[index], splash=duel.splashes[duel.falling.indexOf(index)]
        const x=splash?.x??e.x,z=splash?.z??e.z
        const reach=Math.hypot(x,z)||1, dx=x/reach,dz=z/reach
        const side=3.45+portrait
        const height=Math.max(-3.2,e.y+.75)
        return {eye:[x+dx*2.35+dz*side,2.4+height*.48,z+dz*2.35-dx*side],
          target:[x,height,z],fov:56+portrait*15}
      }
      const sign=focus==='p1'?-1:1
      const player=sign===1?front:back, rival=sign===1?back:front
      return {eye:[.68*sign+(front.x+back.x)*.5,1.58,center+sign*(3.06+portrait*1.35)],
        target:[rival.x*.78+player.x*.22,1.24,center-sign*.34],fov:54+portrait*22}
    }
    case 'boxing': {
      const [front, back] = frame.entities
      const center = ((front?.x ?? 0) + (back?.x ?? 0)) * .48
      const fallen = (front?.fall??0) > (back?.fall??0) ? front : back
      const fall=fallen?.fall??0
      const winner=frame.entities.find(e=>e.boxing?.champion)
      if(winner){
        const dir=winner.z>0?1:-1
        return {eye:[winner.x+2.32+portrait,1.12,winner.z-dir*1.46],target:[winner.x,1.13,winner.z],fov:56+portrait*14}
      }
      const sign=focus==='p1'?-1:1
      const side=fallen?.z>0?1:-1
      const near=sign===1?front:back
      const rear=(near?.x??0)*.62+center*.38
      return {eye:[rear+(2.6-rear)*fall,1.97+fall*1.9,
        sign*(2.68+portrait*.54)*(1-fall)+side*.32*fall],
        target:[center,1.28-.86*fall,-sign*.18*(1-fall)+side*.84*fall],fov:54+portrait*23+fall*7}
    }
    default:
      return { eye: [depth * .71, Math.max(4, depth * .96) * Math.max(1, 1.3 / aspect), depth * 1.52 + 3.1], target: [0, .35, -depth * .13], fov: 42 }
  }
}
