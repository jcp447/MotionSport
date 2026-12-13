import { runningSoundContext } from '../core/audio'
import clips from './baseballVoiceClips.json'

export class BaseballAnnouncer {
  private voice?: AudioBuffer
  private speaking?: AudioBufferSourceNode
  private pending?: keyof typeof clips
  private loading = false
  private disposed = false

  announce(call: keyof typeof clips) {
    this.pending = call
  }

  update(volume: number, paused: boolean) {
    const ctx = runningSoundContext()
    if (!ctx || this.disposed) return
    if (!this.loading) {
      this.loading = true
      void fetch(import.meta.env.BASE_URL + 'audio/baseball-en.mp3').then(async response => {
        if (!response.ok || this.disposed) return
        const voice = await ctx.decodeAudioData(await response.arrayBuffer())
        if (!this.disposed) this.voice = voice
      }).catch(() => { /* The game can continue without voice. */ })
    }
    if (paused || !volume) {
      this.speaking?.stop()
      this.speaking = undefined
      if (!volume) this.pending = undefined
      return
    }
    if (!this.pending || !this.voice) return
    const [offset, duration] = clips[this.pending]
    this.pending = undefined
    this.speaking?.stop()
    const source = this.speaking = ctx.createBufferSource()
    const gain = ctx.createGain()
    gain.gain.value = volume
    source.buffer = this.voice
    source.connect(gain).connect(ctx.destination)
    source.onended = () => {
      source.disconnect()
      gain.disconnect()
      if (this.speaking === source) this.speaking = undefined
    }
    source.start(ctx.currentTime, offset, duration)
  }

  dispose() {
    this.disposed = true
    this.speaking?.stop()
    this.speaking = undefined
  }
}
