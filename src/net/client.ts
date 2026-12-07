import type { MotionPose } from '../motion/types'
import type { Action, AvatarStyle } from '../core/types'
import { decodeSignal, encodeSignal, gather, LinkError, localPeer } from './signal'
import { normalizeProfile, validAction, validPose, Wire } from './wire'

type State = 'idle' | 'negotiating' | 'connecting' | 'connected' | 'disconnected' | 'closed'
interface ClientInfo { state: State; poseTracking: boolean; sport: string | null; status: string; rtt: number | null; loss: number; reason: string }
const initial: ClientInfo = { state: 'idle', poseTracking: false, sport: null, status: '', rtt: null, loss: 0, reason: '' }
export class ControllerLink {
  private snapshot: ClientInfo = initial
  private profile = normalizeProfile('Player', '#a6d559', false)
  private wire?: Wire
  private listeners = new Set<() => void>()
  private sequence = 0
  private deadline?: ReturnType<typeof setTimeout>
  private authorized = false
  private poseRun?: number
  private sentPose = false
  private nextPoseAt = -Infinity
  subscribe = (fn: () => void) => { this.listeners.add(fn); return () => { this.listeners.delete(fn) } }
  getSnapshot = () => this.snapshot
  private patch(data: Partial<ClientInfo>) {
    this.snapshot = { ...this.snapshot, ...data }
    this.listeners.forEach(fn => fn())
  }
  setProfile(name: string, color: string, avatar?: AvatarStyle) {
    this.profile = normalizeProfile(name, color, this.profile.calibrated, avatar)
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
  async answer(code: string): Promise<string> {
    const offer = decodeSignal(code, 'offer')
    this.dispose()
    this.patch({ ...initial, state: 'negotiating' })
    const peer = localPeer()
    const wire = new Wire(peer, {
      open: () => { wire.send({ t: 'hello', key: offer.key, profile: this.profile, poseVersion: 1 }) },
      packet: packet => {
        if (packet.t === 'game') {
          clearTimeout(this.deadline)
          this.authorized = true
          if (this.poseRun !== packet.poseRun) {
            this.sentPose = false
            this.nextPoseAt = -Infinity
          }
          this.poseRun = packet.poseVersion === 1 ? packet.poseRun : undefined
          this.patch({ state: 'connected', sport: packet.sport, status: packet.status, reason: '', poseTracking: packet.poseVersion === 1 })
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
  sendPose(pose: MotionPose): boolean {
    const { state, sport, status } = this.snapshot
    if (state !== 'connected' || sport !== 'tennis' || status !== 'playing' || this.poseRun === undefined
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
    this.poseRun = undefined
    this.sentPose = false
    this.nextPoseAt = -Infinity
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
