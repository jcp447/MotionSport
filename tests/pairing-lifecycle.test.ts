import { afterEach, expect, it, vi } from 'vitest'
import { PairingTrace } from '../src/net/diagnostics'
import { applyRemote, candidateSummary, FrameReader, frames, recoveryMs, type Signal } from '../src/net/signal'
import { Wire } from '../src/net/wire'

function transport() {
  const phase = {
    connectionState: 'new', iceConnectionState: 'new',
    onconnectionstatechange: null as (() => void) | null,
    oniceconnectionstatechange: null,
    ondatachannel: null,
    close: vi.fn(),
    createDataChannel: (label: string) => ({
      label, readyState: 'connecting', close: vi.fn(),
    }),
  }
  const callbacks = { open: vi.fn(), packet: vi.fn(), quality: vi.fn(), stale: vi.fn(), end: vi.fn() }
  const trace = new PairingTrace()
  const wire = new Wire(phase as unknown as RTCPeerConnection, callbacks, true, trace)
  const change = (connection: RTCPeerConnectionState, ice: RTCIceConnectionState) => {
    phase.connectionState = connection
    phase.iceConnectionState = ice
    phase.onconnectionstatechange?.()
  }
  return {phase, callbacks, trace, wire, change}
}

afterEach(() => vi.useRealTimers())

it('keeps the original peer through premature ICE and aggregate failures during manual exchange', () => {
  vi.useFakeTimers()
  const {phase, callbacks, trace, wire, change} = transport()
  change('failed','disconnected')
  vi.advanceTimersByTime(recoveryMs+1000)
  expect(wire.pairingTimeout()).toBe('unreachable')
  change('connecting','checking')
  change('connected','connected')
  expect(phase.close).not.toHaveBeenCalled()
  expect(callbacks.end).not.toHaveBeenCalled()
  expect(callbacks.stale).not.toHaveBeenCalled()
  expect(trace.getSnapshot().map(entry => entry.detail)).toEqual([
    'ICE disconnected · RTC failed', 'ICE checking · RTC connecting', 'ICE connected · RTC connected',
  ])
  wire.end(false)
})

it('recovers the authorized peer before its grace period and closes persistent failures once', () => {
  vi.useFakeTimers()
  const {phase, callbacks, wire, change} = transport()
  wire.authorize()
  change('failed','disconnected')
  vi.advanceTimersByTime(recoveryMs-200)
  change('connecting','checking')
  expect(callbacks.stale.mock.calls).toEqual([[true]])
  change('connected','connected')
  vi.advanceTimersByTime(recoveryMs)
  expect(callbacks.stale.mock.calls).toEqual([[true],[false]])
  expect(phase.close).not.toHaveBeenCalled()
  change('disconnected','disconnected')
  vi.advanceTimersByTime(recoveryMs)
  expect(phase.close).toHaveBeenCalledTimes(1)
  expect(callbacks.end).toHaveBeenCalledExactlyOnceWith('interrupted')
})

it('distinguishes a timeout and an open ICE route with missing data channels', () => {
  const {wire, change} = transport()
  change('connecting','checking')
  expect(wire.pairingTimeout()).toBe('timeout')
  change('connecting','connected')
  expect(wire.pairingTimeout()).toBe('channels')
  wire.end(false)
})

it('never accepts a corrupted duplicate fragment into a partial code', () => {
  const code = 'MS1.' + 'a'.repeat(1000)
  const [a,b] = frames(code,'answer','')
  const reader = new FrameReader()
  expect(reader.add(a)).toBeNull()
  expect(() => reader.add(a.slice(0,-1)+'b')).toThrow('invalid')
  expect(reader.progress).toEqual([1,2])
  expect(reader.add(b)).toBe(code)
})

it('bounds the log and ignores late state updates from an older invitation', () => {
  const trace = new PairingTrace()
  const previous = trace.scope()
  trace.reset()
  previous.mark('closed','timeout')
  expect(trace.getSnapshot()).toEqual([])
  for (let i=0;i<60;i++) trace.mark('fragments', `${i}/60`)
  expect(trace.getSnapshot()).toHaveLength(40)
  expect(trace.getSnapshot().at(-1)?.detail).toEqual('59/60')
})

it('installs the SDP before queuing the valid local candidates and leaves ICE discovery open', async () => {
  const calls: string[] = []
  const setRemoteDescription = vi.fn(async () => { calls.push('description') })
  const addIceCandidate = vi.fn(async () => { calls.push('candidate') })
  const peer = {setRemoteDescription,addIceCandidate} as unknown as RTCPeerConnection
  const lines = [
    'v=0', 'a=ice-ufrag:abcd',
    'a=candidate:1 1 UDP 42 phone.local 42001 typ host',
    'a=candidate:2 1 TCP 43 console.local 9 typ host tcptype active',
    'a=candidate:3 1 udp 44 192.0.2.1 0 typ host',
    'a=end-of-candidates',
  ]
  const signal: Signal = {v:1,kind:'answer',room:'a'.repeat(32),key:'b'.repeat(32),sdp:lines.join('\r\n')+'\r\n'}
  await applyRemote(peer,signal)
  expect(calls).toEqual(['description','candidate','candidate'])
  expect(setRemoteDescription).toHaveBeenCalledWith({type:'answer',sdp:'v=0\r\na=ice-ufrag:abcd\r\n'})
  expect(addIceCandidate).toHaveBeenLastCalledWith({candidate:lines[3].slice(2),sdpMLineIndex:0})
  expect(candidateSummary(signal.sdp)).toBe('ICE · UDP 1 · TCP 1 · mDNS 2')
})
