import type { Appearance } from '../characters/profile'
import { supportsMotionTracking } from '../motion/sportTracking'
import type { MotionPose } from '../motion/types'
import type { Action, AvatarStyle } from '../core/types'
import { applyRemote, decodeSignal, encodeSignal, gather, candidateSummary, invitationMs, linkError, LinkError, localPeer,
  type NetError, type Signal } from './signal'
import { PairingTrace, type TraceSink } from './diagnostics'
import { baseballRoleAllowsAction, normalizeProfile, validAction, validPose, Wire } from './wire'

type State = 'idle' | 'negotiating' | 'connecting' | 'connected' | 'recovering' | 'disconnected' | 'closed'
interface ClientInfo { state: State; poseSupported: boolean; poseTracking: boolean; sport: string | null; status: string; bowlingReady?: boolean; baseballRole?: 'batter' | 'pitcher'; rtt: number | null; loss: number; reason: string; fault?: NetError; answer?: string }
const initial: ClientInfo = { state: 'idle', poseSupported: false, poseTracking: false, sport: null, status: '', rtt: null, loss: 0, reason: '' }
export class ControllerLink {
  readonly diagnostics = new PairingTrace()
  private snapshot: ClientInfo = initial
  private profile = normalizeProfile('Player', '#a6d559', false)
  private wire?: Wire
  private listeners = new Set<() => void>()
  private sequence = 0
  private deadline?: ReturnType<typeof setTimeout>
  private greeting?: ReturnType<typeof setInterval>
  private negotiation?: { code: string; result: Promise<string> }
  private authorized = false
  private poseRun?: number
  private sentPose = false
  private nextPoseAt = -Infinity
  private lastContact = -1
  private contacts = new Set<(pulse: number) => void>()
  subscribe = (fn: () => void) => { this.listeners.add(fn); return () => { this.listeners.delete(fn) } }
  getSnapshot = () => this.snapshot
  onContact = (fn: (pulse:number)=>void) => {
    this.contacts.add(fn)
    return () => { this.contacts.delete(fn) }
  }
  private patch(data: Partial<ClientInfo>) {
    this.snapshot = { ...this.snapshot, ...data }
    this.listeners.forEach(fn => fn())
  }
  setProfile(name: string, color: string, avatar?: AvatarStyle, character?: Appearance) {
    this.profile = normalizeProfile(name, color, this.profile.calibrated, avatar, character)
    if (this.authorized) this.wire?.send({ t: 'profile', profile: this.profile })
  }
  setCalibrated(value: boolean) {
    if (!value) {
      this.endPose()
      this.poseRun = undefined
    }
    this.profile = { ...this.profile, calibrated: value }
    if (this.authorized) this.wire?.send({ t: 'profile', profile: this.profile })
  }
  answer(code: string): Promise<string> {
    if (this.negotiation?.code === code) return this.negotiation.result
    const offer = decodeSignal(code, 'offer')
    if (this.authorized) throw new LinkError('denied')
    this.dispose()
    this.diagnostics.reset()
    const trace = this.diagnostics.scope()
    trace.mark('answer', candidateSummary(offer.sdp))
    this.patch({ ...initial, state: 'negotiating', answer: undefined, fault: undefined })
    const result = this.prepareAnswer(offer, trace)
    this.negotiation = { code, result }
    void result.catch(() => { if (this.negotiation?.result === result) this.negotiation = undefined })
    return result
  }

  private async prepareAnswer(offer: Signal, trace: TraceSink): Promise<string> {
    let peer: RTCPeerConnection | undefined
    let wire: Wire | undefined
    try {
      peer = localPeer()
      wire = new Wire(peer, {
        open: () => {
          trace.mark('hello')
          const greet = () => {
            if (!this.authorized && this.wire === wire) wire?.send({ t: 'hello', key: offer.key, profile: this.profile, poseVersion: 1, volleyFeedback: 1 })
          }
          this.greeting = setInterval(greet, 1000)
          greet()
        },
        packet: packet => {
          if (packet.t === 'game') {
            clearTimeout(this.deadline)
            clearInterval(this.greeting)
            if (!this.authorized) trace.mark('connected')
            this.authorized = true
            wire?.authorize()
            if (this.poseRun !== packet.poseRun) {
              this.sentPose = false
              this.nextPoseAt = -Infinity
            }
            this.poseRun = packet.poseVersion === 1 ? packet.poseRun : undefined
            this.patch({ state: 'connected', sport: packet.sport, status: packet.status, bowlingReady:packet.bowlingReady,
              baseballRole: packet.baseballRole, reason: '', fault: undefined,
              answer: undefined, poseSupported: packet.poseVersion === 1, poseTracking: this.poseRun !== undefined })
          } else if (packet.t === 'volley-contact') {
            const {state,sport,status}=this.snapshot
            // Both sports use the existing contact packet on the ordered control channel.
            if (!this.authorized || state!=='connected' || (sport!=='volleyball' && sport!=='baseball' && sport!=='sword' && sport!=='boxing' && sport!=='golf' && sport!=='pingpong' && sport!=='dance') ||
                status!=='playing' || packet.seq<=this.lastContact) return
            this.lastContact=packet.seq
            this.contacts.forEach(fn=>fn(packet.pulse))
          } else if (packet.t === 'bye') {
            const fault = packet.reason === 'rejected' || packet.reason === 'kicked' ? 'rejected' : 'interrupted'
            trace.mark('closed', fault)
            this.dispose()
            this.patch({ ...initial, state: 'disconnected', reason: packet.reason, fault, answer: undefined })
          } else wire?.end(true, 'rejected')
        },
        quality: (rtt, loss) => { if (this.authorized) this.patch({ rtt, loss }) },
        stale: stale => {
          if (this.authorized) this.patch({ state: stale ? 'recovering' : 'connected', reason: stale ? 'network' : '' })
        },
        end: fault => {
          if (this.wire !== wire) return
          trace.mark('error', fault)
          this.dispose()
          this.patch({ ...initial, state: 'disconnected', reason: 'network', fault, answer: undefined })
        },
      }, false, trace)
      this.wire = wire
      await applyRemote(peer, offer)
      const sdp = await gather(peer, await peer.createAnswer(), trace)
      if (this.wire !== wire) throw new LinkError('cancelled')
      const answer = encodeSignal({ ...offer, kind: 'answer', sdp })
      // Until the host reads the answer there is no remote application channel
      // to distinguish scanning time from the first ICE/DTLS attempt.
      this.deadline = setTimeout(() => {
        if (!wire) return
        const failure = wire.pairingTimeout()
        wire.end(true, failure === 'timeout' && peer?.iceConnectionState === 'new' ? 'expired' : failure)
      }, invitationMs)
      this.patch({ state: 'connecting', answer })
      return answer
    } catch (e) {
      const error = linkError(e)
      if (this.wire === wire) {
        if (!wire) peer?.close()
        trace.mark('error', error.code)
        this.dispose()
        this.patch({ ...initial, state: 'disconnected', reason: 'network', fault: error.code, answer: undefined })
      }
      throw error
    }
  }
  private send(kind: 'action' | 'motion', action: Action) {
    if (this.snapshot.status === 'paused') return false
    if (this.snapshot.sport === 'baseball' && this.snapshot.status === 'playing') {
      if (!baseballRoleAllowsAction(this.snapshot.baseballRole, action.kind)) return false
    }
    return this.snapshot.state === 'connected' && validAction(action)
      && !!this.wire?.send({ t: kind, action, seq: ++this.sequence })
  }
  sendAction(action: Action) { return this.send('action', action) }
  sendMotion(action: Action) { return this.send('motion', action) }
  sendPose(pose: MotionPose): boolean {
    const { state, sport, status } = this.snapshot
    if (state !== 'connected' || !(supportsMotionTracking(sport) || sport==='bowling') || status !== 'playing' || this.poseRun === undefined
      || !this.profile.calibrated || !validPose(pose)) return false
    const now = performance.now()
    // Keep phase across small timing jitter on approximately 60 Hz devices.
    if (now + 1 < this.nextPoseAt) return false
    this.nextPoseAt = Math.max(this.nextPoseAt, now - 2) + 1000 / 60
    if (!this.wire?.send({ t: 'pose', run: this.poseRun, seq: ++this.sequence, pose })) return false
    this.sentPose = true
    return true
  }
  endPose() {
    if (!this.sentPose || this.poseRun === undefined) return
    this.sentPose = false
    this.nextPoseAt = -Infinity
    if (!this.wire?.send({ t: 'pose-end', run: this.poseRun, seq: ++this.sequence })) this.wire?.end()
  }
  private dispose() {
    this.lastContact = -1
    this.poseRun = undefined
    this.sentPose = false
    this.nextPoseAt = -Infinity
    clearTimeout(this.deadline)
    clearInterval(this.greeting)
    this.negotiation = undefined
    this.authorized = false
    this.wire?.end(false)
    this.wire = undefined
  }
  close() {
    this.wire?.send({ t: 'bye', reason: 'left' })
    this.dispose()
    this.patch({ ...initial, state: 'closed', fault: undefined, answer: undefined })
  }
}
