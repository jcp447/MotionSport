import { baseballRadius } from '../core/baseballBat'

// MLB Official Baseball Rules 2026. Units match the rendered plate and avatar.
export function strikeZone(x: number, y: number, regular: boolean, halfWidth = .18) {
  const width = regular ? halfWidth : .72 - baseballRadius
  const bottom = regular ? .48 : .70 + baseballRadius
  const top = regular ? 1.28 : 1.95 - baseballRadius
  return Math.hypot(Math.max(0, Math.abs(x) - width), Math.max(0, bottom - y, y - top)) <= baseballRadius + 1e-8
}

export type PitchEvent = 'ball' | 'called' | 'swing' | 'tip' | 'foul' | 'foulBunt' | 'hitByPitch'
export function pitchCall(event: PitchEvent, balls: number, strikes: number, outs: number,
  firstOccupied: boolean, caught: boolean) {
  if (event === 'hitByPitch') return 'hitByPitch'
  if (event === 'ball') return balls === 3 ? 'walk' : 'ball'
  if (event === 'foul' || (event === 'tip' && !caught)) return 'foul'
  if (event === 'foulBunt') return strikes === 2 ? 'out' : 'foul'
  if (strikes < 2) return 'strike'
  return !caught && (!firstOccupied || outs === 2) ? 'liveThird' : 'out'
}

// Force disappears when any trailing runner is retired (5.09(b)(6)).
export function forceActive(start: number, bases: boolean[], retired: Set<string>) {
  if (retired.has('batter-runner')) return false
  for (let i=1;i<start;i++) if (!bases[i-1] || retired.has('r'+i)) return false
  return true
}

export function countsBeforeThird(arrival: number, thirdOut: number, kind: 'force'|'beforeFirst'|'tag'|'missedBase',
  preceding = true) {
  return arrival < thirdOut && (kind === 'tag' || (kind === 'missedBase' && !preceding))
}

export function infieldFly(bases: boolean[], outs: number, bunt: boolean, height: number, ordinaryCatch: boolean) {
  return bases[0] && bases[1] && outs < 2 && !bunt && height > 4 && ordinaryCatch
}

// Awards to existing runners only. The batter is not a runner on a balk.
export function advanceAward(bases: boolean[], distance: number) {
  let runs = 0
  for (let i=2;i>=0;i--) {
    if (!bases[i]) continue
    bases[i] = false
    if (i + distance >= 3) runs++
    else bases[i+distance] = true
  }
  return runs
}

export function automaticSteal(bases: boolean[], balls: number, strikes: number, outs: number) {
  return bases[0] && !bases[1] && balls < 3 && strikes < 2 && outs < 2 && balls + strikes >= 2
}

export function winningRuns(scored: number, lead: number, lastHomeHalf: boolean, overFence: boolean) {
  return !lastHomeHalf || overFence ? scored : Math.min(scored, Math.max(0,1-lead))
}

// 6.01(a),(h). Mere proximity to a defender receiving a throw isn't obstruction.
export function pathRuling(onBag: boolean, touchesFairBall: boolean, passedInfielder: boolean,
  impedesFielder: boolean, blockedByIdleDefender: boolean, playOnRunner: boolean) {
  if (touchesFairBall && !passedInfielder || impedesFielder && !onBag) return 'interference'
  if (blockedByIdleDefender && !onBag) return playOnRunner ? 'obstruction' : 'delayed'
  return 'live'
}

// Protect an awarded base, cascading only when there really is a conflict.
export function occupy(bases: boolean[], base: number): number {
  while (base <= 3 && bases[base-1]) base++
  if (base > 3) return 1
  bases[base-1] = true
  return 0
}
