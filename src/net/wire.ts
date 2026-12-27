import { normalizeAppearance, type Appearance } from '../characters/profile'
import type { Action, AvatarStyle } from '../core/types'
import type { MotionPose, Vec3 } from '../motion/types'
import type { TraceSink } from './diagnostics'
import { recoveryMs, type NetError } from './signal'
export type Profile = { name: string; color: string; calibrated: boolean; avatar?: AvatarStyle; character?: Appearance }
export type BaseballRole = 'batter' | 'pitcher'
export type Packet =
  | { t: 'hello'; key: string; profile: Profile; poseVersion?: 1; volleyFeedback?: 1 }
  | { t: 'profile'; profile: Profile }
  | { t: 'game'; sport: string | null; status: string; bowlingReady?: boolean; baseballRole?: BaseballRole; poseVersion?: 1; poseRun?: number }
  | { t: 'action' | 'motion'; action: Action; seq: number }
  | { t: 'pose'; run: number; seq: number; pose: MotionPose }
  | { t: 'pose-end'; run: number; seq: number }
  | { t: 'volley-contact'; seq: number; pulse: number }
  | { t: 'ping' | 'pong'; seq: number }
  | { t: 'bye'; reason: 'left' | 'kicked' | 'rejected' }
export function baseballRoleAllowsAction(role: BaseballRole | undefined, kind: string) {
  if (role === 'pitcher') return ['pitch', 'fastball', 'curve', 'screwball', 'splitter'].includes(kind)
  return role === 'batter' && ['swing', 'bunt', 'power'].includes(kind)
}
export function validAction(a: unknown): a is Action {
  if (!a || typeof a !== 'object') return false
  const { kind, power, aim, spin, loft } = a as Action
  const acceptsLoft = kind === 'roll' || baseballRoleAllowsAction('pitcher', kind)
  return typeof kind === 'string' && /^[a-z][a-z0-9_-]{0,31}$/i.test(kind)
    && [power, aim, spin].every(n => Number.isFinite(n) && Math.abs(n) <= 1) && power >= 0
    && (loft === undefined || acceptsLoft && Number.isFinite(loft) && Math.abs(loft) <= 1)
}
function validProfile(p: Profile) {
  return p && typeof p.name === 'string' && p.name.trim().length > 0 && p.name.length <= 24
    && !/[\u0000-\u001f\u007f\u202a-\u202e\u2066-\u2069]/u.test(p.name)
    && typeof p.color === 'string' && /^#[0-9a-f]{6}$/i.test(p.color) && typeof p.calibrated === 'boolean'
    && (p.avatar === undefined || p.avatar === 'man' || p.avatar === 'woman')
}
export function normalizeProfile(name: string, color: string, calibrated: boolean, avatar?: AvatarStyle, appearance?: Appearance): Profile {
  const character=normalizeAppearance(appearance)
  return { name: name.replace(/[\u0000-\u001f\u007f\u202a-\u202e\u2066-\u2069]/gu, '').trim().slice(0, 24) || 'Player',
    color: /^#[0-9a-f]{6}$/i.test(color) ? color : '#a6d559', calibrated, ...(avatar === 'man' || avatar === 'woman' ? { avatar } : {}), ...(character ? {character} : {}) }
}
function counter(n: unknown): n is number {
  return typeof n === 'number' && Number.isSafeInteger(n) && n >= 0
}

function vector(v: unknown, bound: number): v is Vec3 {
  if (!v || typeof v !== 'object') return false
  const { x, y, z } = v as Vec3
  return [x, y, z].every(n => Number.isFinite(n) && Math.abs(n) <= bound)
}

export function validPose(data: unknown): data is MotionPose {
  if (!data || typeof data !== 'object') return false
  const { hand, q, omega, acceleration, time, epoch } = data as MotionPose
  return (hand === 'left' || hand === 'right') && counter(epoch)
    && Number.isFinite(time) && time >= 0 && time <= Number.MAX_SAFE_INTEGER
    && vector(omega, 100) && vector(acceleration, 250)
    && vector(q, 1.001) && Number.isFinite(q.w) && Math.abs(Math.hypot(q.x, q.y, q.z, q.w) - 1) < .001
}

// A reliable stop and unordered samples share one sequence space within a run.
// Sender and host clocks have different origins. Excess delay is measured against
// the fastest delivery observed on this run, without assuming synchronised clocks.
export class PoseInbox {
  private sequence = -1
  private epoch = -1
  private time = -1
  private minimumOffset = Infinity
  active = false

  accept(seq: number, pose: MotionPose, arrived: number) {
    if (seq <= this.sequence || pose.epoch < this.epoch || pose.time <= this.time) return false
    const offset = arrived - pose.time
    if (offset > this.minimumOffset + 180) return false
    this.minimumOffset = Math.min(this.minimumOffset, offset)
    this.sequence = seq
    this.epoch = pose.epoch
    this.time = pose.time
    this.active = true
    return true
  }

  stop(seq: number) {
    if (seq <= this.sequence) return false
    this.sequence = seq
    const wasActive = this.active
    this.minimumOffset = Infinity
    this.active = false
    return wasActive
  }
}

export function readPacket(raw: unknown): Packet | null {
  if (typeof raw !== 'string' || raw.length > 1024) return null
  try {
    const p = JSON.parse(raw) as Packet
    switch (p?.t) {
      case 'hello': return validProfile(p.profile) && typeof p.key === 'string' && /^[a-f0-9]{32}$/.test(p.key)
        ? { t: 'hello', key: p.key, profile: normalizeProfile(p.profile.name, p.profile.color, p.profile.calibrated, p.profile.avatar, p.profile.character),
          poseVersion: p.poseVersion === 1 ? 1 : undefined, volleyFeedback: p.volleyFeedback === 1 ? 1 : undefined } : null
      case 'profile': return validProfile(p.profile)
        ? { t: 'profile', profile: normalizeProfile(p.profile.name, p.profile.color, p.profile.calibrated, p.profile.avatar, p.profile.character) } : null
      case 'game': return (p.bowlingReady===undefined || p.sport==='bowling' && typeof p.bowlingReady==='boolean')
        && (p.baseballRole===undefined || p.sport==='baseball' && ['batter','pitcher'].includes(p.baseballRole))
        && (p.sport === null || ['tennis','bowling','golf','sword','boxing','baseball','pingpong','badminton','volleyball','dance'].includes(p.sport))
        && typeof p.status === 'string' && p.status.length <= 120 && (p.poseRun === undefined || counter(p.poseRun)) ? p : null
      case 'pose': return counter(p.run) && counter(p.seq) && validPose(p.pose) ? p : null
      case 'pose-end': return counter(p.run) && counter(p.seq) ? p : null
      case 'volley-contact': return counter(p.seq) && [10,14,19,24,28].includes(p.pulse) ? p : null
      case 'action': case 'motion': if (!validAction(p.action)) return null
        return Number.isSafeInteger(p.seq) && p.seq >= 0 ? p : null
      case 'ping': case 'pong': return Number.isSafeInteger(p.seq) && p.seq >= 0 ? p : null
      case 'bye': return p.reason === 'left' || p.reason === 'kicked' || p.reason === 'rejected' ? p : null
      default: return null
    }
  } catch { return null }
}
interface Hooks {
  open: () => void
  packet: (p: Packet) => void
  quality: (rtt: number | null, loss: number) => void
  stale: (disconnected: boolean) => void
  end: (reason: NetError) => void
}
export class Wire {
  private channels = new Map<string, RTCDataChannel>()
  private ended = false
  private opened = false
  private authorized = false
  private degraded = false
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
  constructor(readonly peer: RTCPeerConnection, private hooks: Hooks, hosting: boolean, private trace?: TraceSink) {
    peer.onconnectionstatechange = peer.oniceconnectionstatechange = () => {
      if (this.ended) return
      const { connectionState, iceConnectionState } = peer
      this.trace?.mark('transport', `ICE ${iceConnectionState} · RTC ${connectionState}`)
      if (connectionState === 'closed' || iceConnectionState === 'closed') { this.end(true, 'interrupted'); return }
      // ICE can briefly report disconnected/failed while it resolves a remote
      // candidate, then select that route on the same connection. The pairing
      // ticket owns the deadline until both channels and the greeting are ready.
      if (!this.authorized) return
      const states: string[] = [connectionState, iceConnectionState]
      const lost = states.includes('disconnected') || states.includes('failed')
      if (lost && !this.degraded) {
        this.degraded = true
        this.trace?.mark('recovering')
        this.hooks.stale(true)
        this.grace = setTimeout(() => this.end(true, 'interrupted'), recoveryMs)
      } else if (this.degraded && connectionState === 'connected'
        && (iceConnectionState === 'connected' || iceConnectionState === 'completed')) {
        this.degraded = false
        clearTimeout(this.grace)
        this.hooks.stale(false)
        this.trace?.mark('connected', 'ICE')
      }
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
    const channelFailure = (event: 'closed' | 'error') => {
      this.trace?.mark('channels', `${c.label} ${event} · ICE ${this.peer.iceConnectionState} · SCTP ${this.peer.sctp?.state ?? '—'}`)
      if (event === 'error' && !this.opened && c.readyState !== 'closed' && this.peer.sctp?.state !== 'closed') return
      const noRoute = !this.opened && this.peer.iceConnectionState === 'failed'
      this.end(true, noRoute ? 'unreachable' : this.opened && event === 'closed' ? 'interrupted' : 'channels')
    }
    c.onclose = () => channelFailure('closed')
    c.onerror = () => channelFailure('error')
    c.onmessage = ({ data }: MessageEvent<unknown>) => {
      const now = performance.now()
      this.tokens = Math.min(120, this.tokens + (now - this.checked) * 0.075)
      this.checked = now
      if (this.tokens < 1) { this.violate(); return }
      this.tokens--
      const p = readPacket(data)
      if (!p || (['ping','pong','motion','pose'].includes(p.t) !== (c.label === 'motion'))) { this.violate(); return }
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
      this.trace?.mark('channels')
      void this.trace?.inspect(this.peer)
      this.hooks.open()
      if (this.ended) return
      this.interval = setInterval(() => this.probe(), 1000)
      this.probe()
    }
    c.onopen = ready
    ready()
  }
  authorize() { this.authorized = true }
  pairingTimeout(): NetError {
    if (this.opened) return 'timeout'
    if (this.peer.iceConnectionState === 'connected' || this.peer.iceConnectionState === 'completed') return 'channels'
    const lost = ['disconnected', 'failed']
    return lost.includes(this.peer.iceConnectionState) || lost.includes(this.peer.connectionState) ? 'unreachable' : 'timeout'
  }
  private violate() { if (++this.violations >= 20) this.end(true, 'rejected') }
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
    const quick = ['motion','pose','ping','pong'].includes(packet.t)
    const channel = this.channels.get(quick ? 'motion' : 'events')
    if (this.ended || channel?.readyState !== 'open') return false
    // Allow roughly one in-flight sample. WebKit can keep the last message's
    // byte count in bufferedAmount even after its peer has received it.
    if (channel.bufferedAmount > (packet.t === 'pose' ? 512 : quick ? 4096 : 32_768)) return false
    try { channel.send(JSON.stringify(packet)); return true } catch { return false }
  }
  end(notify = true, reason: NetError = 'interrupted') {
    if (this.ended) return
    this.ended = true
    clearTimeout(this.grace)
    clearInterval(this.interval)
    this.peer.onconnectionstatechange = this.peer.oniceconnectionstatechange = this.peer.ondatachannel = null
    for (const c of this.channels.values()) { c.onclose = c.onopen = c.onerror = c.onmessage = null; c.close() }
    this.peer.close()
    if (notify) this.hooks.end(reason)
  }
}
