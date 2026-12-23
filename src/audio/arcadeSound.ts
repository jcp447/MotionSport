import { runningSoundContext } from '../core/audio'

// Local impact synthesis. One short transient and a damped resonant body.
export function arcadeSound(cue: string, call?: string) {
  const ctx = runningSoundContext()
  if (!ctx) return
  const bell = cue === 'bell',
    t = ctx.currentTime
  const hz: Record<string, number> = {
    bell: 830,
    punch: 105,
    guard: 170,
    down: 63,
    drive: 720,
    putt: 415,
    sand: 130,
    water: 92,
    paddle: 650,
    table: 390,
    net: 185,
    cup: 910,
  }
  const h = hz[cue] ?? 240,
    duration = bell ? 1.18 : h > 350 ? 0.071 : 0.2
  const gain = ctx.createGain(),
    o = ctx.createOscillator()
  o.frequency.setValueAtTime(h, t)
  o.frequency.exponentialRampToValueAtTime(h * (bell ? 0.99 : 0.53), t + duration)
  gain.gain.setValueAtTime(0.17, t)
  gain.gain.exponentialRampToValueAtTime(0.0001, t + duration)
  o.connect(gain)
  gain.connect(ctx.destination)
  o.start()
  o.stop(t + duration)
  const noise = ctx.createBufferSource(),
    buf = ctx.createBuffer(1, Math.ceil(ctx.sampleRate * duration * 0.6), ctx.sampleRate)
  const a = buf.getChannelData(0)
  for (let i = 0; i < a.length; i++) a[i] = (Math.random() - 0.5) * (1 - i / a.length) * (bell ? 0.11 : 1)
  noise.buffer = buf
  noise.connect(gain)
  noise.start()
  if (call && 'speechSynthesis' in window && !speechSynthesis.speaking) {
    const line = new SpeechSynthesisUtterance(call)
    line.lang = 'en-US'
    line.rate = 1.1
    speechSynthesis.speak(line)
  }
}
