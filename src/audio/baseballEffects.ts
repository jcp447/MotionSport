import { runningSoundContext } from '../core/audio'
import type { BaseballSound } from '../core/types'
import type { TennisMix } from './tennisMix'

const effects = {
  swing: { frequency: 1200, end: 460, seconds: .14, attack: .017, gain: .16 },
  glove: { frequency: 940, end: 240, seconds: .095, attack: .003, gain: .37 },
  dirt: { frequency: 810, end: 310, seconds: .115, attack: .005, gain: .21 },
  grass: { frequency: 1700, end: 560, seconds: .075, attack: .004, gain: .12 },
  wall: { frequency: 530, end: 205, seconds: .2, attack: .003, gain: .35 },
  step: { frequency: 460, end: 180, seconds: .106, attack: .009, gain: .13 },
  slide: { frequency: 1800, end: 490, seconds: .23, attack: .025, gain: .15 },
  crowd: { frequency: 880, end: 540, seconds: 1.65, attack: .14, gain: .29 },
} satisfies Record<BaseballSound['kind'], { frequency: number; end: number; seconds: number; attack: number; gain: number }>

export class BaseballEffects {
  private noise?: AudioBuffer
  private playing = new Set<AudioBufferSourceNode>()

  update(events: BaseballSound[], mix: TennisMix, paused: boolean) {
    if (paused) { this.dispose(); return }
    const ctx = runningSoundContext()
    if (!ctx || !events.length) return
    if (!this.noise) {
      this.noise = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate)
      const samples = this.noise.getChannelData(0)
      let seed = 9847
      for (let i = 0; i < samples.length; i++) {
        seed = (Math.imul(seed, 1664525) + 1013904223) | 0
        samples[i] = seed / 2147483648
      }
    }
    const at = ctx.currentTime
    for (const { kind, strength } of events) {
      const { frequency, end, seconds, attack, gain } = effects[kind]
      const volume = (kind === 'crowd' ? mix.crowd : mix.effects) * gain * (.22 + .78 * strength)
      if (volume < .0002) continue
      const sample = ctx.createBufferSource(), range = ctx.createBiquadFilter(), envelope = ctx.createGain()
      sample.buffer = this.noise
      range.type = 'bandpass'
      range.Q.value = kind === 'crowd' ? .42 : .85
      range.frequency.setValueAtTime(frequency * (.8 + .4 * strength), at)
      range.frequency.exponentialRampToValueAtTime(end, at + seconds)
      envelope.gain.setValueAtTime(.0001, at)
      envelope.gain.exponentialRampToValueAtTime(volume, at + attack)
      envelope.gain.exponentialRampToValueAtTime(.0001, at + seconds)
      sample.connect(range).connect(envelope).connect(ctx.destination)
      this.playing.add(sample)
      sample.onended = () => {
        this.playing.delete(sample)
        sample.disconnect()
        range.disconnect()
        envelope.disconnect()
      }
      sample.start(at, Math.random() * (2 - seconds), seconds)
      if (kind === 'glove' || kind === 'wall' || kind === 'dirt') {
        const resonance = ctx.createOscillator()
        const decay = ctx.createGain()
        const hz = kind === 'wall' ? 106 : kind === 'glove' ? 168 : 230
        resonance.frequency.setValueAtTime(hz * (1 + strength * .25), at)
        resonance.frequency.exponentialRampToValueAtTime(hz * .54, at + seconds)
        decay.gain.setValueAtTime(.0001, at)
        decay.gain.linearRampToValueAtTime(volume * .32, at + .004)
        decay.gain.exponentialRampToValueAtTime(.0001, at + seconds)
        resonance.connect(decay).connect(ctx.destination)
        resonance.start(at)
        resonance.stop(at + seconds)
      }
    }
  }

  dispose() {
    for (const sample of this.playing) sample.stop()
    this.playing.clear()
  }
}
