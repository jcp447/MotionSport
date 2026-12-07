import type { QRCodeSegment, QRCodeToDataURLOptions } from 'qrcode'

export const qrOptions: QRCodeToDataURLOptions = {
  scale:12, margin:6, errorCorrectionLevel:'M',
  color:{dark:'#000000ff',light:'#ffffffff'},
}

export function qrSegments(value: string): string | QRCodeSegment[] {
  const match = /MSQ1:|MSF2:[a-z0-9]+:\d+:\d+:/.exec(value)
  if (!match) return value
  const end = match.index+match[0].length
  return [{data:new TextEncoder().encode(value.slice(0,end)),mode:'byte'},
    {data:value.slice(end),mode:'alphanumeric'}]
}
