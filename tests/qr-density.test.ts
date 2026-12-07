import { expect, it } from 'vitest'
import { create } from 'qrcode'
import jsQR from 'jsqr'
import { decodeSignal, encodeSignal, FrameReader, frames, qrFrames } from '../src/net/signal'
import { qrOptions, qrSegments } from '../src/net/qrSymbol'

const base = 'https://jcp447.github.io/MotionSport/'
const sdp = [
  'v=0','o=- 599124508842871156 2 IN IP4 127.0.0.1','s=-','t=0 0',
  'a=group:BUNDLE 0','m=application 9 UDP/DTLS/SCTP webrtc-datachannel','c=IN IP4 0.0.0.0',
  'a=mid:0','a=ice-ufrag:uzQ2','a=ice-pwd:RTZyuoFZnHHe55unTr64zNsK',
  'a=fingerprint:sha-256 12:A4:3B:4D:CA:CB:32:54:77:0F:77:AF:29:43:B7:E9:48:70:BF:7D:08:3A:B3:D4:39:42:66:79:92:93:45:56',
  'a=setup:actpass','a=sctp-port:5000','a=max-message-size:262144',
  'a=candidate:55988349 1 udp 2122260223 1c79f9d1-7b6f-4f3c-a395-92eab8232272.local 52734 typ host generation 0 network-cost 999',
]

function raster(data: string) {
  const matrix = create(qrSegments(data),qrOptions).modules
  const margin = 6, pitch = 4, side = (matrix.size+margin*2)*pitch
  const pixels = new Uint8ClampedArray(side*side*4).fill(255)
  for (let y=0;y<side;y++) for (let x=0;x<side;x++) {
    const row=(y/pitch|0)-margin,col=(x/pitch|0)-margin
    if (row>=0&&col>=0&&row<matrix.size&&col<matrix.size&&matrix.get(row,col)) {
      const i=(y*side+x)*4
      pixels.fill(0,i,i+3)
    }
  }
  return jsQR(pixels,side,side,{inversionAttempts:'dontInvert'})?.data
}

it.each(['offer','answer'] as const)('decodes the compact %s and reduces QR matrix size',kind=>{
  const signal = {v:1 as const,kind,room:'4b69c8d6a75d55a84d986885468988ff',key:'ad87beea5a679e471c3d7209ba0c0f84',sdp:sdp.join('\r\n')+'\r\n'}
  const code = encodeSignal(signal)
  const [legacy] = frames(code,kind,base), compact = qrFrames(code,kind,base)
  expect(compact).toHaveLength(1)
  expect(create(qrSegments(compact[0]),qrOptions).version).toBeLessThan(create(legacy,{errorCorrectionLevel:'M'}).version)
  expect(raster(compact[0])).toBe(compact[0])
  expect(decodeSignal(new FrameReader().add(compact[0])!,kind)).toEqual(signal)
})

it('recovers dense multi-candidate signaling from reordered fragments and legacy pasted text',()=>{
  const keys = Array.from({length:11},()=>crypto.randomUUID())
  const signal = {v:1 as const,kind:'offer' as const,room:'a'.repeat(32),key:'b'.repeat(32),
    sdp:[...sdp,...keys.map((key,i)=>'a=candidate:'+i+' 1 udp 2122260223 '+key+'.local '+(34000+i)+' typ host')].join('\r\n')}
  const code = encodeSignal(signal), chunks = qrFrames(code,'offer',base), reader = new FrameReader()
  expect(chunks.length).toBeGreaterThan(1)
  let complete: string | null = null
  for (const page of [...chunks].reverse()) {
    expect(raster(page)).toBe(page)
    complete = reader.add(page)
  }
  expect(decodeSignal(complete!,'offer')).toEqual(signal)
  expect(new FrameReader().add(base+'#join='+code)).toBe(code)
})
