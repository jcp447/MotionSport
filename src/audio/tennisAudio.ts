import { runningSoundContext } from '../core/audio'
import type { Lang } from '../core/types'
import type { TennisEvent } from '../core/tennisEvents'
import timings from './tennisVoiceClips.json'

import type { TennisMix } from './tennisMix'
const voiceTiming: Record<Lang,Record<string,number[]>> = timings
const clamp = (n: number) => Math.min(1,Math.max(0,n))

// Synthetic grains and transients are rendered from a reusable noise buffer.
export class TennisAudio {
  private context?: AudioContext
  private noise?: AudioBuffer
  private voice?: AudioBuffer
  private effects?: GainNode
  private announcer?: GainNode
  private crowd?: GainNode
  private atmosphere?: AudioBufferSourceNode
  private pending: string[] = []
  private speech = new Set<AudioBufferSourceNode>()
  private nextVoice = 0
  private stopped = false
  private previousMix?: TennisMix
  private paused = false

  constructor(private lang: Lang) {}

  private open(ctx: AudioContext) {
    this.context = ctx
    this.noise = ctx.createBuffer(1,ctx.sampleRate*3,ctx.sampleRate)
    const samples = this.noise.getChannelData(0)
    let seeded = 9827
    for (let i=0;i<samples.length;i++) {
      seeded = Math.imul(seeded,1664525)+1013904223|0
      samples[i] = seeded/2147483648
    }
    this.effects = ctx.createGain()
    this.announcer = ctx.createGain()
    this.crowd = ctx.createGain()
    for (const bus of [this.effects,this.announcer,this.crowd]) {
      bus.gain.value = 0
      bus.connect(ctx.destination)
    }
    const ambience = this.atmosphere = ctx.createBufferSource()
    ambience.buffer = this.noise
    ambience.loop = true
    const low = ctx.createBiquadFilter(), high = ctx.createBiquadFilter()
    low.type = 'lowpass'; low.frequency.value = 760
    high.type = 'highpass'; high.frequency.value = 170
    ambience.connect(low).connect(high).connect(this.crowd)
    ambience.start()
    this.loadVoice(ctx)
  }

  private loadVoice(ctx: AudioContext) {
    const language = this.lang
    void fetch(import.meta.env.BASE_URL+'audio/tennis-'+language+'.mp3')
      .then(response => { if (!response.ok) throw new Error('Voice sprite unavailable'); return response.arrayBuffer() })
      .then(bytes=>ctx.decodeAudioData(bytes))
      .then(decoded=>{ if (!this.stopped && this.lang === language) this.voice = decoded })
      .catch(()=>{})
  }

  update(events: TennisEvent[], mix: TennisMix, paused: boolean, lang: Lang) {
    const ctx = runningSoundContext()
    if (this.stopped) return
    if (!ctx) {
      for (const event of events) {
        if (event.kind === 'live') this.pending.length = 0
        if (event.kind === 'call' && !paused && mix.announcer) this.pending.push(...event.clips)
      }
      if (this.pending.length>16) this.pending.splice(0,this.pending.length-16)
      return
    }
    if (lang !== this.lang) {
      this.stopVoice()
      this.voice = undefined
      this.lang = lang
      if (this.context) this.loadVoice(ctx)
    }
    if (!this.context) this.open(ctx)
    if (paused !== this.paused || mix !== this.previousMix) {
      this.effects!.gain.setTargetAtTime(paused ? 0 : clamp(mix.effects),ctx.currentTime,.018)
      this.announcer!.gain.setTargetAtTime(paused ? 0 : clamp(mix.announcer),ctx.currentTime,.018)
      this.crowd!.gain.setTargetAtTime((paused ? .008 : .14)*clamp(mix.crowd),ctx.currentTime,.12)
      if (paused || !mix.announcer) this.stopVoice()
      this.paused = paused
      this.previousMix = mix
    }
    if (paused) return
    for (const item of events) {
      if (item.kind === 'live') this.stopVoice()
      else if (item.kind === 'call') {
        if (mix.announcer) this.pending.push(...item.clips)
      } else if (mix.effects>0) this.effect(item)
    }
    if (this.voice && this.pending.length) {
      for (const key of this.pending.splice(0)) {
        const clip = voiceTiming[this.lang][key]
        if (!clip) continue
        const source = ctx.createBufferSource()
        const start = Math.max(ctx.currentTime+.006,this.nextVoice)
        source.buffer = this.voice
        source.connect(this.announcer!)
        this.speech.add(source)
        source.onended = () => { this.speech.delete(source); source.disconnect() }
        source.start(start,clip[0],clip[1])
        this.nextVoice = start+clip[1]+.078
      }
    } else if (this.pending.length>16) this.pending.splice(0,this.pending.length-16)
  }

  private stopVoice() {
    this.pending.length = 0
    for (const source of this.speech) {
      source.stop()
      source.disconnect()
    }
    this.speech.clear()
    this.nextVoice = 0
  }

  private effect(event: Exclude<TennisEvent,{kind:'live'|'call'}>) {
    const ctx = this.context!, at = ctx.currentTime
    const bus = this.effects!, pan = ctx.createStereoPanner()
    pan.pan.value = Math.max(-.8,Math.min(.8,event.at.x/8))
    pan.connect(bus)
    let layers = 0
    const done = () => { if (--layers===0) pan.disconnect() }
    const grain = (freq: number, end: number, q: number, peak: number, seconds: number, attack = .003) => {
      const sample = ctx.createBufferSource(), gain = ctx.createGain(), range = ctx.createBiquadFilter()
      sample.buffer = this.noise!
      range.type = 'bandpass'; range.Q.value = q
      range.frequency.setValueAtTime(freq,at)
      range.frequency.exponentialRampToValueAtTime(end,at+seconds)
      gain.gain.setValueAtTime(.0001,at)
      gain.gain.exponentialRampToValueAtTime(Math.max(.0002,peak),at+attack)
      gain.gain.exponentialRampToValueAtTime(.0001,at+seconds)
      sample.connect(range).connect(gain).connect(pan)
      layers++
      sample.onended = () => { sample.disconnect(); range.disconnect(); gain.disconnect(); done() }
      sample.start(at,at%2,seconds)
    }
    const resonance = (freq: number, end: number, peak: number, seconds: number, type: OscillatorType = 'sine') => {
      const osc = ctx.createOscillator(), gain = ctx.createGain()
      osc.type = type
      osc.frequency.setValueAtTime(freq,at)
      osc.frequency.exponentialRampToValueAtTime(end,at+seconds)
      gain.gain.setValueAtTime(Math.max(.0002,peak),at)
      gain.gain.exponentialRampToValueAtTime(.0001,at+seconds)
      osc.connect(gain).connect(pan)
      layers++
      osc.onended = () => { osc.disconnect(); gain.disconnect(); done() }
      osc.start(at)
      osc.stop(at+seconds)
    }
    const spin = clamp((event.spin ?? 0)/130)
    const speed = clamp(event.speed/23)
    switch (event.kind) {
      case 'strings': {
        const punch = (.39+.61*speed)*(event.touch ?? 1)
        grain(2740+880*speed,720,.74,.50*punch,.065+spin*.027)
        grain(980,260,1,.28*punch,.116)
        resonance(217+speed*58,112,.24*punch,.079,'triangle')
        break
      }
      case 'bounce': {
        const weight = clamp(event.speed/7.8)
        grain(760+920*weight,280,.85,.042+.25*weight,.047+.024*weight)
        resonance(148+90*weight,75,.025+.18*weight,.064)
        break
      }
      case 'swing': {
        const energy = clamp(event.speed/13)
        grain(430+680*energy,750+1540*energy,.74,.11+.25*energy,.145+.075*energy,.036)
        break
      }
      case 'mesh':
        grain(770+680*speed,260,.75,.11+.22*speed,.12+.065*speed)
        resonance(105,54,.09+.14*speed,.14)
        break
      case 'tape':
        grain(1915+360*speed,490,1.30,.15+.26*speed,.12)
        resonance(324,159,.14+.33*speed,.098,'triangle')
        break
      case 'stands':
        grain(420,170,1.15,.10+.16*speed,.22)
        resonance(102,61,.05+.18*speed,.16)
        break
      case 'wall':
        grain(1930,620,1.7,.12+.20*speed,.092)
        resonance(194,95,.12+.24*speed,.13,'triangle')
        break
    }
  }

  dispose() {
    this.stopped = true
    this.stopVoice()
    this.atmosphere?.stop()
    this.atmosphere?.disconnect()
    this.effects?.disconnect()
    this.announcer?.disconnect()
    this.crowd?.disconnect()
  }
}
