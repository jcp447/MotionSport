import { qrOptions, qrSegments } from './qrSymbol'
import { useEffect, useMemo, useRef, useState } from 'react'
import { Camera, Check, ChevronDown, ChevronLeft, ChevronRight, Clipboard, ClipboardCopy, Pause, Play, RotateCcw, ScanLine } from 'lucide-react'
import type { Lang } from '../core/types'
import { FrameReader, qrFrames, LinkError, type NetError, type SignalKind } from './signal'

const errors: Record<NetError, [string, string]> = {
  invalid: ['Código incompleto o incorrecto. Comprueba que pertenece a este paso.', 'Invalid or incomplete code. Check that it belongs to this step.'],
  expired: ['La invitación ha caducado o pertenece a otro mando. Genera una nueva.', 'This invitation has expired or belongs to another controller. Create a new one.'],
  full: ['Los cuatro puestos están ocupados. Retira un mando para liberar su puesto.', 'All four spots are taken. Remove a controller to free one.'],
  ice: ['No se encontró una dirección local. Comprueba la Wi-Fi y el permiso de red local del navegador.', 'No local address found. Check Wi-Fi and the browser’s local network permission.'],
  unsupported: ['Este navegador necesita WebRTC y una conexión HTTPS. Abre el juego en Safari o Chrome.', 'This browser needs WebRTC and HTTPS. Open the game in Safari or Chrome.'],
  connection: ['No se pudo establecer el enlace. Usa la misma Wi-Fi y evita las redes de invitados con aislamiento.', 'Connection failed. Join the same Wi-Fi and avoid isolated guest networks.'],
  denied: ['Ese puesto ya está conectado. Elige otro mando.', 'That spot is already connected. Choose another controller.'],
  camera: ['No se pudo abrir la cámara. Revisa sus permisos o pega el código completo.', 'Camera unavailable. Check its permissions or paste the full code.'],
  clipboard: ['Selecciona y copia el código en el campo inferior.', 'Select and copy the code from the field below.'],
}
export function netError(e: unknown, lang: Lang) { return errors[e instanceof LinkError ? e.code : 'connection'][lang === 'es' ? 0 : 1] }
const joinUrl = () => new URL(import.meta.env.BASE_URL, location.origin).href

export function QRView({ code, kind, lang }: { code: string; kind: SignalKind; lang: Lang }) {
  const es = lang === 'es'
  const pages = useMemo(() => qrFrames(code, kind, joinUrl()), [code,kind])
  const [index, setIndex] = useState(0), [cycle, setCycle] = useState(false)
  const [image, setImage] = useState<{url:string; modules:number}>(), [width, setWidth] = useState(0), [copied, setCopied] = useState(false), [error, setError] = useState('')
  const surface = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!surface.current) return
    const resize = new ResizeObserver(entries=>setWidth(Math.floor(entries[0].contentRect.width)))
    resize.observe(surface.current)
    return () => resize.disconnect()
  }, [])
  const field = useRef<HTMLTextAreaElement>(null)
  const value = pages[index % pages.length]
  useEffect(() => {
    let alive = true
    import('qrcode').then(async q => {
      const input = qrSegments(value)
      return {url:await q.toDataURL(input,qrOptions),modules:q.create(input,qrOptions).modules.size+12}
    })
      .then(data => { if (alive) setImage(data) }).catch(() => { if (alive) setError(netError(new LinkError('invalid'), lang)) })
    return () => { alive = false }
  }, [value, lang])
  useEffect(() => {
    if (!cycle || pages.length <= 1) return
    const timer = setInterval(() => setIndex(i => (i + 1) % pages.length), 1500)
    return () => clearInterval(timer)
  }, [cycle, pages.length])
  const copy = async () => {
    try { await navigator.clipboard.writeText(code); setCopied(true); setError('') }
    catch { field.current?.focus(); field.current?.select(); setError(netError(new LinkError('clipboard'), lang)) }
  }
  return <div className="ms-qr-output">
    <div className="ms-qr-surface" ref={surface}>{image ? <img src={image.url}
      style={{width:width >= image.modules ? Math.floor(width/image.modules)*image.modules : '100%'}}
      alt={es ? 'Código QR de vinculación' : 'Pairing QR code'} /> : <ScanLine size={44} />}</div>
    {pages.length > 1 && <div className="ms-qr-pages">
      <button type="button" className="ms-icon" onClick={() => setIndex(i => (i - 1 + pages.length) % pages.length)} aria-label={es ? 'QR anterior' : 'Previous QR'}><ChevronLeft size={18}/></button>
      <span>QR {index + 1} / {pages.length}</span>
      <button type="button" className="ms-icon" onClick={() => setIndex(i => (i + 1) % pages.length)} aria-label={es ? 'QR siguiente' : 'Next QR'}><ChevronRight size={18}/></button>
      <button type="button" className="ms-icon" onClick={() => setCycle(v => !v)} aria-label={es ? 'Alternar avance automático' : 'Toggle automatic advance'} aria-pressed={cycle}>{cycle ? <Pause size={15}/> : <Play size={15}/>}</button>
    </div>}
    {pages.length > 1 && <p className="ms-net-help">{es ? 'Lee todos los fragmentos. Usa las flechas o activa el avance automático.' : 'Read all the frames. Use the arrows or enable automatic advance.'}</p>}
    <details className="ms-code"><summary><ClipboardCopy size={16}/>{es ? 'Compartir como texto' : 'Share as text'}<ChevronDown size={16}/></summary>
      <textarea aria-label={es ? 'Código completo' : 'Full code'} readOnly ref={field} value={code} rows={2} onFocus={e => e.currentTarget.select()}/>
      <button type="button" className="ms-sub" onClick={copy}>{copied ? <Check size={16}/> : <Clipboard size={16}/>} {copied ? (es ? 'Copiado' : 'Copied') : (es ? 'Copiar código completo' : 'Copy full code')}</button>
    </details>
    {error && <p role="alert" className="ms-net-alert">{error}</p>}
  </div>
}
function Scanner({ lang, onValue, onError }: { lang: Lang; onValue: (text: string) => void; onError: (e: unknown) => void }) {
  const video = useRef<HTMLVideoElement>(null)
  const callbacks = useRef({ onValue, onError })
  callbacks.current = { onValue, onError }
  useEffect(() => {
    let stopped = false, stream: MediaStream | undefined, timer = 0
    const run = async () => {
      const currentVideo = video.current
      if (!currentVideo || !navigator.mediaDevices?.getUserMedia) throw new LinkError('camera')
      stream = await navigator.mediaDevices.getUserMedia({ audio: false, video: { facingMode: { ideal: 'environment' }, width: { ideal: 1280 }, height: { ideal: 960 } } })
      if (stopped) { stream.getTracks().forEach(t => t.stop()); return }
      currentVideo.srcObject = stream
      await currentVideo.play()
      const jsQR = (await import('jsqr')).default
      const canvas = document.createElement('canvas'), ctx = canvas.getContext('2d', { willReadFrequently: true })
      if (!ctx) throw new LinkError('camera')
      const scan = () => {
        if (stopped) return
        if (currentVideo.readyState >= 2 && currentVideo.videoWidth) {
          const scale = Math.min(1, 1152 / Math.max(currentVideo.videoWidth, currentVideo.videoHeight))
          const w = Math.round(currentVideo.videoWidth * scale), h = Math.round(currentVideo.videoHeight * scale)
          if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h }
          ctx.drawImage(currentVideo, 0, 0, w, h)
          const match = jsQR(ctx.getImageData(0, 0, w, h).data, w, h, { inversionAttempts: 'dontInvert' })
          if (match) callbacks.current.onValue(match.data)
        }
        timer = window.setTimeout(scan, 120)
      }
      scan()
    }
    run().catch(() => { if (!stopped) callbacks.current.onError(new LinkError('camera')) })
    return () => { stopped = true; clearTimeout(timer); stream?.getTracks().forEach(t => t.stop()); if (video.current) video.current.srcObject = null }
  }, [])
  return <div className="ms-camera"><video ref={video} muted playsInline autoPlay aria-label={lang === 'es' ? 'Vista de la cámara' : 'Camera view'}/><div aria-hidden="true"/></div>
}
export function QRInput({ lang, onCode, initial = '', kind }: { lang: Lang; onCode: (code: string) => Promise<void>; initial?: string; kind: SignalKind }) {
  const es = lang === 'es'
  const reader = useRef(new FrameReader()), seen = useRef(''), busy = useRef(false)
  const [progress, setProgress] = useState<readonly [number, number]>([0, 0]), [text, setText] = useState(''), [camera, setCamera] = useState(false)
  const [working, setWorking] = useState(false), [error, setError] = useState(''), alive = useRef(true)
  const accept = async (value: string, fromCamera = false) => {
    if (busy.current || (fromCamera && seen.current === value)) return
    if (fromCamera) seen.current = value
    setError('')
    try {
      const complete = reader.current.add(value)
      setProgress(reader.current.progress)
      if (!complete) return
      busy.current = true; setWorking(true); setCamera(false)
      await onCode(complete)
    } catch (e) { if (alive.current) setError(netError(e, lang)) }
    finally { busy.current = false; if (alive.current) setWorking(false) }
  }
  const initialHandler = useRef(accept)
  initialHandler.current = accept
  useEffect(() => {
    alive.current = true
    // A microtask avoids launching a second negotiation when React replays mount effects.
    let active = true
    if (initial) queueMicrotask(() => { if (active) void initialHandler.current(initial) })
    return () => { active = false; alive.current = false }
  }, [initial])
  const reset = () => { reader.current.clear(); seen.current = ''; setProgress([0, 0]); setError('') }
  return <div className="ms-qr-input">
    {!!progress[1] && <div className="ms-progress"><span>{es ? 'Fragmentos leídos' : 'Frames scanned'} {progress[0]} / {progress[1]}</span><button type="button" className="ms-icon" onClick={reset} aria-label={es ? 'Reiniciar lectura' : 'Reset scan'}><RotateCcw size={15}/></button></div>}
    {camera ? <><Scanner lang={lang} onValue={v => { void accept(v, true) }} onError={e => { setCamera(false); setError(netError(e, lang)) }}/>
      <button type="button" className="ms-sub" onClick={() => setCamera(false)}>{es ? 'Cerrar cámara' : 'Close camera'}</button></>
      : <button type="button" className="ms-main" disabled={working} onClick={() => { seen.current = ''; setCamera(true); setError('') }}><Camera size={19}/>{es ? 'Abrir cámara' : 'Open camera'}</button>}
    <details className="ms-code"><summary><Clipboard size={16}/>{es ? 'Pegar un código' : 'Paste a code'}<ChevronDown size={16}/></summary>
      <textarea maxLength={68000} aria-label={es ? 'Código recibido' : 'Received code'} rows={3} placeholder={es ? 'Pega aquí el texto completo…' : 'Paste the full text here…'} value={text} onChange={e => setText(e.target.value)}/>
      <button type="button" className="ms-sub" disabled={working || !text.trim()} onClick={() => { void accept(text) }}>{kind === 'offer' ? (es ? 'Preparar respuesta' : 'Prepare answer') : (es ? 'Conectar mando' : 'Connect controller')}</button>
    </details>
    {working && <p role="status" className="ms-net-help">{es ? 'Preparando el enlace local…' : 'Preparing the local connection…'}</p>}
    {error && <p role="alert" className="ms-net-alert">{error}</p>}
  </div>
}
