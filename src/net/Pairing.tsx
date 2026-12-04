import { useEffect, useRef, useState, useSyncExternalStore, type ReactNode } from 'react'
import { ArrowLeft, ArrowRight, Check, CircleCheck, Gamepad2, Link2, LoaderCircle, Plus, ScanLine, Smartphone, Trash2, Wifi, WifiOff, X } from 'lucide-react'
import type { Lang } from '../core/types'
import type { ControllerLink } from './client'
import type { HostRoom } from './host'
import { QRInput, QRView, netError } from './qr'
import { LinkError } from './signal'
import './pairing.css'

function Modal({ lang, title, lead, onClose, children }: { lang: Lang; title: string; lead: string; onClose: () => void; children: ReactNode }) {
  const box = useRef<HTMLDialogElement>(null)
  useEffect(() => { const dialog = box.current; dialog?.showModal(); return () => dialog?.close() }, [])
  return <dialog ref={box} className="ms-net-modal" aria-labelledby="ms-pair-title" onCancel={e => { e.preventDefault(); onClose() }}>
    <header className="ms-net-bar"><span><Link2 size={16}/> {lang === 'es' ? 'CONEXIÓN LOCAL' : 'LOCAL CONNECTION'}</span><button type="button" className="ms-icon" onClick={onClose} aria-label={lang === 'es' ? 'Cerrar' : 'Close'}><X size={20}/></button></header>
    <div className="ms-net-body"><h2 id="ms-pair-title">{title}</h2><p className="ms-net-lead">{lead}</p>{children}</div>
  </dialog>
}
function Steps({ step, lang }: { step: number; lang: Lang }) {
  const labels = lang === 'es' ? ['Invitación', 'Respuesta', 'Conexión'] : ['Invitation', 'Answer', 'Connection']
  return <ol className="ms-net-steps">{labels.map((s, i) => <li key={s} className={i <= step ? 'active' : ''} aria-current={i === step ? 'step' : undefined}><span>{i < step ? <Check size={12}/> : i + 1}</span> {s}</li>)}</ol>
}
export function HostPairing({ room, lang, onClose }: { room: HostRoom; lang: Lang; onClose: () => void }) {
  const es = lang === 'es', peers = useSyncExternalStore(room.subscribe, room.getSnapshot)
  const [stage, setStage] = useState<'list'|'making'|'offer'|'scan'|'wait'>('list')
  const [offer, setOffer] = useState(''), [error, setError] = useState(''), [joined, setJoined] = useState(false)
  const before = useRef(0), alive = useRef(true)
  const make = async (id?: string) => {
    before.current = room.getSnapshot().filter(p => p.connected).length
    setError(''); setJoined(false); setStage('making')
    try {
      const code = await room.invite(id)
      if (alive.current) { setOffer(code); setStage('offer') }
    } catch (e) { if (alive.current) { setStage('list'); setError(netError(e, lang)) } }
  }
  const starting = useRef(make)
  starting.current = make
  useEffect(() => {
    let active = true
    alive.current = true
    if (!room.getSnapshot().length) queueMicrotask(() => { if (active) void starting.current() })
    return () => { alive.current = false; active = false; room.cancelInvite() }
  }, [room])
  useEffect(() => {
    if (stage !== 'wait') return
    if (peers.filter(p => p.connected).length > before.current) { setJoined(true); setStage('list'); return }
    const timer = setTimeout(() => { room.cancelInvite(); setStage('list'); setError(netError(new LinkError('connection'), lang)) }, 35_500)
    return () => clearTimeout(timer)
  }, [room, peers, stage, lang])
  const back = () => { room.cancelInvite(); setJoined(false); setError(''); setStage('list') }
  const titles = es ? { list: 'Mandos de la sala', making: 'Preparando invitación', offer: 'Escanea con el móvil', scan: 'Lee la respuesta', wait: 'Conectando el mando' }
    : { list: 'Room controllers', making: 'Preparing invitation', offer: 'Scan with your phone', scan: 'Read the answer', wait: 'Connecting controller' }
  const leads = es ? { list: 'Conecta hasta cuatro móviles a la misma red Wi-Fi.', making: 'La consola está buscando una dirección en tu red local.',
    offer: 'Abre la cámara del móvil y apunta al QR. También puedes leerlo en el modo mando de MotionSport.',
    scan: 'En la tablet, abre la cámara y escanea el QR que aparece en el móvil.',
    wait: 'Mantén ambos dispositivos activos mientras se establece la conexión directa.' }
    : { list: 'Connect up to four phones on the same Wi-Fi network.', making: 'The console is gathering addresses on your local network.',
      offer: 'Point your phone camera at the QR code. You can also scan it in MotionSport controller mode.',
      scan: 'On the tablet, open the camera and scan the answer displayed on the phone.',
      wait: 'Keep both devices awake while they establish a direct connection.' }
  return <Modal lang={lang} title={titles[stage]} lead={leads[stage]} onClose={onClose}>
    {stage === 'list' ? <>
      {joined && <p className="ms-success" role="status"><CircleCheck size={18}/>{es ? 'Mando vinculado' : 'Controller connected'}</p>}
      <div className="ms-net-roster">{peers.map(p => <div key={p.id} className="ms-net-player">
        <span className="ms-player-dot" style={{ backgroundColor: p.color }}><Gamepad2 size={19}/></span>
        <div><strong>{p.name}</strong><small>{p.connected ? <Wifi size={13}/> : <WifiOff size={13}/>}
          {p.connected ? (p.calibrated ? (es ? 'Calibrado' : 'Calibrated') : (es ? 'Conectado' : 'Connected')) : (es ? 'Desconectado' : 'Disconnected')}
          {p.connected && p.rtt !== null && ' · ' + p.rtt + ' ms · ' + p.loss + '% ' + (es ? 'pérdida' : 'loss')}</small></div>
        {!p.connected && <button type="button" className="ms-icon" aria-label={(es ? 'Reconectar ' : 'Reconnect ') + p.name} onClick={() => { void make(p.id) }}><Link2 size={17}/></button>}
        <button type="button" className="ms-icon" aria-label={(es ? 'Retirar ' : 'Remove ') + p.name} onClick={() => room.kick(p.id)}><Trash2 size={16}/></button>
      </div>)}</div>
      {peers.length < 4 && <button type="button" className="ms-main" onClick={() => { void make() }}><Plus size={18}/>{es ? 'Añadir mando' : 'Add controller'}</button>}
      {peers.some(p => p.connected) && <button type="button" className="ms-sub" onClick={onClose}>{es ? 'Volver a la consola' : 'Back to console'}<ArrowRight size={16}/></button>}
    </> : <>
      <Steps step={stage === 'scan' ? 1 : stage === 'wait' ? 2 : 0} lang={lang}/>
      {(stage === 'making' || stage === 'wait') && <div className="ms-net-loading" role="status"><LoaderCircle size={30}/></div>}
      {stage === 'offer' && <><QRView code={offer} kind="offer" lang={lang}/>
        <button type="button" className="ms-main" onClick={() => setStage('scan')}><ScanLine size={18}/>{es ? 'Leer respuesta del móvil' : 'Read phone answer'}</button></>}
      {stage === 'scan' && <><QRInput lang={lang} kind="answer" onCode={async code => { await room.accept(code); if (alive.current) setStage('wait') }}/>
        <button type="button" className="ms-sub" onClick={() => setStage('offer')}><ArrowLeft size={16}/>{es ? 'Ver invitación' : 'Show invitation'}</button></>}
      {stage !== 'making' && <button type="button" className="ms-quiet" onClick={back}>{es ? 'Cancelar invitación' : 'Cancel invitation'}</button>}
    </>}
    {error && <p className="ms-net-alert" role="alert">{error}</p>}
  </Modal>
}

export function ClientPairing({ link, lang, onClose }: { link: ControllerLink; lang: Lang; onClose: () => void }) {
  const es = lang === 'es', info = useSyncExternalStore(link.subscribe, link.getSnapshot)
  const [answer, setAnswer] = useState(''), [initial, setInitial] = useState(() => location.hash.startsWith('#join=') ? location.hash : '')
  const connected = info.state === 'connected'
  const failed = !!answer && (info.state === 'disconnected' || info.state === 'closed')
  const title = connected ? (es ? 'Mando vinculado' : 'Controller connected') : answer && !failed ? (es ? 'Muestra este QR a la tablet' : 'Show this QR to the tablet') : (es ? 'Vincula tu mando' : 'Pair your controller')
  const lead = connected ? (es ? 'Ya puedes calibrar el móvil y entrar en la partida.' : 'You can now calibrate your phone and join the game.')
    : answer && !failed ? (es ? 'En la consola, pulsa «Leer respuesta del móvil» y escanea este código.' : 'On the console choose “Read phone answer” and scan this code.')
    : (es ? 'Conecta ambos dispositivos a la misma Wi-Fi y lee la invitación que muestra la consola.' : 'Connect both devices to the same Wi-Fi and scan the invitation on the console.')
  const reset = () => { setInitial(''); setAnswer(''); link.close() }
  const submit = async (code: string) => {
    const reply = await link.answer(code)
    setAnswer(reply)
    if (location.hash.startsWith('#join=')) history.replaceState(history.state, '', location.pathname + location.search + '#controller')
  }
  return <Modal lang={lang} title={title} lead={lead} onClose={onClose}>
    <Steps step={connected ? 2 : answer && !failed ? 1 : 0} lang={lang}/>
    {connected ? <><div className="ms-connected"><Smartphone size={40}/><CircleCheck size={22}/></div>
      <button type="button" className="ms-main" onClick={onClose}>{es ? 'Ir al mando' : 'Go to controller'}<ArrowRight size={17}/></button></>
      : answer && !failed ? <><QRView code={answer} kind="answer" lang={lang}/><p className="ms-net-help"><Wifi size={15}/> {es ? 'Esperando a la consola…' : 'Waiting for console…'}</p>
        <button type="button" className="ms-quiet" onClick={reset}>{es ? 'Leer otra invitación' : 'Read another invitation'}</button></>
      : <>{failed && <p role="alert" className="ms-net-alert">{netError(new LinkError('connection'), lang)}</p>}
        <QRInput lang={lang} kind="offer" initial={failed ? '' : initial} onCode={submit}/></>}
  </Modal>
}
