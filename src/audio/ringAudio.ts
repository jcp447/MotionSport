import { runningSoundContext } from '../core/audio'
import type { RingSound } from '../core/types'
import type { TennisMix } from './tennisMix'

// Local synthesis only. All transients share one noise buffer per AudioContext.
let noise: AudioBuffer | undefined
export function playRingSound({ cue, strength }: RingSound, mix: TennisMix, boxing = false) {
  const ctx = runningSoundContext()
  if (!ctx) return
  const t = ctx.currentTime
  const volume = mix.effects * Math.min(1, 0.32 + strength * 0.68)
  function envelope(source: AudioScheduledSourceNode, level: number, duration: number, attack = 0.004) {
    const gain = ctx!.createGain()
    gain.gain.setValueAtTime(0.00001, t)
    gain.gain.exponentialRampToValueAtTime(Math.max(0.00001, level), t + attack)
    gain.gain.exponentialRampToValueAtTime(0.00001, t + duration)
    source.connect(gain)
    gain.connect(ctx!.destination)
    source.start(t)
    source.stop(t + duration)
  }
  function tone(start: number, end: number, duration: number, level: number) {
    const o = ctx!.createOscillator()
    o.frequency.setValueAtTime(start, t)
    o.frequency.exponentialRampToValueAtTime(end, t + duration * 0.52)
    envelope(o, volume * level, duration)
  }
  function rustle(from: number, to: number, duration: number, level: number, attack = 0.003) {
    if (!noise || noise.sampleRate !== ctx!.sampleRate) {
      noise = ctx!.createBuffer(1, ctx!.sampleRate * 2, ctx!.sampleRate)
      const samples = noise.getChannelData(0)
      for (let j = 0; j < samples.length; j++) samples[j] = Math.random() * 2 - 1
    }
    const s = ctx!.createBufferSource(),
      filter = ctx!.createBiquadFilter(),
      gain = ctx!.createGain()
    s.buffer = noise
    filter.type = 'bandpass'
    filter.frequency.setValueAtTime(from, t)
    filter.frequency.exponentialRampToValueAtTime(to, t + duration)
    gain.gain.setValueAtTime(0, t)
    gain.gain.linearRampToValueAtTime(level, t + attack)
    gain.gain.exponentialRampToValueAtTime(0.00001, t + duration)
    s.connect(filter)
    filter.connect(gain)
    gain.connect(ctx!.destination)
    s.start(t)
    s.stop(t + duration)
  }
  if (cue === 'bell' || cue === 'win') {
    for (const f of [790, 1182, 1850, 2510]) tone(f, f * 0.999, 1.52, 0.083)
    rustle(4400, 1400, 0.075, 0.19 * volume)
  }
  if (cue === 'crowd' || cue === 'win') {
    rustle(510, 1450, 1.94, mix.crowd * 0.88 * strength, 0.24)
    rustle(2440, 900, 1.82, mix.crowd * 0.44 * strength, 0.37)
  }
  if (cue === 'splash') {
    tone(168,45,.29,.26)
    rustle(480,2400,.59,volume*.91,.035)
    rustle(3100,260,1.08,volume*.66,.105)
  }
  if (cue === 'clash') {
    for (const f of [635, 1473, 2690]) tone(f, f*.96, .31, .092)
    rustle(5100, 900, .115, volume*.55)
  }
  if (cue === 'count') tone(730, 390, .095, .14)
  if (cue === 'whiff') rustle(1250, 290, .13, volume * .17, .013)
  if (boxing && cue === 'punch') {
    const heavy = Math.min(1, Math.max(0, (strength - .48) / .48))
    tone(196 - heavy * 44, 94 - heavy * 47, .114 + .118 * heavy, .19 + .18 * heavy)
    rustle(2840, 570, .072 + heavy * .05, .49 * volume)
    rustle(460, 110, .13 + .15 * heavy, (.22 + .59 * heavy) * volume)
    return
  }
  if (cue === 'air') rustle(2100, 390, 0.18, 0.23 * volume, 0.048)
  if (cue === 'punch' || cue === 'guard') {
    const blocked = cue === 'guard'
    tone(blocked ? 216 : 168, blocked ? 121 : 53, 0.195, 0.32)
    rustle(blocked ? 870 : 3000, 350, 0.118, 0.63 * volume)
    rustle(370, 135, 0.255, 0.74 * volume)
  }
  if (cue === 'step' || cue === 'down') {
    tone(116, 51, 0.34, cue === 'step' ? 0.094 : 0.43)
    rustle(750, 155, 0.38, volume * (cue === 'step' ? 0.24 : 0.8))
  }
}
