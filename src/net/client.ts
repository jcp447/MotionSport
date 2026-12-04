import type { Action } from '../core/types'
import { decodeSignal, encodeSignal, gather, LinkError, localPeer } from './signal'
import { normalizeProfile, validAction, Wire } from './wire'

type State = 'idle' | 'negotiating' | 'connecting' | 'connected' | 'disconnected' | 'closed'
interface ClientInfo { state: State; sport: string | null; status: string; rtt: number | null; loss: number; reason: string }
const initial: ClientInfo = { state: 'idle', sport: null, status: '', rtt: null, loss: 0, reason: '' }
export class ControllerLink {
  private snapshot: ClientInfo = initial
  private profile = normalizeProfile('Player', '#a6d559', false)
  private wire?: Wire
  private listeners = new Set<() => void>()
  private sequence = 0
  private deadline?: ReturnType<typeof setTimeout>
  private authorized = false
  subscribe = (fn: () => void) => { this.listeners.add(fn); return () => { this.listeners.delete(fn) } }
  getSnapshot = () => this.snapshot
  private patch(data: Partial<ClientInfo>) {
    this.snapshot = { ...this.snapshot, ...data }
    this.listeners.forEach(fn => fn())
  }
  setProfile(name: string, color: string) {
    this.profile = normalizeProfile(name, color, this.profile.calibrated)
    if (this.authorized) this.wire?.send({ t: 'profile', profile: this.profile })
  }
  setCalibrated(value: boolean) {
    this.profile = { ...this.profile, calibrated: value }
    if (this.authorized) this.wire?.send({ t: 'profile', profile: this.profile })
  }
  async answer(code: string): Promise<string> {
    const offer = decodeSignal(code, 'offer')
    this.dispose()
    this.patch({ ...initial, state: 'negotiating' })
    const peer = localPeer()
    const wire = new Wire(peer, {
      open: () => { wire.send({ t: 'hello', key: offer.key, profile: this.profile }) },
      packet: packet => {
        if (packet.t === 'game') {
          clearTimeout(this.deadline)
          this.authorized = true
          this.patch({ state: 'connected', sport: packet.sport, status: packet.status, reason: '' })
        } else if (packet.t === 'bye') {
          this.dispose()
          this.patch({ ...initial, state: 'disconnected', reason: packet.reason })
        } else wire.end()
      },
      quality: (rtt, loss) => { if (this.authorized) this.patch({ rtt, loss }) },
      stale: stale => {
        if (this.authorized) this.patch({ state: stale ? 'disconnected' : 'connected', reason: stale ? 'network' : '' })
      },
      end: () => {
        this.dispose()
        this.patch({ ...initial, state: 'disconnected', reason: 'network' })
      },
    }, false)
    this.wire = wire
    try {
      await peer.setRemoteDescription({ type: 'offer', sdp: offer.sdp })
      const sdp = await gather(peer, await peer.createAnswer())
      if (this.wire !== wire) throw new LinkError('expired')
      this.patch({ state: 'connecting' })
      // Allow enough time to physically transfer all QR frames before ICE can start.
      this.deadline = setTimeout(() => wire.end(), 300_000)
      return encodeSignal({ ...offer, kind: 'answer', sdp })
    } catch (e) { if (this.wire === wire) wire.end(); throw e }
  }
  private send(kind: 'action' | 'motion', action: Action) {
    return this.snapshot.state === 'connected' && validAction(action)
      && !!this.wire?.send({ t: kind, action, seq: ++this.sequence })
  }
  sendAction(action: Action) { return this.send('action', action) }
  sendMotion(action: Action) { return this.send('motion', action) }
  private dispose() {
    clearTimeout(this.deadline)
    this.authorized = false
    this.wire?.end(false)
    this.wire = undefined
  }
  close() {
    this.wire?.send({ t: 'bye', reason: 'left' })
    this.dispose()
    this.patch({ ...initial, state: 'closed' })
  }
}
