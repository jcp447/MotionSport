import { deflateSync, inflateSync } from 'fflate'

export type SignalKind = 'offer' | 'answer'
export type Signal = { v: 1; kind: SignalKind; room: string; key: string; sdp: string }
export type NetError = 'invalid' | 'expired' | 'full' | 'ice' | 'unsupported' | 'connection' | 'denied' | 'camera' | 'clipboard'
export class LinkError extends Error {
  constructor(public readonly code: NetError) { super(code) }
}
const MAX_SIGNAL = 48_000
const CHUNK = 580
const MAX_CHUNKS = 96
export function randomId() {
  const bytes = crypto.getRandomValues(new Uint8Array(16))
  return Array.from(bytes, n => n.toString(16).padStart(2, '0')).join('')
}
function b64(bytes: Uint8Array) {
  return btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=/g, '')
}
export function encodeSignal(signal: Signal) {
  const bytes = new TextEncoder().encode(JSON.stringify(signal))
  if (bytes.length > MAX_SIGNAL) throw new LinkError('invalid')
  return 'MS1.' + b64(deflateSync(bytes, { level: 8 }))
}
export function decodeSignal(code: string, kind: SignalKind): Signal {
  if (code.length > 65_000 || !/^MS1\.[A-Za-z0-9_-]+$/.test(code)) throw new LinkError('invalid')
  try {
    const bytes = Uint8Array.from(atob(code.slice(4).replace(/-/g, '+').replace(/_/g, '/')), s => s.charCodeAt(0))
    const decoded = inflateSync(bytes, { out: new Uint8Array(MAX_SIGNAL + 1) })
    if (decoded.length > MAX_SIGNAL) throw new Error()
    const value = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(decoded)) as Signal
    if (value?.v !== 1 || value.kind !== kind || ![value.room, value.key].every(v => typeof v === 'string' && /^[a-f0-9]{32}$/.test(v))
      || typeof value.sdp !== 'string' || value.sdp.includes('\0') || !/^v=0\r?\n/.test(value.sdp)
      || (value.sdp.match(/^m=/gm) || []).length !== 1 || !/^m=application \d+ UDP\/DTLS\/SCTP webrtc-datachannel\r?$/m.test(value.sdp)
      || !/^a=fingerprint:sha-256 [\dA-F:]+\r?$/im.test(value.sdp) || !/^a=ice-ufrag:/m.test(value.sdp)
      || !/^a=candidate:.* typ host(?: |\r?$)/m.test(value.sdp)) throw new Error()
    return value
  } catch { throw new LinkError('invalid') }
}
function checksum(text: string) {
  let hash = 2166136261
  for (let i = 0; i < text.length; i++) hash = Math.imul(hash ^ text.charCodeAt(i), 16777619)
  return (hash >>> 0).toString(36)
}
export function frames(code: string, kind: SignalKind, baseUrl: string) {
  const parts = Math.ceil(code.length / CHUNK)
  if (parts > MAX_CHUNKS) throw new LinkError('invalid')
  const prefix = kind === 'offer' ? baseUrl.split('#')[0] + '#join=' : ''
  if (parts === 1) return [prefix + code]
  const id = checksum(code)
  return Array.from({ length: parts }, (_, index) =>
    prefix + ['MSF1', id, index + 1, parts, code.slice(index * CHUNK, (index + 1) * CHUNK)].join(':'))
}
// These characters use QR alphanumeric mode and are preserved in URL fragments.
const qrAlphabet = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ*+-./:'
const qrRadix = qrAlphabet.length
function compactQr(code: string) {
  const bytes = atob(code.slice(4).replace(/-/g,'+').replace(/_/g,'/'))
  let payload = ''
  for (let i=0;i<bytes.length;i+=2) {
    const pair = i+1<bytes.length
    const n = bytes.charCodeAt(i)*(pair ? 256 : 1)+(pair ? bytes.charCodeAt(i+1) : 0)
    payload += qrAlphabet[n%qrRadix] + qrAlphabet[Math.floor(n/qrRadix)%qrRadix]
    if (pair) payload += qrAlphabet[Math.floor(n/qrRadix**2)]
  }
  return 'MSQ1:'+payload
}

function expandQr(compact: string) {
  const payload = compact.slice(5)
  if (payload.length < 2 || payload.length%3===1) throw new LinkError('invalid')
  const bytes: number[] = []
  for (let i=0;i<payload.length;i+=3) {
    const pair = i+2<payload.length
    const a=qrAlphabet.indexOf(payload[i]), b=qrAlphabet.indexOf(payload[i+1]), c=pair ? qrAlphabet.indexOf(payload[i+2]) : 0
    const n = a+qrRadix*b+qrRadix**2*c
    if (Math.min(a,b,c)<0 || n >= (pair ? 65536 : 256)) throw new LinkError('invalid')
    if (pair) bytes.push(n >> 8)
    bytes.push(n & 255)
  }
  return 'MS1.'+b64(Uint8Array.from(bytes))
}

export function qrFrames(code: string, kind: SignalKind, baseUrl: string) {
  const compact = compactQr(code)
  const prefix = kind==='offer' ? baseUrl.split('#')[0]+'#join=' : ''
  if (compact.length <= 760) return [prefix+compact]
  // Keep the type/sequence/checksum separate so fragmented codes remain
  // recoverable in the in-app reader without concatenating URLs.
  const length = 400, total = Math.ceil(compact.length/length)
  if (total > MAX_CHUNKS) return frames(code,kind,baseUrl)
  const id = checksum(compact)
  return Array.from({length:total},(_,i)=>
    prefix+['MSF2',id,i+1,total,compact.slice(i*length,(i+1)*length)].join(':'))
}

export class FrameReader {
  private parts = new Map<number, string>()
  private id = ''
  private total = 0
  get progress() { return [this.parts.size, this.total] as const }
  clear() { this.parts.clear(); this.id = ''; this.total = 0 }
  add(raw: string): string | null {
    if (typeof raw !== 'string' || raw.length > 68_000) throw new LinkError('invalid')
    const value = raw.trim().split('#join=').at(-1) || ''
    if (value.startsWith('MSQ1:')) return expandQr(value)
    if (/^MS1\.[A-Za-z0-9_-]+$/.test(value)) return value
    const match = /^MSF1:([a-z0-9]{1,8}):(\d{1,2}):(\d{1,2}):([A-Za-z0-9_.-]{1,580})$/.exec(value)
      ?? /^MSF2:([a-z0-9]{1,8}):(\d{1,2}):(\d{1,2}):([0-9A-Z*+.\/:-]{1,400})$/.exec(value)
    if (!match) throw new LinkError('invalid')
    const [, id, i, n, data] = match
    const index = Number(i), count = Number(n)
    if (count < 2 || count > MAX_CHUNKS || index < 1 || index > count) throw new LinkError('invalid')
    if (this.id && (id !== this.id || count !== this.total)) throw new LinkError('invalid')
    this.id = id
    this.total = count
    this.parts.set(index, data)
    if (this.parts.size !== count) return null
    const complete = Array.from({ length: count }, (_, k) => this.parts.get(k + 1)).join('')
    this.clear()
    if (checksum(complete) !== id) throw new LinkError('invalid')
    return complete.startsWith('MSQ1:') ? expandQr(complete) : complete
  }
}
export function localPeer() {
  if (!globalThis.RTCPeerConnection || !globalThis.isSecureContext) throw new LinkError('unsupported')
  return new RTCPeerConnection({ iceServers: [], bundlePolicy: 'max-bundle' })
}
// Non-trickle signaling: the text given to the other device includes gathered ICE candidates.
export async function gather(peer: RTCPeerConnection, description: RTCSessionDescriptionInit) {
  await peer.setLocalDescription(description)
  if (peer.iceGatheringState !== 'complete') {
    await new Promise<void>((resolve, reject) => {
      const finish = (closed = false) => {
        clearTimeout(timeout)
        peer.removeEventListener('icegatheringstatechange', change)
        peer.removeEventListener('signalingstatechange', change)
        closed ? reject(new LinkError('expired')) : resolve()
      }
      const change = () => {
        if (peer.signalingState === 'closed') finish(true)
        else if (peer.iceGatheringState === 'complete') finish()
      }
      const timeout = setTimeout(finish, 8000)
      peer.addEventListener('icegatheringstatechange', change)
      peer.addEventListener('signalingstatechange', change)
      change()
    })
  }
  const sdp = peer.localDescription?.sdp
  if (!sdp || !/^a=candidate:.* typ host(?: |\r?$)/m.test(sdp)) throw new LinkError('ice')
  return sdp
}
