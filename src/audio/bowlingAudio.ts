import { runningSoundContext } from '../core/audio'
import type { BowlingCall, BowlingSound } from '../core/bowling'
import type { TennisMix } from './tennisMix'
import clips from './bowlingVoiceClips.json'

const profiles: Record<Exclude<BowlingSound,'cheer'>,[number,number,number,number]> = {
  step:[140,57,.10,.08], land:[180,70,.15,.13], ballPin:[910,160,.23,.17],
  pinPin:[1160,275,.13,.115], pinFloor:[580,117,.15,.13], machine:[310,75,.32,.068],
}
export class BowlingAudio {
  private ctx?: AudioContext
  private noise?: AudioBuffer
  private voice?: AudioBuffer
  private effectLevel?: GainNode
  private voiceLevel?: GainNode
  private roomLevel?: GainNode
  private roll?: BiquadFilterNode
  private rolling?: GainNode
  private bed?: AudioBufferSourceNode
  private speaking?: AudioBufferSourceNode
  private pending?: keyof typeof clips
  private closed = false

  private open(ctx:AudioContext) {
    this.ctx=ctx
    const noise=this.noise=ctx.createBuffer(1,ctx.sampleRate*2,ctx.sampleRate)
    let seed=873
    const pcm=noise.getChannelData(0)
    for(let i=0;i<pcm.length;i++) {
      seed=Math.imul(seed,1664525)+1013904223|0
      pcm[i]=seed/2147483648
    }
    this.effectLevel=ctx.createGain()
    this.voiceLevel=ctx.createGain()
    this.roomLevel=ctx.createGain()
    for(const node of [this.effectLevel,this.voiceLevel,this.roomLevel]) node.connect(ctx.destination)
    const source=this.bed=ctx.createBufferSource()
    source.buffer=noise
    source.loop=true
    const room=ctx.createBiquadFilter()
    room.type='bandpass'
    room.frequency.value=515
    source.connect(room).connect(this.roomLevel)
    const roll=this.roll=ctx.createBiquadFilter()
    roll.type='lowpass'
    this.rolling=ctx.createGain()
    this.rolling.gain.value=0
    source.connect(roll).connect(this.rolling).connect(this.effectLevel)
    source.start()
    void fetch(import.meta.env.BASE_URL+'audio/bowling-en.mp3').then(response=>{
      if(!response.ok) throw new Error('Bowling voice unavailable')
      return response.arrayBuffer()
    }).then(data=>ctx.decodeAudioData(data)).then(data=>{if(!this.closed) this.voice=data}).catch(()=>{})
  }

  update(events:{kind:BowlingSound;strength:number}[],speed:number,mix:TennisMix,paused:boolean) {
    const ctx=runningSoundContext()
    if(!ctx || this.closed) return
    if(!this.ctx) this.open(ctx)
    const now=ctx.currentTime
    this.effectLevel!.gain.setTargetAtTime(paused?0:mix.effects,now,.02)
    this.voiceLevel!.gain.setTargetAtTime(paused?0:mix.announcer,now,.02)
    this.roomLevel!.gain.setTargetAtTime(paused?0:mix.crowd*.016,now,.08)
    this.rolling!.gain.setTargetAtTime(speed*.0065,now,.045)
    this.roll!.frequency.setTargetAtTime(115+speed*27,now,.040)
    if(paused) return
    for(const event of events) this.effect(event.kind,event.strength)
    if(this.pending&&this.voice&&mix.announcer) {
      this.speaking?.stop()
      const source=this.speaking=ctx.createBufferSource()
      source.buffer=this.voice
      source.connect(this.voiceLevel!)
      const [at,duration]=clips[this.pending]
      this.pending=undefined
      source.start(now,at,duration)
      source.onended=()=>{ source.disconnect(); if (this.speaking===source) this.speaking=undefined }
    }
  }

  announce(call:BowlingCall|'win'|'lose') {this.pending=call}

  private effect(kind:BowlingSound,strength:number) {
    const ctx=this.ctx!, at=ctx.currentTime
    const [high,low,duration,volume]=kind==='cheer'?[1940,620,.68,.105]:profiles[kind]
    const gain=ctx.createGain(), tone=ctx.createBiquadFilter(), source=ctx.createBufferSource()
    source.buffer=this.noise!
    tone.type='bandpass'
    tone.Q.value=kind==='cheer'?.64:1.55
    tone.frequency.setValueAtTime(high,at)
    tone.frequency.exponentialRampToValueAtTime(low,at+duration*.70)
    gain.gain.setValueAtTime(.0001,at)
    gain.gain.exponentialRampToValueAtTime(volume * (.30+strength*.70),at+(kind==='cheer'?.10:.007))
    gain.gain.exponentialRampToValueAtTime(.0001,at+duration)
    source.connect(tone).connect(gain).connect(kind==='cheer'?this.roomLevel!:this.effectLevel!)
    if(kind==='cheer') gain.connect(this.effectLevel!)
    source.start(at,(at*.461)%1,duration)
    source.onended=()=>{source.disconnect();tone.disconnect();gain.disconnect()}
  }

  dispose() {
    this.closed=true
    this.speaking?.stop()
    this.bed?.stop()
    this.effectLevel?.disconnect()
    this.voiceLevel?.disconnect()
    this.roomLevel?.disconnect()
  }
}
