import type { Action } from '../core/types'
export type Profile = { name: string; color: string; calibrated: boolean }
export type Packet =
  | { t: 'hello'; key: string; profile: Profile }
  | { t: 'profile'; profile: Profile }
  | { t: 'game'; sport: string | null; status: string }
  | { t: 'action' | 'motion'; action: Action; seq: number }
  | { t: 'ping' | 'pong'; seq: number }
  | { t: 'bye'; reason: 'left' | 'kicked' }
export function validAction(a: unknown): a is Action {
  if (!a || typeof a !== 'object') return false
  const { kind, power, aim, spin } = a as Action
  return typeof kind === 'string' && /^[a-z][a-z0-9_-]{0,31}$/i.test(kind)
    && [power, aim, spin].every(n => Number.isFinite(n) && Math.abs(n) <= 1) && power >= 0
}
function validProfile(p: Profile) {
  return p && typeof p.name === 'string' && p.name.trim().length > 0 && p.name.length <= 24
    && !/[\u0000-\u001f\u007f\u202a-\u202e\u2066-\u2069]/u.test(p.name)
    && typeof p.color === 'string' && /^#[0-9a-f]{6}$/i.test(p.color) && typeof p.calibrated === 'boolean'
}
export function normalizeProfile(name: string, color: string, calibrated: boolean): Profile {
  return { name: name.replace(/[\u0000-\u001f\u007f\u202a-\u202e\u2066-\u2069]/gu, '').trim().slice(0, 24) || 'Player',
    color: /^#[0-9a-f]{6}$/i.test(color) ? color : '#a6d559', calibrated }
}
export function readPacket(raw: unknown): Packet | null {
  if (typeof raw !== 'string' || raw.length > 1024) return null
  try {
    const p = JSON.parse(raw) as Packet
    switch (p?.t) {
      case 'hello': return validProfile(p.profile) && typeof p.key === 'string' && /^[a-f0-9]{32}$/.test(p.key) ? p : null
      case 'profile': return validProfile(p.profile) ? p : null
      case 'game': return (p.sport === null || ['tennis','bowling','golf','boxing','baseball','pingpong','badminton','volleyball'].includes(p.sport))
        && typeof p.status === 'string' && p.status.length <= 120 ? p : null
      case 'action': case 'motion': if (!validAction(p.action)) return null
        return Number.isSafeInteger(p.seq) && p.seq >= 0 ? p : null
      case 'ping': case 'pong': return Number.isSafeInteger(p.seq) && p.seq >= 0 ? p : null
      case 'bye': return p.reason === 'left' || p.reason === 'kicked' ? p : null
      default: return null
    }
  } catch { return null }
}
interface Hooks {
  open: () => void
  packet: (p: Packet) => void
  quality: (rtt: number | null, loss: number) => void
  stale: (disconnected: boolean) => void
  end: () => void
}
export class Wire {
  private channels = new Map<string, RTCDataChannel>()
  private ended = false
  private opened = false
  private interval?: ReturnType<typeof setInterval>
  private grace?: ReturnType<typeof setTimeout>
  private heartbeat = 0
  private samples: boolean[] = []
  private pending = new Map<number, number>()
  private rtt: number | null = null
  private tokens = 120
  private checked = performance.now()
  private violations = 0
  private lastMotion = -1
  constructor(readonly peer: RTCPeerConnection, private hooks: Hooks, hosting: boolean) {
    peer.onconnectionstatechange = peer.oniceconnectionstatechange = () => {
      if (this.ended) return
      const states: string[] = [peer.connectionState, peer.iceConnectionState]
      if (states.includes('failed') || states.includes('closed')) { this.end(); return }
      const stale = states.includes('disconnected')
      this.hooks.stale(stale)
      if (stale && !this.grace) this.grace = setTimeout(() => this.end(), 15_000)
      if (!stale && this.grace) { clearTimeout(this.grace); this.grace = undefined }
    }
    if (hosting) {
      this.bind(peer.createDataChannel('events', { ordered: true }))
      this.bind(peer.createDataChannel('motion', { ordered: false, maxRetransmits: 0 }))
    } else {
      peer.ondatachannel = event => this.bind(event.channel)
    }
  }
  private bind(c: RTCDataChannel) {
    if (this.ended || !['events','motion'].includes(c.label) || this.channels.has(c.label)) { c.close(); return }
    this.channels.set(c.label, c)
    c.onclose = c.onerror = () => this.end()
    c.onmessage = ({ data }: MessageEvent<unknown>) => {
      const now = performance.now()
      this.tokens = Math.min(120, this.tokens + (now - this.checked) * 0.075)
      this.checked = now
      if (this.tokens < 1) { this.violate(); return }
      this.tokens--
      const p = readPacket(data)
      if (!p || (['ping','pong','motion'].includes(p.t) !== (c.label === 'motion'))) { this.violate(); return }
      if (p.t === 'ping') { this.send({ t: 'pong', seq: p.seq }); return }
      if (p.t === 'pong') {
        const sent = this.pending.get(p.seq)
        if (sent !== undefined) {
          this.pending.delete(p.seq)
          const value = now - sent
          this.rtt = Math.round(this.rtt === null ? value : this.rtt * 0.7 + value * 0.3)
          this.sample(true)
        }
        return
      }
      if (p.t === 'motion') {
        if (p.seq <= this.lastMotion) return
        this.lastMotion = p.seq
      }
      this.hooks.packet(p)
    }
    const ready = () => {
      if (this.ended || this.opened || this.channels.size !== 2 || [...this.channels.values()].some(channel => channel.readyState !== 'open')) return
      this.opened = true
      this.hooks.open()
      this.interval = setInterval(() => this.probe(), 1000)
      this.probe()
    }
    c.onopen = ready
    ready()
  }
  private violate() { if (++this.violations >= 20) this.end() }
  private sample(ok: boolean) {
    this.samples.push(ok)
    if (this.samples.length > 20) this.samples.shift()
    this.hooks.quality(this.rtt, Math.round(100 * this.samples.filter(v => !v).length / this.samples.length))
  }
  private probe() {
    const now = performance.now()
    for (const [seq, when] of this.pending) {
      if (now - when >= 2800) { this.pending.delete(seq); this.sample(false) }
    }
    const seq = ++this.heartbeat
    if (this.send({ t: 'ping', seq })) this.pending.set(seq, now)
  }
  send(packet: Packet) {
    const quick = ['motion','ping','pong'].includes(packet.t)
    const channel = this.channels.get(quick ? 'motion' : 'events')
    if (this.ended || channel?.readyState !== 'open' || channel.bufferedAmount > (quick ? 4096 : 32_768)) return false
    try { channel.send(JSON.stringify(packet)); return true } catch { return false }
  }
  end(notify = true) {
    if (this.ended) return
    this.ended = true
    clearTimeout(this.grace)
    clearInterval(this.interval)
    this.peer.onconnectionstatechange = this.peer.oniceconnectionstatechange = this.peer.ondatachannel = null
    for (const c of this.channels.values()) { c.onclose = c.onopen = c.onerror = c.onmessage = null; c.close() }
    this.peer.close()
    if (notify) this.hooks.end()
  }
}
