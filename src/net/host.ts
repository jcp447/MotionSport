import { supportsMotionTracking } from '../motion/sportTracking'
import type { MotionPose } from '../motion/types'
import type { Action } from '../core/types'
import { applyRemote, connectionMs, decodeSignal, encodeSignal, gather, candidateSummary, invitationMs, linkError, LinkError,
  localPeer, randomId, type NetError } from './signal'
import { PairingTrace } from './diagnostics'
import { baseballRoleAllowsAction, Wire, PoseInbox, type Packet, type Profile } from './wire'

export interface PeerInfo extends Profile { id: string; connected: boolean; recovering?: boolean; rtt: number | null; loss: number }
type Seat = {
  info: PeerInfo
  wire: Wire | null
  supportsPose: boolean
  supportsVolleyFeedback: boolean
  pairingKey: string
  tracking?: { run: number; inbox: PoseInbox }
}
type Acceptance = { sdp: string; result: Promise<string>; resolve: (id: string) => void; reject: (error: LinkError) => void }
type Ticket = { id: string; key: string; wire: Wire; acceptance?: Acceptance; timer: ReturnType<typeof setTimeout> }
export class HostRoom {
  readonly id = randomId()
  readonly diagnostics = new PairingTrace()
  private seats = new Map<string, Seat>()
  private ticket?: Ticket
  private listeners = new Set<() => void>()
  private actions = new Set<(id: string, a: Action) => void>()
  private motions = new Set<(id: string, a: Action) => void>()
  private poses = new Set<(id: string, pose: MotionPose | null) => void>()
  private participants = new Set<string>()
  private nextRun = 0
  private contactSequence = 0
  private snapshot: PeerInfo[] = []
  private bowlingPlayer?: string
  private baseballRoles = new Map<string, 'batter' | 'pitcher'>()
  private game: Extract<Packet, { t: 'game' }> = { t: 'game', sport: null, status: '' }
  subscribe = (fn: () => void) => { this.listeners.add(fn); return () => { this.listeners.delete(fn) } }
  getSnapshot = () => this.snapshot
  onAction = (fn: (id: string, action: Action) => void) => { this.actions.add(fn); return () => { this.actions.delete(fn) } }
  onMotion = (fn: (id: string, action: Action) => void) => { this.motions.add(fn); return () => { this.motions.delete(fn) } }
  onPose = (fn: (id: string, pose: MotionPose | null) => void) => { this.poses.add(fn); return () => { this.poses.delete(fn) } }

  sendVolleyballContact(id: string, pulse: number) {
    const seat=this.seats.get(id)
    if (this.game.sport==='volleyball' && this.game.status==='playing' && this.participants.has(id) &&
      seat?.info.connected && seat.supportsVolleyFeedback)
      seat.wire?.send({t:'volley-contact',seq:++this.contactSequence,pulse})
  }

  sendSportContact(id:string,pulse:number){
    const seat=this.seats.get(id)
    if(this.game.status==='playing'&&this.participants.has(id)&&seat?.info.connected&&seat.supportsVolleyFeedback)
      seat.wire?.send({t:'volley-contact',seq:++this.contactSequence,pulse})
  }

  sendDanceBonus(id:string){
    const seat=this.seats.get(id)
    if(this.game.sport==='dance'&&this.game.status==='playing'&&this.participants.has(id)&&seat?.info.connected&&seat.supportsVolleyFeedback)
      seat.wire?.send({t:'volley-contact',seq:++this.contactSequence,pulse:19})
  }

  sendBaseballContact(id: string, pulse: number) {
    const seat=this.seats.get(id)
    if (this.game.sport==='baseball' && this.game.status==='playing' && this.participants.has(id) &&
      seat?.info.connected && seat.supportsVolleyFeedback)
      seat.wire?.send({t:'volley-contact',seq:++this.contactSequence,pulse})
  }

  private clearTracking(seat: Seat) {
    if (seat.tracking?.inbox.active) this.poses.forEach(fn => fn(seat.info.id, null))
    seat.tracking = undefined
  }

  private syncGame(seat: Seat) {
    const canTrack = seat.supportsPose && seat.info.calibrated && seat.info.connected
      && (supportsMotionTracking(this.game.sport) || this.game.sport==='bowling') && this.game.status === 'playing' && this.participants.has(seat.info.id)
      && (this.game.sport !== 'baseball' || this.baseballRoles.has(seat.info.id))
    if (canTrack) seat.tracking ??= { run: ++this.nextRun, inbox: new PoseInbox() }
    else this.clearTracking(seat)
    seat.wire?.send({ ...this.game, bowlingReady: this.game.sport==='bowling' ? this.bowlingPlayer===seat.info.id : undefined,
      baseballRole: this.baseballRoles.get(seat.info.id), poseVersion: seat.supportsPose ? 1 : undefined, poseRun: seat.tracking?.run })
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
    this.diagnostics.reset()
    const trace = this.diagnostics.scope()
    trace.mark('offer')
    const id = reconnectId || randomId(), key = randomId()
    let peer: RTCPeerConnection
    try { peer = localPeer() }
    catch (e) { trace.mark('error', linkError(e).code); throw e }
    let authorized = false
    let wire: Wire
    try { wire = new Wire(peer, {
      open: () => {},
      packet: packet => {
        const active = this.ticket
        if (packet.t === 'hello' && !authorized && active?.key === key && active.acceptance && packet.key === key) {
          const previous = this.seats.get(id)
          if (previous) { this.clearTracking(previous); previous.wire?.end(false) }
          clearTimeout(active.timer)
          this.ticket = undefined
          authorized = true
          wire.authorize()
          const seat = { wire, pairingKey: key, supportsPose: packet.poseVersion === 1, supportsVolleyFeedback: packet.volleyFeedback === 1,
            info: { ...packet.profile, id, connected: true, loss: 0, rtt: null } }
          this.seats.set(id, seat)
          this.syncGame(seat)
          this.publish()
          trace.mark('connected')
          active.acceptance.resolve(id)
          return
        }
        const seat = this.seats.get(id)
        if (!authorized || seat?.wire !== wire) {
          wire.send({ t: 'bye', reason: 'rejected' })
          wire.end(true, 'rejected')
          return
        }
        if (packet.t === 'hello' && packet.key === key) { this.syncGame(seat); return }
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
          Object.assign(seat.info, packet.profile, { character: packet.profile.character })
          if (calibrationChanged) this.syncGame(seat)
          this.publish()
        }
        else if (packet.t === 'action' && seat.info.connected) {
          if (this.game.sport === 'baseball' && this.game.status === 'playing') {
            const role = this.baseballRoles.get(id)
            if (!baseballRoleAllowsAction(role, packet.action.kind)) return
          }
          this.actions.forEach(fn => fn(id, packet.action))
        }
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
          seat.info.recovering = stale
          if (stale) this.clearTracking(seat)
          else this.syncGame(seat)
          this.publish()
        }
      },
      end: reason => {
        if (this.ticket?.key === key) this.cancelInvite(reason)
        else if (authorized) trace.mark('closed', reason)
        const seat = this.seats.get(id)
        if (seat?.wire === wire) {
          this.clearTracking(seat)
          seat.wire = null
          Object.assign(seat.info, { connected: false, recovering: false, rtt: null }); this.publish()
        }
      },
    }, true, trace) } catch (e) {
      peer.close()
      trace.mark('error', linkError(e).code)
      throw linkError(e)
    }
    this.ticket = { id, key, wire, timer: setTimeout(() => this.cancelInvite('expired'), invitationMs) }
    try {
      const sdp = await gather(peer, await peer.createOffer(), trace)
      if (this.ticket?.key !== key) throw new LinkError('expired')
      return encodeSignal({ v: 1, kind: 'offer', room: this.id, key, sdp })
    } catch (e) {
      const error = linkError(e)
      if (this.ticket?.key === key) this.cancelInvite(error.code)
      throw error
    }
  }
  accept(code: string): Promise<string> {
    const signal = decodeSignal(code, 'answer')
    const ticket = this.ticket
    if (signal.room !== this.id) throw new LinkError('expired')
    if (!ticket || signal.key !== ticket.key) {
      const seat = [...this.seats.values()].find(seat => seat.info.connected && seat.pairingKey === signal.key)
      if (seat) return Promise.resolve(seat.info.id)
      throw new LinkError('expired')
    }
    if (ticket.acceptance) {
      if (ticket.acceptance.sdp === signal.sdp) return ticket.acceptance.result
      throw new LinkError('rejected')
    }
    let resolve!: Acceptance['resolve'], reject!: Acceptance['reject']
    const result = new Promise<string>((ok, fail) => { resolve = ok; reject = fail })
    ticket.acceptance = { sdp: signal.sdp, result, resolve, reject }
    this.diagnostics.mark('checking', candidateSummary(signal.sdp))
    clearTimeout(ticket.timer)
    ticket.timer = setTimeout(() => this.cancelInvite(ticket.wire.pairingTimeout()), connectionMs)
    void applyRemote(ticket.wire.peer, signal).catch(() => {
      if (this.ticket === ticket) this.cancelInvite('negotiation')
    })
    return result
  }
  cancelInvite(reason: NetError = 'cancelled') {
    const ticket = this.ticket
    if (!ticket) return
    this.ticket = undefined
    clearTimeout(ticket.timer)
    this.diagnostics.mark(reason === 'cancelled' ? 'closed' : 'error', reason)
    if (ticket.acceptance && reason !== 'cancelled') void this.diagnostics.inspect(ticket.wire.peer)
    ticket.wire.end(false)
    ticket.acceptance?.reject(new LinkError(reason))
  }
  setBowlingTurn(id?:string) {
    if (this.bowlingPlayer===id) return
    this.bowlingPlayer=id
    if (this.game.sport==='bowling') this.seats.forEach(seat=>this.syncGame(seat))
  }
  setBaseballRoles(batterId?: string, pitcherId?: string) {
    const roles = new Map<string, 'batter' | 'pitcher'>()
    if (batterId && this.participants.has(batterId)) roles.set(batterId, 'batter')
    if (pitcherId && this.participants.has(pitcherId) && pitcherId !== batterId) roles.set(pitcherId, 'pitcher')
    if (roles.size === this.baseballRoles.size && [...roles].every(([id, role]) => this.baseballRoles.get(id) === role)) return
    const previous = this.baseballRoles
    this.baseballRoles = roles
    if (this.game.sport === 'baseball') this.seats.forEach(seat => {
      if (previous.get(seat.info.id) === roles.get(seat.info.id)) return
      this.clearTracking(seat)
      this.syncGame(seat)
    })
  }
  setGame(sport: string | null, status = '', playerIds?: readonly string[]) {
    if (sport !== 'baseball' || status !== 'playing') this.baseballRoles.clear()
    if (sport!=='bowling' || this.game.sport!==sport) this.bowlingPlayer=undefined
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
