export type PairingStep = 'scan' | 'code' | 'fragments' | 'offer' | 'answer' | 'checking'
  | 'transport' | 'channels' | 'hello' | 'connected' | 'recovering' | 'closed' | 'error'

type Entry = { step: PairingStep; elapsed: number; detail?: string }
export type TraceSink = Pick<PairingTrace, 'mark' | 'inspect'>

/** Local, bounded log. Callers record states and counts, never signaling, names or addresses. */
export class PairingTrace {
  private entries: readonly Entry[] = []
  private start = performance.now()
  private attempt = 0
  private listeners = new Set<() => void>()

  subscribe = (fn: () => void) => { this.listeners.add(fn); return () => { this.listeners.delete(fn) } }
  getSnapshot = () => this.entries

  private update(entries: readonly Entry[]) {
    this.entries = entries
    this.listeners.forEach(fn => fn())
  }

  reset() {
    this.attempt++
    this.start = performance.now()
    this.update([])
  }

  scope(): TraceSink {
    const attempt = this.attempt
    return {
      mark: (step,detail) => { if (attempt === this.attempt) this.mark(step,detail) },
      inspect: peer => attempt === this.attempt ? this.inspect(peer) : Promise.resolve(),
    }
  }

  mark(step: PairingStep, detail?: string) {
    const last = this.entries.at(-1)
    if (last?.step === step && last.detail === detail) return
    this.update([...this.entries.slice(-39), {step, elapsed: Math.round(performance.now()-this.start), detail}])
  }

  async inspect(peer: RTCPeerConnection) {
    if (!peer.getStats) return
    const attempt = this.attempt
    try {
      const stats = await peer.getStats()
      if (attempt !== this.attempt) return
      let pairs = 0, succeeded = 0
      let protocol: 'udp' | 'tcp' | undefined
      stats.forEach(report => {
        if (report.type !== 'candidate-pair') return
        pairs++
        if (report.state === 'succeeded') succeeded++
        if (report.nominated && report.state === 'succeeded') {
          const value = stats.get(report.localCandidateId)?.protocol
          if (value === 'udp' || value === 'tcp') protocol = value
        }
      })
      this.mark('transport', `ICE ${succeeded}/${pairs}${protocol ? ' · '+protocol.toUpperCase() : ''}`)
    } catch { /* Some engines stop supplying stats when the peer closes. */ }
  }
}
