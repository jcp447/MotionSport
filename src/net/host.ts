import type { MotionPose } from '../motion/types'
import type { Action } from '../core/types'
import { decodeSignal, encodeSignal, gather, LinkError, localPeer, randomId } from './signal'
import { Wire, PoseInbox, type Packet, type Profile } from './wire'

export interface PeerInfo extends Profile { id: string; connected: boolean; rtt: number | null; loss: number }
type Seat = {
  info: PeerInfo
  wire: Wire | null
  supportsPose: boolean
  tracking?: { run: number; inbox: PoseInbox }
}
type Ticket = { id: string; key: string; wire: Wire; answered: boolean; timer: ReturnType<typeof setTimeout> }
export class HostRoom {
  readonly id = randomId()
  private seats = new Map<string, Seat>()
  private ticket?: Ticket
  private listeners = new Set<() => void>()
  private actions = new Set<(id: string, a: Action) => void>()
  private motions = new Set<(id: string, a: Action) => void>()
  private poses = new Set<(id: string, pose: MotionPose | null) => void>()
  private participants = new Set<string>()
  private nextRun = 0
  private snapshot: PeerInfo[] = []
  private game: Extract<Packet, { t: 'game' }> = { t: 'game', sport: null, status: '' }
  subscribe = (fn: () => void) => { this.listeners.add(fn); return () => { this.listeners.delete(fn) } }
  getSnapshot = () => this.snapshot
  onAction = (fn: (id: string, action: Action) => void) => { this.actions.add(fn); return () => { this.actions.delete(fn) } }
  onMotion = (fn: (id: string, action: Action) => void) => { this.motions.add(fn); return () => { this.motions.delete(fn) } }
  onPose = (fn: (id: string, pose: MotionPose | null) => void) => { this.poses.add(fn); return () => { this.poses.delete(fn) } }

  private clearTracking(seat: Seat) {
    if (seat.tracking?.inbox.active) this.poses.forEach(fn => fn(seat.info.id, null))
    seat.tracking = undefined
  }

  private syncGame(seat: Seat) {
    const canTrack = seat.supportsPose && seat.info.calibrated && seat.info.connected
      && this.game.sport === 'tennis' && this.game.status === 'playing' && this.participants.has(seat.info.id)
    if (canTrack) seat.tracking ??= { run: ++this.nextRun, inbox: new PoseInbox() }
    else this.clearTracking(seat)
    seat.wire?.send({ ...this.game, poseVersion: seat.supportsPose ? 1 : undefined, poseRun: seat.tracking?.run })
  }

  private publish() {
    this.snapshot = [...this.seats.values()].map(s => ({ ...s.info }))
    this.listeners.forEach(fn => fn())
  }
  async invite(reconnectId?: string): Promise<string> {
    if (reconnectId) {
      const previous = this.seats.get(reconnectId)
      if (!previous || previous.info.connected) throw new LinkError('denied')
    } else if (this.seats.size >= 4) throw new LinkError('full')
    this.cancelInvite()
    const id = reconnectId || randomId(), key = randomId()
    const peer = localPeer()
    let authorized = false
    const wire: Wire = new Wire(peer, {
      open: () => {},
      packet: packet => {
        if (packet.t === 'hello' && !authorized && this.ticket?.key === key && this.ticket.answered && packet.key === key) {
          const previous = this.seats.get(id)
          if (previous) { this.clearTracking(previous); previous.wire?.end(false) }
          clearTimeout(this.ticket.timer)
          this.ticket = undefined
          authorized = true
          const seat = { wire, supportsPose: packet.poseVersion === 1,
            info: { ...packet.profile, id, connected: true, loss: 0, rtt: null } }
          this.seats.set(id, seat)
          this.syncGame(seat)
          this.publish()
          return
        }
        const seat = this.seats.get(id)
        if (!authorized || seat?.wire !== wire) { wire.end(); return }
        if (packet.t === 'pose' || packet.t === 'pose-end') {
          const tracking = seat.tracking
          if (!tracking || tracking.run !== packet.run) return
          if (packet.t === 'pose-end') {
            if (tracking.inbox.stop(packet.seq)) this.poses.forEach(fn => fn(id, null))
          } else if (tracking.inbox.accept(packet.seq, packet.pose, performance.now())) {
            this.poses.forEach(fn => fn(id, packet.pose))
          }
          return
        }
        if (packet.t === 'profile') {
          const calibrationChanged = seat.info.calibrated !== packet.profile.calibrated
          Object.assign(seat.info, packet.profile)
          if (calibrationChanged) this.syncGame(seat)
          this.publish()
        }
        else if (packet.t === 'action' && seat.info.connected) this.actions.forEach(fn => fn(id, packet.action))
        else if (packet.t === 'motion' && seat.info.connected) this.motions.forEach(fn => fn(id, packet.action))
        else if (packet.t === 'bye') wire.end()
        else if (packet.t !== 'action' && packet.t !== 'motion') wire.end()
      },
      quality: (rtt, loss) => {
        const seat = this.seats.get(id)
        if (seat?.wire === wire && (seat.info.rtt !== rtt || seat.info.loss !== loss)) {
          Object.assign(seat.info, { rtt, loss }); this.publish()
        }
      },
      stale: stale => {
        const seat = this.seats.get(id)
        if (seat?.wire === wire && seat.info.connected === stale) {
          seat.info.connected = !stale
          if (stale) this.clearTracking(seat)
          else this.syncGame(seat)
          this.publish()
        }
      },
      end: () => {
        if (this.ticket?.key === key) this.cancelInvite()
        const seat = this.seats.get(id)
        if (seat?.wire === wire) {
          this.clearTracking(seat)
          seat.wire = null
          Object.assign(seat.info, { connected: false, rtt: null }); this.publish()
        }
      },
    }, true)
    this.ticket = { id, key, wire, answered: false, timer: setTimeout(() => this.cancelInvite(), 300_000) }
    try {
      const sdp = await gather(peer, await peer.createOffer())
      if (this.ticket?.key !== key) throw new LinkError('expired')
      return encodeSignal({ v: 1, kind: 'offer', room: this.id, key, sdp })
    } catch (e) { if (this.ticket?.key === key) this.cancelInvite(); throw e }
  }
  async accept(code: string) {
    const signal = decodeSignal(code, 'answer')
    const ticket = this.ticket
    if (!ticket || ticket.answered || signal.room !== this.id || signal.key !== ticket.key) throw new LinkError('expired')
    ticket.answered = true
    try {
      await ticket.wire.peer.setRemoteDescription({ type: 'answer', sdp: signal.sdp })
      if (this.ticket !== ticket) return
      clearTimeout(ticket.timer)
      ticket.timer = setTimeout(() => this.cancelInvite(), 35_000)
    } catch { if (this.ticket === ticket) ticket.answered = false; throw new LinkError('invalid') }
  }
  cancelInvite() {
    if (this.ticket) {
      clearTimeout(this.ticket.timer)
      this.ticket.wire.end(false)
      this.ticket = undefined
    }
  }
  setGame(sport: string | null, status = '', playerIds?: readonly string[]) {
    if (playerIds) this.participants = new Set(playerIds)
    else if (sport !== this.game.sport) this.participants = new Set(this.seats.keys())
    this.game = { t: 'game', sport, status: status.slice(0, 120) }
    this.seats.forEach(seat => this.syncGame(seat))
  }
  kick(id: string) {
    const seat = this.seats.get(id)
    if (!seat) return
    if (this.ticket?.id === id) this.cancelInvite()
    this.clearTracking(seat)
    seat.wire?.send({ t: 'bye', reason: 'kicked' })
    seat.wire?.end(false)
    this.seats.delete(id)
    this.publish()
  }
  close() {
    this.cancelInvite()
    this.seats.forEach(seat => { this.clearTracking(seat); seat.wire?.end(false) })
    this.seats.clear(); this.publish()
  }
}
