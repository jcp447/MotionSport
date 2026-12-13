import { runningSoundContext } from '../core/audio'
import type { BowlingCall, BowlingSoundEvent } from '../core/bowling'
import type { Vec3 } from '../motion/types'
import type { TennisMix } from './tennisMix'
import clips from './bowlingVoiceClips.json'

const profiles:Record<BowlingSoundEvent['kind'],{
  filter:number; floor:number; length:number; gain:number; modes:number[]
}>={
  step:{filter:480,floor:145,length:.11,gain:.047,modes:[108,189]},
  land:{filter:640,floor:105,length:.20,gain:.11,modes:[63,108,214]},
  ballPin:{filter:2610,floor:460,length:.30,gain:.19,modes:[88,166,382,726]},
  pinPin:{filter:3250,floor:435,length:.11,gain:.10,modes:[265,622,1045]},
  pinFloor:{filter:1970,floor:255,length:.15,gain:.11,modes:[144,296,558]},
  machine:{filter:1140,floor:165,length:.38,gain:.068,modes:[57,106,223]},
  cheer:{filter:2240,floor:650,length:.72,gain:.085,modes:[]},
  gutter:{filter:850,floor:140,length:.17,gain:.08,modes:[73,145]},
  pitBall:{filter:610,floor:81,length:.27,gain:.14,modes:[61,97,162]},
  pitPin:{filter:1660,floor:206,length:.15,gain:.071,modes:[141,332,524]},
  slide:{filter:812,floor:340,length:.14,gain:.035,modes:[]},
}
const recorded={
  ballPin:[[0,.38],[.46,.30]],
  pinPin:[[.84,.22],[1.16,.22]],
  pinFloor:[[.84,.18],[1.16,.18]],
} as const
const attenuation=(distance:number)=>1/(1+(distance*.23)**1.37)
type Roll = { speed:number; contact:number; slip:number; ball?:Vec3; listener:Vec3 }

export class BowlingAudio {
  private ctx?:AudioContext
  private noise?:AudioBuffer
  private voice?:AudioBuffer
  private wood?:AudioBuffer
  private effects?:GainNode
  private announcer?:GainNode
  private ambience?:GainNode
  private master?:DynamicsCompressorNode
  private roll?:BiquadFilterNode
  private rollPan?:StereoPannerNode
  private rolling?:GainNode
  private bed?:AudioBufferSourceNode
  private speaking?:AudioBufferSourceNode
  private pending?:keyof typeof clips
  private active=0
  private variant=0
  private closed=false

  private open(ctx:AudioContext) {
    this.ctx=ctx
    const noise=this.noise=ctx.createBuffer(1,ctx.sampleRate*3,ctx.sampleRate)
    let seed=873
    const pcm=noise.getChannelData(0)
    for(let i=0;i<pcm.length;i++) {
      seed=Math.imul(seed,1664525)+1013904223|0
      pcm[i]=seed/2147483648
    }
    const master=this.master=ctx.createDynamicsCompressor()
    master.threshold.value=-16
    master.attack.value=.004
    master.release.value=.15
    master.connect(ctx.destination)
    this.effects=ctx.createGain()
    this.announcer=ctx.createGain()
    this.ambience=ctx.createGain()
    for(const node of [this.effects,this.announcer,this.ambience]) node.connect(master)
    const source=this.bed=ctx.createBufferSource()
    source.buffer=noise
    source.loop=true
    const room=ctx.createBiquadFilter()
    room.type='bandpass'
    room.frequency.value=485
    source.connect(room).connect(this.ambience)
    const roll=this.roll=ctx.createBiquadFilter()
    roll.type='lowpass'
    this.rolling=ctx.createGain()
    this.rollPan=ctx.createStereoPanner()
    this.rolling.gain.value=0
    source.connect(roll).connect(this.rolling).connect(this.rollPan).connect(this.effects)
    source.start()
    void this.load('bowling-en',ctx).then(buffer=>{if(!this.closed) this.voice=buffer})
    void this.load('bowling-wood',ctx).then(buffer=>{if(!this.closed) this.wood=buffer})
  }

  private async load(name:string,ctx:AudioContext) {
    try {
      const response=await fetch(import.meta.env.BASE_URL+'audio/'+name+'.mp3')
      return response.ok ? await ctx.decodeAudioData(await response.arrayBuffer()) : undefined
    } catch { return undefined }
  }

  update(events:BowlingSoundEvent[],roll:Roll,mix:TennisMix,paused:boolean) {
    const ctx=runningSoundContext()
    if(!ctx||this.closed) return
    if(!this.ctx) this.open(ctx)
    const now=ctx.currentTime,lateral=(roll.ball?.x??0)-roll.listener.x
    const distance=roll.ball?Math.hypot(lateral,roll.ball.y-roll.listener.y,roll.ball.z-roll.listener.z):12
    this.effects!.gain.setTargetAtTime(paused?0:mix.effects,now,.022)
    this.announcer!.gain.setTargetAtTime(paused?0:mix.announcer,now,.022)
    this.ambience!.gain.setTargetAtTime(paused?0:mix.crowd*.019,now,.085)
    this.rolling!.gain.setTargetAtTime(roll.contact*attenuation(distance)*Math.min(.16,roll.speed*.020),now,.052)
    this.roll!.frequency.setTargetAtTime(112+roll.speed*24+Math.min(5,roll.slip)*77,now,.040)
    this.rollPan!.pan.setTargetAtTime(Math.max(-.70,Math.min(.70,lateral/(distance+1)*1.8)),now,.042)
    if(paused) return
    // Keep the strongest transients in a dense collision frame. Each voice
    // has a finite envelope and the compressor catches summed peaks.
    for(const event of [...events].sort((a,b)=>b.strength-a.strength).slice(0,7))
      if(this.active<15) this.effect(event,roll.listener)
    if(this.pending&&this.voice&&mix.announcer) {
      this.speaking?.stop()
      const voice=this.speaking=ctx.createBufferSource()
      voice.buffer=this.voice
      voice.connect(this.announcer!)
      const [at,duration]=clips[this.pending]
      this.pending=undefined
      voice.start(now,at,duration)
      voice.onended=()=>{voice.disconnect();if(this.speaking===voice) this.speaking=undefined}
    }
  }

  announce(call:BowlingCall|'win'|'lose') {this.pending=call}

  private effect({kind,strength,at:point}:BowlingSoundEvent,listener:Vec3) {
    const ctx=this.ctx!,at=ctx.currentTime
    const profile=profiles[kind]
    const variation=1+(++this.variant%7-3)*.039
    const distance=point?Math.hypot(point.x-listener.x,point.y-listener.y,point.z-listener.z):2
    const source=ctx.createBufferSource(), tone=ctx.createBiquadFilter(), level=ctx.createGain(), pan=ctx.createStereoPanner()
    const strengthGain=(.23+.77*strength)*Math.max(kind==='ballPin'?.39:.20,attenuation(distance))
    const sample=Object.hasOwn(recorded,kind)?recorded[kind as keyof typeof recorded][this.variant%2]:undefined
    const useWood=sample&&this.wood
    pan.pan.value=point?Math.max(-.8,Math.min(.8,(point.x-listener.x)/(distance+1)*1.9)):0
    pan.connect(kind==='cheer'?this.ambience!:this.effects!)
    tone.type=useWood?'lowpass':'bandpass'
    tone.frequency.setValueAtTime(profile.filter*variation+(useWood?3300:0),at)
    tone.frequency.exponentialRampToValueAtTime(profile.floor+(useWood?980:0),at+profile.length)
    tone.Q.value=useWood?.56:.78
    level.gain.setValueAtTime(.0001,at)
    level.gain.exponentialRampToValueAtTime((useWood?.47:profile.gain)*strengthGain,at+(kind==='cheer'?.11:.004))
    level.gain.exponentialRampToValueAtTime(.0001,at+Math.max(profile.length,sample?.[1]??0))
    source.buffer=useWood?this.wood!:this.noise!
    source.playbackRate.value=.93+.10*strength+(variation-1)*.65
    source.connect(tone).connect(level).connect(pan)
    this.active++
    source.start(at,useWood?sample![0]:(at*.47)%1,useWood?sample![1]:profile.length)
    for(const [i,mode] of profile.modes.entries()) {
      const body=ctx.createOscillator(), envelope=ctx.createGain()
      const end=at+Math.max(.038,profile.length*(.71-i*.13))
      body.type=i===0?'sine':'triangle'
      body.frequency.setValueAtTime(mode*variation,at)
      body.frequency.exponentialRampToValueAtTime(mode*.77,end)
      envelope.gain.setValueAtTime(profile.gain*strengthGain/(1.45+i*.67),at)
      envelope.gain.exponentialRampToValueAtTime(.0001,end)
      body.connect(envelope).connect(pan)
      body.start(at)
      body.stop(end)
      body.onended=()=>{body.disconnect();envelope.disconnect()}
    }
    source.onended=()=>{this.active--;source.disconnect();tone.disconnect();level.disconnect();pan.disconnect()}
  }

  dispose() {
    this.closed=true
    this.speaking?.stop()
    this.bed?.stop()
    this.effects?.disconnect()
    this.announcer?.disconnect()
    this.ambience?.disconnect()
    this.master?.disconnect()
  }
}
