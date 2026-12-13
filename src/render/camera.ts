import { bowlingLane } from '../core/bowling'
import { baseballMoundZ, baseballPlateZ } from '../core/baseballField'
import type { GameFrame, SportId } from '../core/types'

type Position = [number, number, number]
interface CameraShot { eye: Position; target: Position; fov: number }
const clamp = (n: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, n))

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
      const flag = frame.entities.find(e => e.id === 'cup')
      const dx = (flag?.x ?? 0) - x, dz = (flag?.z ?? -6) - z
      const d = Math.hypot(dx, dz) || 1, ux = dx / d, uz = dz / d
      if (frame.view === 'flight') {
        return { eye: [x * .69 + 2.9, 4.1 + y * .50, Math.min(17, z + 7.6)], target: [x * .83, Math.min(2.2, y * .55), z - 1.5], fov: 45 + portrait * 10 }
      }
      const close = frame.view === 'putt'
      const behind = close ? 3.5 : 6.0
      return { eye: [x - ux * behind - uz * 1.7, close ? 2.3 : 3.25, z - uz * behind + ux * 1.7],
        target: [x + ux * Math.min(d, close ? 1.9 : 5), close ? .27 : .56, z + uz * Math.min(d, close ? 1.9 : 5)], fov: 43 + portrait * 10 }
    }
    case 'baseball': {
      if (frame.finished) {
        const battingSide = frame.baseball?.scoreboard?.half === 'bottom' ? 1 : 0
        const player = frame.entities.find(entity => entity.id === (Number(focus.slice(1)) === battingSide ? 'batter' : 'pitcher'))
        if (player) {
          const sign = player.yaw === 0 ? 1 : -1
          return { eye: [player.x + 2.45, 2.15 + portrait * .7, player.z + sign * (3.4 + portrait)],
            target: [player.x, 1.15, player.z], fov: 47 + portrait * 7 }
        }
      }
      if (frame.view === 'home-run') {
        const runner = frame.entities.find(entity => entity.id === 'batter')
        const carry = Math.max(-13, z)
        return { eye: [3.7 + x * .25, 7.5 + portrait * 2.4, 12 + carry * .30],
          target: [x * .40, Math.min(3.2, y * .50), .45 * carry + .55 * (runner?.z ?? 6)], fov: 51 + portrait * 11 }
      }
      if (frame.view === 'pitcher') return { eye: [-1.35, 2.30 + portrait * .5, baseballMoundZ - 3.15],
        target: [0, 1.18, baseballPlateZ - 1.35], fov: 46 + portrait * 14 }
      if (frame.view === 'field') return { eye: [6.9 + x * .39, 9.4 + portrait * 3, z * .50 + 10.1], target: [x * .74, Math.min(2.8, y * .52), z - .65], fov: 48 + portrait * 9 }
      const hitter = frame.entities.find(entity => entity.id === 'batter')
      const side = (hitter?.x ?? -.45) > 0 ? -1 : 1
      const narrow = clamp((1.7 - aspect) / .95, 0, 1)
      return { eye: [side * (1.10 - narrow * .29), 1.75 + narrow * .16, baseballPlateZ + 1.72],
        target: [-side * (.17 + narrow * .17), .35, 2.40 + narrow * .25], fov: 64 + narrow * 9 }
    }
    case 'boxing': {
      const front = frame.entities.find(e => e.id === 'p0')
      const back = frame.entities.find(e => e.id === 'p1')
      const shift = ((front?.x ?? 0) + (back?.x ?? 0)) * .42
      return { eye: [3.65 + shift, 2.44 + portrait, 4.75 + portrait], target: [shift, 1.25, -.07], fov: 36 + portrait * 13 }
    }
    default:
      return { eye: [depth * .71, Math.max(4, depth * .96) * Math.max(1, 1.3 / aspect), depth * 1.52 + 3.1], target: [0, .35, -depth * .13], fov: 42 }
  }
}
