import { supportsMotionTracking } from '../motion/sportTracking'
import { baseballRoleAllowsAction } from '../net/wire'
import { lazy,Suspense,useCallback,useEffect,useMemo,useRef,useState,useSyncExternalStore,type ReactNode } from 'react'
import { Activity, ArrowLeft, ArrowUpRight, BatteryLow, Check, ChevronDown, CircleHelp, Crosshair, Gamepad2, Hand, Link2, Radio, RefreshCcw, ScanLine, Settings, SlidersHorizontal, Smartphone, UserRound, Wifi, Zap } from 'lucide-react'
import type { Action, Lang, SportId } from '../core/types'
import { ControllerLink } from '../net/client'
import { ClientPairing } from '../net/Pairing'
import { actionName, isSport, sportActions, sportNames } from './actions'
import type { Hand as PlayingHand } from './sensors'
import { useGestures } from './useGestures'
import { BowlingAim } from '../ui/BowlingAim'
import { AvatarPortrait } from '../ui/AvatarPortrait'
import { bodyType, shirtColor, updateTrait } from '../characters/profile'
import { readLibrary, sessionCharacter, writeLibrary, type CharacterLibrary } from '../characters/library'
import './controller.css'

const CharacterStudio=lazy(()=>import('../ui/CharacterStudio'))

const palette = [
  ['#c5ed62', 'Lima', 'Lime'], ['#ff875a', 'Mandarina', 'Tangerine'], ['#7bd8e3', 'Aqua', 'Aqua'],
  ['#af9beb', 'Lavanda', 'Lavender'], ['#f4b4c7', 'Rosa', 'Pink'], ['#9ec3ff', 'Azul', 'Blue']
]
type Preferences = { avatar?: 'man' | 'woman'; name: string; color: string; hand: PlayingHand; sensitivity: number; vibration: boolean }
function loadPreferences(): Preferences {
  const defaults: Preferences = { name: '', color: '', hand: 'right', sensitivity: 1, vibration: true }
  try {
    const p = JSON.parse(localStorage.getItem('motionsport:controller') || '{}') as Partial<Preferences>
    return {
      avatar: p.avatar==='woman'||p.avatar==='man'?p.avatar:undefined,
      name: typeof p.name === 'string' ? p.name.slice(0, 24) : '',
      color: palette.some(c => c[0] === p.color) ? p.color! : defaults.color,
      hand: p.hand === 'left' ? 'left' : 'right',
      sensitivity: typeof p.sensitivity === 'number' && p.sensitivity >= .6 && p.sensitivity <= 1.6 ? p.sensitivity : 1,
      vibration: p.vibration !== false
    }
  } catch { return defaults }
}

interface BatteryState extends EventTarget { charging: boolean; level: number }
function useLowBattery() {
  const [low, setLow] = useState(false)
  useEffect(() => {
    const nav = navigator as Navigator & { getBattery?: () => Promise<BatteryState> }
    let live = true
    let battery: BatteryState | undefined
    const update = () => { if (battery) setLow(!battery.charging && battery.level <= .15) }
    nav.getBattery?.().then(b => {
      if (!live) return
      battery = b
      update()
      b.addEventListener('levelchange', update)
      b.addEventListener('chargingchange', update)
    }).catch(() => {})
    return () => { live = false; battery?.removeEventListener('levelchange', update); battery?.removeEventListener('chargingchange', update) }
  }, [])
  return low
}

function Panel({ icon, title, children, expanded = false }: { icon: ReactNode; title: string; children: ReactNode; expanded?: boolean }) {
  const [open, setOpen] = useState(expanded)
  return <section className="ctrl-panel">
    <button className="ctrl-panelhead" type="button" onClick={() => setOpen(v => !v)} aria-expanded={open}>
      <span>{icon}{title}</span><ChevronDown size={18} className={open ? 'ctrl-up' : ''} />
    </button>
    {open && <div className="ctrl-panelbody">{children}</div>}
  </section>
}

function Range({ label, value, min, max, step = .05, show, change }: { label: string; value: number; min: number; max: number; step?: number; show: string; change: (n: number) => void }) {
  return <label className="ctrl-range"><span>{label}<output>{show}</output></span>
    <input type="range" min={min} max={max} step={step} value={value} onChange={e => change(Number(e.target.value))} />
  </label>
}

export default function Controller({ lang, onExit }: { lang: Lang; onExit: () => void }) {
  const es = lang === 'es'
  const t = (spanish: string, english: string) => es ? spanish : english
  const [link] = useState(() => new ControllerLink())
  const state = useSyncExternalStore(link.subscribe, link.getSnapshot)
  const [pairing, setPairing] = useState(() => window.location.hash.startsWith('#join='))
  const [prefs, setPrefs] = useState(loadPreferences)
  const [library,setLibrary]=useState(readLibrary)
  const [assigned,setAssigned]=useState(()=>sessionCharacter())
  const [studio,setStudio]=useState(false)
  const [practiceSport, setPracticeSport] = useState<SportId>('tennis')
  const [override, setOverride] = useState<string>('')
  const [power, setPower] = useState(.72)
  const [aim, setAim] = useState(0)
  const [spin, setSpin] = useState(0)

  const [last, setLast] = useState<{ action: Action; time: number; sent: boolean } | null>(null)
  const [touchReady, setTouchReady] = useState(false)
  const [notice, setNotice] = useState('')
  const [holding, setHolding] = useState(false)
  const [settingsOpen,setSettingsOpen]=useState(false)
  const linkedGrip=useRef(false)
  const holdControl = useRef<number | 'keyboard' | null>(null)
  const volleyballButton = useRef<HTMLButtonElement>(null)
  const lastTouch = useRef(0)
  const lowBattery = useLowBattery()
  const connected = state.state === 'connected'
  const dancing=connected&&state.sport==='dance'
  const inGame = connected && (isSport(state.sport)||dancing)
  // Use the common calibrated continuous grip, without stroke actions.
  const sport = dancing?'tennis':isSport(state.sport) ? state.sport : practiceSport
  const effectiveOverride = sportActions[sport].includes(override) ? override : null
  const saved=library.profiles.find(p=>p.key===library.selected)
  const baseCharacter=saved?.character??assigned.character
  const avatar=prefs.avatar??bodyType(baseCharacter)
  const character=useMemo(()=>avatar===bodyType(baseCharacter)?baseCharacter:
    updateTrait(baseCharacter,'body',avatar==='woman'?1:0),[baseCharacter,avatar])
  const playerName=prefs.name.trim()||saved?.name||assigned.name
  const playerColor=prefs.color||shirtColor(character)
  function commitCharacter(next:CharacterLibrary) {
    const chosen=next.profiles.find(p=>p.key===next.selected)
    if(chosen||next.selected!==library.selected)
      setPrefs(previous=>({...previous,avatar:undefined,name:chosen?.name??'',color:'',hand:chosen?.hand??previous.hand}))
    setLibrary(next)
    return writeLibrary(next)
  }
  function playAssigned() {
    setAssigned(sessionCharacter(true,assigned.id))
    setPrefs(previous=>({...previous,name:'',color:'',avatar:undefined}))
    commitCharacter({...library,selected:null})
    setStudio(false)
  }
  const update = <K extends keyof Preferences>(key: K, value: Preferences[K]) => setPrefs(p => ({ ...p, [key]: value }))

  useEffect(() => () => link.close(), [link])
  useEffect(() => {
    try { localStorage.setItem('motionsport:controller', JSON.stringify(prefs)) } catch { /* Private browsing can disable storage. */ }
  }, [prefs])
  useEffect(()=>link.setProfile(playerName,playerColor,avatar,character),[link,playerName,playerColor,avatar,character])
  useEffect(() => { if (connected) setPairing(false) }, [connected])
  useEffect(() => { if (inGame) setStudio(false) }, [inGame])
  useEffect(()=>{
    function openInvitation() {
      if(!location.hash.startsWith('#join=')) return
      setStudio(false)
      setPairing(true)
      setNotice('')
    }
    window.addEventListener('hashchange',openInvitation)
    return ()=>window.removeEventListener('hashchange',openInvitation)
  },[])
  useEffect(() => { setLast(null); setOverride('') }, [sport])

  const perform = (action: Action) => {
    if (pairing || document.hidden) return
    const sent = inGame && link.sendAction(action)
    setLast({ action, time: performance.now(), sent: !!sent })
    if (prefs.vibration && sport!=='boxing' && sport!=='sword' && sport!=='golf' && sport!=='pingpong' && sport!=='volleyball' && sport!=='baseball') navigator.vibrate?.(sent ? 22 : 10)
  }
  const bowlingTurn = !inGame || state.bowlingReady!==false && state.status==='playing'
  // Calibration must work before the host can authorize a pose stream.
  const continuous = (supportsMotionTracking(sport) || sport==='bowling') && (!inGame || state.poseSupported)
  const motion = useGestures(sport, prefs.hand, prefs.sensitivity, effectiveOverride, action => {
    if (sport !== 'bowling' && !supportsMotionTracking(sport)) perform(action)
  }, {
    enabled: continuous,
    onPose: sample => { if (!pairing && inGame) link.sendPose(sample) },
    onEnd: () => link.endPose()
  })
  const tracked = continuous && motion.active
  const volleyballPlaying = inGame && sport === 'volleyball' && state.status === 'playing'
  const baseballPitcher = sport==='baseball' && inGame && state.baseballRole==='pitcher'
  const actionButtons = dancing?[]:sportActions[sport].filter(kind => {
    if (sport==='baseball' && inGame) {
      if (!baseballRoleAllowsAction(state.baseballRole, kind)) return false
      return !tracked && !baseballPitcher
    }
    if(sport==='boxing') return true
    if(sport==='golf') return true
    if(sport==='pingpong') return true
    return !tracked && (!volleyballPlaying || kind!=='spike')
  })
  useEffect(() => link.onContact(pulse=>{
    if (document.hidden || !prefs.vibration) return
    try {
      if (navigator.vibrate?.(pulse)) motion.protectImpact(pulse)
    } catch { /* The browser or device may disable vibration. */ }
    volleyballButton.current?.animate?.([{ boxShadow:'inset 0 0 0 6px #fff9', offset:0 },
      { boxShadow:'inset 0 0 0 0 transparent', offset:1 }],{duration:110})
  }),[link,prefs.vibration,motion.protectImpact])
  const swordPlaying = inGame && !settingsOpen && !pairing && connected && sport==='sword' && state.status==='playing' && tracked
  const guard = useRef<number|null>(null)
  const [blocking,setBlocking]=useState(false)
  const sendGuard = useCallback((held:boolean)=>{
    link.sendAction({kind:held?'guardon':'guardoff',power:0,aim:0,spin:0})
  },[link])
  const releaseGuard = useCallback(()=>{
    if(guard.current===null)return
    window.clearInterval(guard.current)
    guard.current=null
    setBlocking(false)
    sendGuard(false)
  },[sendGuard])
  useEffect(()=>{
    if(!swordPlaying)return
    window.addEventListener('blur',releaseGuard)
    document.addEventListener('visibilitychange',releaseGuard)
    return ()=>{
      releaseGuard()
      window.removeEventListener('blur',releaseGuard)
      document.removeEventListener('visibilitychange',releaseGuard)
    }
  },[swordPlaying,releaseGuard])
  const canHold = sport === 'bowling' && motion.access === 'listening' && motion.telemetry.ready
    && !pairing && bowlingTurn && state.status !== 'paused'
  const cancelHold=useCallback(()=>{
    if(holdControl.current===null) return
    holdControl.current=null
    motion.cancelBowling()
    if(linkedGrip.current) link.sendAction({kind:'bowl-cancel',power:0,aim:0,spin:0})
    linkedGrip.current=false
    setHolding(false)
  },[link,motion.cancelBowling])
  useEffect(()=>{
    if(!canHold || linkedGrip.current&&!connected) cancelHold()
  },[canHold,connected,cancelHold])
  useEffect(()=>{
    const visibility=()=>{ if(document.hidden) cancelHold() }
    document.addEventListener('visibilitychange',visibility)
    window.addEventListener('blur',cancelHold)
    return ()=>{
      document.removeEventListener('visibilitychange',visibility)
      window.removeEventListener('blur',cancelHold)
    }
  },[cancelHold])
  const startHold = (source: number | 'keyboard') => {
    if (!canHold || holdControl.current !== null || !motion.armBowling()) return false
    if (inGame && !link.sendAction({kind:'bowl-grip',power:0,aim:prefs.hand==='left'?-1:1,spin:0})) {
      motion.cancelBowling()
      return false
    }
    linkedGrip.current=inGame
    holdControl.current=source
    setHolding(true)
    setNotice('')
    return true
  }
  const finishHold = (source: number | 'keyboard') => {
    if(holdControl.current!==source) return
    const wasLinked=linkedGrip.current
    const current=link.getSnapshot()
    if(document.hidden || wasLinked&&(current.state!=='connected'||current.sport!=='bowling'||
      current.status!=='playing'||current.bowlingReady===false)) {
      cancelHold()
      return
    }
    const result=motion.releaseBowling()
    if(result && (!wasLinked||link.sendAction(result))) {
      holdControl.current=null
      linkedGrip.current=false
      setHolding(false)
      setLast({action:result,time:performance.now(),sent:wasLinked})
      if(prefs.vibration) navigator.vibrate?.(wasLinked?22:10)
    } else {
      cancelHold()
      setNotice(t('Suelta el botón durante el balanceo para lanzar.', 'Release the button while swinging to roll.'))
    }
  }
  const touchMode = () => { motion.stop(); setTouchReady(true); setNotice('') }
  const sensorMode = () => { setTouchReady(false); setNotice(''); void motion.start() }
  const calibrate = () => { setTouchReady(false); motion.calibrate() }
  useEffect(() => { link.setCalibrated(touchReady || (motion.telemetry.ready && motion.access === 'listening')) }, [link, touchReady, motion.telemetry.ready, motion.access])
  const sendTouch = (kind: string) => {
    if (sport==='bowling' && !bowlingTurn) return
    const now = performance.now()
    if (now - lastTouch.current < 120) return
    lastTouch.current = now
    if (!motion.active) setTouchReady(true)
    perform({ kind, power, aim, spin })
  }
  const statuses: Record<string, string> = {
    idle: t('Sin vincular', 'Unpaired'), connected: t('Conectado', 'Connected'), disconnected: t('Señal interrumpida', 'Signal interrupted'),
    negotiating: t('Negociando', 'Negotiating'), connecting: t('Conectando', 'Connecting'),
    recovering: t('Recuperando conexión', 'Recovering connection'), closed: t('Desconectado', 'Disconnected')
  }
  const sportLabel = dancing?t("Baile","Dance"):sportNames[sport][es ? 0 : 1]
  const metric = motion.telemetry
  const batteryLabel = t('Batería por debajo del 15 %', 'Battery at 15% or less')
  const gameStatus = state.status === 'playing' ? t('En juego', 'Playing') : state.status === 'paused' ? t('En pausa', 'Paused') : state.status === 'lobby' ? t('En sala', 'In lobby') : state.status === 'result' ? t('Partida terminada', 'Match complete') : state.status
  const gripButton=(large:boolean)=>(<button type="button" className={large?"ctrl-bowl-grip":"ctrl-solid ctrl-release"} aria-pressed={holding} disabled={!canHold}
            onPointerDown={event => {
              if (!event.isPrimary || event.button !== 0 || !startHold(event.pointerId)) return
              event.preventDefault()
              event.currentTarget.setPointerCapture(event.pointerId)
            }}
            onPointerUp={event => finishHold(event.pointerId)}
            onPointerCancel={cancelHold}
            onLostPointerCapture={event => { if (holdControl.current === event.pointerId) cancelHold() }}
            onContextMenu={event => event.preventDefault()}
            onBlur={cancelHold}
            onKeyDown={event => {
              if (event.key !== ' ' && event.key !== 'Enter') return
              event.preventDefault()
              if (!event.repeat) startHold('keyboard')
            }}
            onKeyUp={event => {
              if (event.key !== ' ' && event.key !== 'Enter') return
              event.preventDefault()
              finishHold('keyboard')
            }}>
            <strong>{holding ? t('Balancea y suelta', 'Swing and release') : t('Mantén para sujetar la bola', 'Hold to grip the ball')}</strong>
            {large && <small>{!bowlingTurn?t('Espera a tu turno','Wait for your turn'):notice||(!metric.ready?t('Calibrando…','Calibrating…'):t('Suelta el botón al lanzar','Release the button to roll'))}</small>}
          </button>)
  useEffect(()=>setSettingsOpen(false),[inGame,sport])
  const compact = inGame && !settingsOpen && !pairing
  if(inGame&&sport==='bowling'&&motion.active&&!settingsOpen&&state.status==='playing'&&!pairing)
    return <main className="ctrl-bowl-full" aria-label={t('Mando de bolos','Bowling controller')}>
      <div className="ctrl-bowl-top">
        <header><span>{bowlingTurn?t('Tu turno','Your turn'):t('Espera a tu turno','Wait for your turn')}</span>
          <button type="button" className="ctrl-bowl-settings" aria-label={t('Ajustes del mando','Controller settings')}
            onClick={()=>{cancelHold();setSettingsOpen(true)}}><Settings size={19}/></button>
        </header>
        <BowlingAim lang={lang} disabled={!bowlingTurn||holding} onAdjust={action=>{link.sendAction(action)}}/>
      </div>
      {gripButton(true)}
    </main>
  return <main className={'ctrl-screen' + (inGame ? ' ctrl-playing' : '') + (compact ? ' ctrl-compact' : '')}>
    <div className="ctrl-wrap">
      <header className="ctrl-header">
        <button type="button" className="ctrl-back" onClick={onExit}><ArrowLeft size={17}/>{t('Volver', 'Back')}</button>
        {inGame && <button type="button" className="ctrl-bowl-settings" aria-expanded={settingsOpen}
          aria-label={settingsOpen?t('Cerrar ajustes','Close settings'):t('Ajustes del mando','Controller settings')}
          onClick={()=>{cancelHold();setSettingsOpen(!settingsOpen);window.scrollTo(0,0)}}><Settings size={19}/></button>}
        <span className="ctrl-wordmark"><Gamepad2 size={19}/>{inGame?sportLabel:'MotionSport'}</span>
      </header>
      {compact && !motion.active && !touchReady && <div className="ctrl-row">
        <button type="button" className="ctrl-solid" disabled={motion.access==='pending'} onClick={sensorMode}>{t('Activar sensores','Enable sensors')}</button>
        <button type="button" className="ctrl-outline" onClick={touchMode}>{t('Solo táctil','Touch only')}</button>
      </div>}
      {compact && motion.active && <small className="ctrl-ready">{metric.ready?t('Calibrado','Calibrated'):t('Calibrando · deja el móvil plano','Calibrating · lay phone flat')}</small>}
      {swordPlaying && <div className="ctrl-volleyball-input">
        <button className="ctrl-volleyball-jump" type="button" aria-pressed={blocking}
          onPointerDown={e=>{
            if(!e.isPrimary || e.button!==0 || guard.current!==null)return
            e.preventDefault()
            e.currentTarget.setPointerCapture(e.pointerId)
            sendGuard(true)
            guard.current=window.setInterval(()=>sendGuard(true),160)
            setBlocking(true)
          }}
          onPointerUp={releaseGuard} onLostPointerCapture={releaseGuard}
          onPointerCancel={releaseGuard} onContextMenu={e=>e.preventDefault()}>
          {blocking?t('EN GUARDIA','GUARDING'):t('BLOQUEAR','BLOCK')}
        </button>
        <small>{prefs.hand==='left'?t('Pantalla hacia tu derecha','Screen facing right'):t('Pantalla hacia tu izquierda','Screen facing left')} · {t('Mantén y cruza la hoja','Hold and cross the blade')}</small>
      </div>}
      {volleyballPlaying && <div className="ctrl-volleyball-input">
        <button type="button" className="ctrl-volleyball-jump" ref={volleyballButton}
          onPointerDown={event => {
            if (!event.isPrimary || event.button !== 0) return
            event.preventDefault()
            perform({ kind: 'jump', power: 0, aim: 0, spin: 0 })
          }}
          onKeyDown={event => {
            if (event.key !== ' ' && event.key !== 'Enter') return
            event.preventDefault()
            if (!event.repeat) perform({ kind: 'jump', power: 0, aim: 0, spin: 0 })
          }}
          onClick={event => {
            // A touch release can dispatch a PointerEvent click with detail zero.
            if (event.detail === 0 && !(event.nativeEvent as PointerEvent).pointerType)
              perform({ kind: 'jump', power: 0, aim: 0, spin: 0 })
          }}
          onContextMenu={event => event.preventDefault()}>{t('SALTAR', 'JUMP')}</button>
        {!tracked && <button className="ctrl-solid" type="button" onClick={()=>sendTouch('spike')}>{actionName('spike',lang)}</button>}
      </div>}
      {!compact && <>
      <section className="ctrl-intro">
        <div className={'ctrl-chip' + (connected ? ' is-live' : '')}><i/>{statuses[state.state]}</div>
        <h1>{t('Tu mando', 'Your controller')}</h1>
        <p>{t('Conecta tu teléfono a la consola y juega con el movimiento de tu mano.', 'Connect your phone to the console and play with a flick of your wrist.')}</p>
      </section>
      <section className="ctrl-connect">
        <div className="ctrl-connection-title"><span className="ctrl-dark-icon"><Radio size={25}/></span>
          <div><small>{t('CONEXIÓN LOCAL', 'LOCAL CONNECTION')}</small><h2>{connected ? playerName : t('Vincular consola', 'Pair with console')}</h2></div>
        </div>
        <p>{connected ? (gameStatus || t('Espera a que la consola inicie la partida.', 'Waiting for the console to start the game.')) :
          state.reason === 'kicked' ? t('La consola ha retirado este mando de la sala.', 'The console removed this controller from the room.') :
          state.state === 'recovering' ? t('El mando intenta restablecer el enlace con la consola.', 'The controller is restoring its link to the console.') :
          t('En la misma red wifi, escanea la invitación que aparece en la consola.', 'On the same Wi-Fi, scan the invitation displayed on the console.')}</p>
        {connected ? <div className="ctrl-live-metrics"><span><Wifi size={16}/> {state.rtt === null ? '—' : state.rtt + ' ms'} RTT</span><span>{t('Pérdida', 'Loss')} {state.rtt === null ? '—' : state.loss + '%'}</span></div> :
          <button type="button" className="ctrl-primary" disabled={state.state === 'recovering'} onClick={() => { setPairing(true); setNotice('') }}><ScanLine size={18}/>{t('Vincular mando', 'Pair controller')}<ArrowUpRight size={17}/></button>}
      </section>
      {inGame && sport === 'volleyball' && !state.poseSupported && <p className="ctrl-warning" role="status">{t('Actualiza MotionSport en la consola para activar el voleibol por movimiento.', 'Update MotionSport on the console for motion volleyball.')}</p>}
      {!dancing && inGame && sport === 'tennis' && !state.poseSupported && <p className="ctrl-warning" role="status">{t('Esta consola usa una versión anterior. Actualiza MotionSport en la tablet y vuelve a vincular el mando para mover la raqueta.', 'This console uses an older version. Update MotionSport on the tablet and pair again to move the racket.')}</p>}
      {!dancing && inGame && sport === 'tennis' && state.poseSupported && !motion.active && !touchReady && <p className="ctrl-warning" role="status">{t('Pulsa Activar sensores para mover la raqueta en tiempo real.', 'Enable sensors to move the racket in real time.')}</p>}
      {lowBattery && <p className="ctrl-warning"><BatteryLow size={17}/>{batteryLabel}</p>}
      {!inGame&&<button type="button" className="ctrl-outline ctrl-character-link" onClick={()=>setStudio(true)}>
        <AvatarPortrait character={character} name={playerName}/>
        <span className="ctrl-character-label"><strong>{t('Mi personaje','My character')}</strong><small>{playerName}</small></span>
        <ArrowUpRight size={17} aria-hidden="true"/>
      </button>}
      {studio&&!inGame&&<Suspense fallback={<p role="status">{t('Abriendo editor…','Opening editor…')}</p>}>
        <CharacterStudio lang={lang} library={library} current={{name:playerName,hand:prefs.hand,character}}
          commit={commitCharacter} automatic={playAssigned} close={()=>setStudio(false)}/>
      </Suspense>}
      <Panel key={inGame ? 'profile-playing' : 'profile-room'} icon={<UserRound/>} title={t('Perfil de jugador', 'Player profile')} expanded={!inGame}>
        <label className="ctrl-field"><span>{t('Alias', 'Nickname')}</span><input maxLength={24} placeholder={t('Jugador', 'Player')} value={prefs.name} onChange={e => update('name', e.target.value)} autoComplete="off" /></label>
        <label className="ctrl-field"><span>{sport === 'volleyball' ? t('Personaje de voleibol', 'Volleyball character') : sport==='bowling' ? t('Personaje de bolos','Bowling character') : t('Personaje de tenis', 'Tennis character')}</span>
          <select value={avatar} onChange={event => update('avatar', event.target.value === 'woman' ? 'woman' : 'man')}>
            <option value="man">{t('Hombre', 'Man')}</option>
            <option value="woman">{t('Mujer', 'Woman')}</option>
          </select>
        </label>
        <fieldset className="ctrl-colors"><legend>{t('Color', 'Color')}</legend>{palette.map(([hex, esName, enName]) => <button key={hex} type="button" style={{ backgroundColor: hex }} aria-label={t(esName, enName)} title={t(esName, enName)} aria-pressed={prefs.color === hex} onClick={() => update('color', hex)}>{prefs.color === hex && <Check size={17}/>}</button>)}</fieldset>
      </Panel>
      <Panel icon={<Crosshair/>} title={t('Movimiento y calibración', 'Motion & calibration')} expanded>
        <p>{t('Sujeta el teléfono con firmeza, deja espacio a tu alrededor y usa movimientos cortos.', 'Hold the phone securely, clear the space around you and use short movements.')}</p>
        {continuous && <figure><svg viewBox="0 0 220 84" width="220" height="84" aria-hidden="true"><rect x="76" y="2" width="68" height="31" rx="3" fill="none" stroke="currentColor" strokeWidth="3"/><path d="M110 52V38m-5 5 5-5 5 5" fill="none" stroke="currentColor" strokeWidth="3"/><path d="M96 54h28l9 23H87z" fill="#47bca1" stroke="currentColor" strokeWidth="2"/></svg><figcaption>{t('Para calibrar, coloca el móvil horizontal, pantalla hacia el techo y extremo superior hacia la consola. Mantén esa postura un segundo.', 'To calibrate, lay the phone flat, screen up, with its top pointing toward the console. Hold still for a second.')}</figcaption></figure>}
        {tracked && motion.source === 'missing' && metric.hz === 0 && <p>{t('El seguimiento necesita giroscopio u orientación del navegador. Si no aparecen lecturas, elige Solo táctil.', 'Tracking needs a gyroscope or browser orientation readings. If readings do not appear, choose Touch only.')}</p>}
        {motion.active && <div className="ctrl-calibration"><span><i className={metric.ready ? 'ready' : ''}/>{metric.ready ? t('Calibrado', 'Calibrated') : t('Quédate quieto un momento', 'Hold still for a moment')}</span><progress max="1" value={metric.progress}/></div>}
        {motion.access === 'denied' && <p role="status">{t('Permiso denegado. Revisa los permisos del navegador o usa el control táctil.', 'Permission denied. Check your browser permissions or use touch controls.')}</p>}
        {motion.access === 'unavailable' && <p role="status">{t('Este navegador necesita sensores compatibles y HTTPS. Puedes jugar con los botones.', 'This browser needs compatible sensors and HTTPS. You can play with the buttons.')}</p>}
        {motion.access === 'silent' && <p role="status">{t('El navegador no está enviando lecturas. Revisa los permisos o usa el control táctil.', 'The browser is not sending readings. Check permissions or use touch controls.')}</p>}
        <div className="ctrl-row">
          {motion.active ? <button className="ctrl-outline" type="button" onClick={calibrate}><RefreshCcw size={15}/>{t('Recalibrar', 'Recalibrate')}</button> :
            <button type="button" className="ctrl-solid" disabled={motion.access === 'pending'} onClick={sensorMode}><Smartphone size={16}/>{motion.access === 'pending' ? t('Permitiendo…', 'Requesting…') : t('Activar sensores', 'Enable sensors')}</button>}
          <button type="button" aria-pressed={touchReady} className="ctrl-outline" onClick={touchMode}>{touchReady ? <Check size={15}/> : <Hand size={15}/>} {t('Solo táctil', 'Touch only')}</button>
        </div>
      </Panel>
      </>}
      <section className="ctrl-controls">
        <header><span className="ctrl-game-icon"><Gamepad2 size={22}/></span><div><small>{inGame ? t('EN PARTIDA', 'IN GAME') : t('PRUEBA LOCAL', 'LOCAL PRACTICE')}</small><h2>{sportLabel}</h2></div></header>
        {inGame ? <p>{t('Mira la tablet para seguir tu turno y el marcador.', 'Watch the tablet for your turn and the score.')}</p> : <label className="ctrl-field"><span>{t('Probar controles de', 'Try controls for')}</span><select value={practiceSport} onChange={e => setPracticeSport(e.target.value as SportId)}>{Object.entries(sportNames).filter(([id])=>["tennis","bowling","baseball","volleyball","boxing","golf","pingpong"].includes(id)).map(([id, names]) => <option key={id} value={id}>{names[es ? 0 : 1]}</option>)}</select></label>}
        {sport==='golf'&&<p>{t('Cambiar palo elige el siguiente. Pulsa Preparar antes del swing real y lleva el móvil atrás y adelante. Sin preparar, practica. Driver, Hierro y Putt golpean al tocar.','Cycle clubs, then arm before swinging back and through. Unarmed swings are practice. Driver, Iron and Putt hit on tap.')}</p>}
        {sport === 'boxing' && motion.active && <p>{t('Tras calibrar en plano, levanta la guardia con el borde de los dedos hacia el rival. Usa golpes cortos. Sin cámara, usa los botones para la segunda mano, la guardia y las esquivas.','After flat calibration, raise your guard with the finger edge facing your rival. Use short punches. Without a camera, use buttons for the other glove, guard and slips.')}</p>}
        {sport === 'bowling' && <BowlingAim lang={lang} disabled={!inGame||!bowlingTurn||holding} onAdjust={action=>{ if(inGame) link.sendAction(action) }}/>}
        {sport === 'bowling' && !bowlingTurn && <p role="status">{t('Espera a tu turno en la pista.', 'Wait for your turn on the lane.')}</p>}
        {sport === 'baseball' && inGame && <p role="status">
          {state.baseballRole === 'batter' ? t('Bateador · sigue el lanzamiento.', 'Batter · track the pitch.')
            : state.baseballRole === 'pitcher' ? t('Lanzador · baja el móvil para lanzar.', 'Pitcher · move the phone down to pitch.')
            : t('Espera a que te asignen el rol de bateador o lanzador.', 'Wait for your batter or pitcher role.')}
        </p>}
        {baseballPitcher && <div className="ctrl-pitch">
          {tracked ? <p>{t('Baja el móvil para lanzar al centro. La intensidad determina la velocidad.', 'Move the phone down to pitch down the middle. Swing harder for more speed.')}</p>
            : <button className="ctrl-solid" type="button" onClick={() => {
              setTouchReady(true)
              perform({ kind: 'pitch', power, aim:0, spin:0 })
            }}>{actionName('pitch', lang)}</button>}
        </div>}
        {sport === 'bowling' && motion.active && <div className="ctrl-bowling">
          {gripButton(false)}
          <p>{t('Mantén pulsado, balancea el móvil suavemente y suelta solo el botón. El giro de muñeca da efecto a la bola.', 'Hold the button, swing the phone gently and release only the button. A wrist turn adds spin.')}</p>
        </div>}
        {tracked && sport === 'volleyball' && <div className="ctrl-bowling">
          <p>{t('En recepción, eleva el móvil para tocar el balón desde el suelo. Para colocar, empuja al llegar el balón. Inclina la pantalla hacia donde quieras enviarlo.', 'When receiving, lift the phone to bump the ball from the ground. To set, push as the ball arrives. Tilt the screen where you want the ball to go.')}</p>
          <p>{t('Pulsa SALTAR para atacar o bloquear con los pies en el suelo. Para rematar, orienta la pantalla hacia la consola. Roza la parte superior del balón hacia delante para darle efecto liftado.', 'Press JUMP to attack or block while keeping your feet on the floor. Face the screen towards the console to spike. Brush forward across the top of the ball to add topspin.')}</p>
          <p>{t('Para sacar de abajo, balancea hacia delante. Para sacar en salto, pulsa SALTAR, prepara el móvil arriba y atrás durante el lanzamiento y acelera hacia delante cuando el balón esté alto.', 'Swing forward for an underhand serve. For a jump serve, press JUMP, bring the phone up and back during the toss, then swing forward while the ball is high.')}</p>
        </div>}
        {!dancing && tracked && sport === 'tennis' && <div className="ctrl-bowling">
          <p>{t('Para sacar, prepara la raqueta alta por detrás de la cabeza, lanza la pelota y extiende el brazo hacia arriba y delante. Al recibir, prepara la raqueta por el lado que vas a usar y acompaña la pelota hacia donde quieras enviarla.', 'To serve, prepare the racket high behind your head, toss and reach up and forward. On a return, prepare the racket on your chosen side and swing through the ball toward your target.')}</p>
          {inGame && <button className="ctrl-solid" type="button" disabled={!metric.ready || motion.access !== 'listening' || state.status === 'paused'}
            onClick={() => perform({ kind: 'toss', power: 0, aim: 0, spin: 0 })}>{t('Lanzar la pelota', 'Toss ball')}</button>}
          <details>
            <summary>{t('Cómo dirigir los golpes', 'How to place your shots')}</summary>
            <p>{t('Para ir paralelo, orienta las cuerdas a lo largo de la línea. Para cruzar, gíralas hacia la otra esquina. Contactar más delante o más cerca del cuerpo también cambia el ángulo.', 'For a down-the-line shot, face the strings along the sideline. For crosscourt, turn them toward the far corner. Meeting the ball farther in front or closer to your body also changes the angle.')}</p>
            <p>{t('Cepilla hacia arriba para liftar y hacia abajo para cortar. Con la cara abierta, eleva la mano para un globo defensivo o empuja también hacia delante para un globo ofensivo.', 'Brush up for topspin or down for slice. With an open face, lift for a defensive lob or add forward drive for an attacking lob.')}</p>
            <p>{t('Antes del bote, acorta el gesto para volear. Amortigua con la cara abierta para una dejada. Para rematar una pelota alta, mueve la raqueta hacia delante y abajo.', 'Before the bounce, use a short stroke to volley. Cushion with an open face for a drop shot. To smash a high ball, swing forward and down.')}</p>
          </details>
        </div>}
        {actionButtons.length > 0 && <div className="ctrl-actions">{actionButtons.map((kind, i) => <button key={kind} className={i === 0 ? 'primary-action' : ''} type="button" disabled={(inGame&&state.status==='paused')||(sport==='bowling'&&!bowlingTurn)} onClick={() => sendTouch(kind)}>{i === 0 && <Zap size={18}/>} {actionName(kind, lang)}</button>)}</div>}
        <div className="ctrl-action-log" role="status" key={last?.time ?? 0}><Activity size={17}/>{last ? [actionName(last.action.kind, lang), ...(['toss','jump'].includes(last.action.kind) ? [] : [Math.round(last.action.power * 100) + '%']), last.sent ? t('Enviado', 'Sent') : t('Local', 'Local')].join(' · ') : dancing?t('Apunta el extremo superior del teléfono en la dirección del brazo.','Point the top of your phone along your arm.'):tracked && sport==='sword' ? t('El extremo superior apunta a la punta de la espada.', 'The top edge points to the blade tip.') : tracked && sport==='pingpong' ? t('Saca con un gesto corto. Tras el bote, inclina la pala y roza hacia arriba o abajo para dar efecto.', 'Serve with a short stroke. After the bounce, tilt the paddle and brush up or down for spin.') : tracked && sport==='baseball' ? t('El móvil sigue el movimiento del bate o de la mano de lanzamiento.', 'The phone tracks your bat or pitching hand.') : tracked && sport!=='boxing' && sport!=='golf' && sport!=='bowling' ? sport === 'volleyball' ? t('Las manos siguen la orientación del móvil.', 'The hands follow phone orientation.') : t('La raqueta sigue la orientación del móvil al calibrarse.', 'The racket follows phone orientation after calibration.') : t('Acciona un botón o realiza un gesto.', 'Press a button or perform a gesture.')}</div>
        {!dancing && !tracked && (!inGame || sport!=='baseball' || !!state.baseballRole) && <Panel icon={<SlidersHorizontal/>} title={t('Ajustes de golpe', 'Shot controls')}>
          <Range label={t('Potencia táctil', 'Touch power')} value={power} min={.1} max={1} show={Math.round(power * 100) + '%'} change={setPower}/>
          {!baseballPitcher && <Range label={t('Dirección táctil', 'Touch direction')} value={aim} min={-1} max={1} show={aim.toFixed(2)} change={setAim}/>}
          {!baseballPitcher && sport!=='boxing' && sport!=='sword' && <Range label={t('Efecto táctil', 'Touch spin')} value={spin} min={-1} max={1} show={spin.toFixed(2)} change={setSpin}/>}
          {sport!=='baseball' && sport!=='sword' && <label className="ctrl-field"><span>{t('Acción al mover el mando', 'Action on gesture')}</span><select value={effectiveOverride ?? ''} onChange={e => setOverride(e.target.value)}><option value="">{t('Reconocer gesto', 'Recognize gesture')}</option>{sportActions[sport].filter(id => id !== 'club').map(id => <option key={id} value={id}>{actionName(id, lang)}</option>)}</select></label>}
        </Panel>}
      </section>
      <div hidden={compact} className="ctrl-options">
      <Panel icon={<Activity/>} title={t('Diagnóstico y sensibilidad', 'Diagnostics & sensitivity')}>
        <div className="ctrl-data"><div><b>{metric.acceleration.toFixed(1)}</b><span>m/s²</span></div><div><b>{Math.round(metric.rotation)}</b><span>°/s</span></div><div><b>{Math.round(metric.tilt)}°</b><span>{t('Inclinación', 'Tilt')}</span></div><div><b>{Math.round(metric.hz)}</b><span>Hz</span></div></div>
        <div className="ctrl-trace" role="img" aria-label={t('Intensidad de las últimas lecturas', 'Recent motion intensity')}>
          {motion.points.length > 0 ? motion.points.map((value, i) => <i key={i} style={{ height: Math.max(2, Math.min(100, value * 4)) + '%' }}/>) : <span>{t('Activa los sensores para ver las lecturas.', 'Enable sensors to see readings.')}</span>}
        </div>
        {tracked && <button type="button" className="ctrl-solid" onClick={motion.toggleLog}>
          {motion.logging?t('Guardar registro local (máx. 3600 muestras)','Save local log (up to 3600 samples)'):t('Registrar sensores originales y normalizados','Log raw and normalized sensors')}
        </button>}
        {tracked && motion.pose && <div className="ctrl-pose-data">
          <p>{motion.source === 'gyro' ? t('Seguimiento con giroscopio', 'Gyroscope tracking') : t('Seguimiento por orientación del navegador', 'Browser attitude tracking')}</p>
          <div>{t('Orientación relativa', 'Relative orientation')} (x, y, z, w) · {[motion.pose.q.x, motion.pose.q.y, motion.pose.q.z, motion.pose.q.w].map(x => x.toFixed(2)).join(' / ')}</div>
          <div>{t('Aceleración', 'Acceleration')} (x, y, z) · {Object.values(motion.pose.acceleration).map(x => x.toFixed(1)).join(' / ')} m/s²</div>
          <div>{t('Velocidad angular', 'Angular velocity')} (x, y, z) · {Object.values(motion.pose.omega).map(x => x.toFixed(1)).join(' / ')} rad/s</div>
        </div>}
        {!continuous && <Range label={t('Sensibilidad', 'Sensitivity')} value={prefs.sensitivity} min={.6} max={1.6} show={prefs.sensitivity.toFixed(2) + '×'} change={n => update('sensitivity', n)}/>}
        <div className="ctrl-handed"><b>{t('Mano', 'Hand')}</b><div>{(['left', 'right'] as const).map(h => <button key={h} type="button" aria-pressed={prefs.hand === h} onClick={() => update('hand', h)}>{h === 'left' ? t('Izquierda', 'Left') : t('Derecha', 'Right')}</button>)}</div></div>
        {(sport==='volleyball'||'vibrate' in navigator) && <label className="ctrl-check"><input type="checkbox" checked={prefs.vibration} onChange={e => update('vibration', e.target.checked)}/>{
          sport==='volleyball' ? t('Respuesta al contacto (vibración o destello)', 'Contact feedback (vibration or flash)') :
            sport==='baseball' ? t('Vibrar al batear la pelota', 'Vibrate on bat contact') :
            t('Vibrar al ejecutar una acción', 'Vibrate on action')}</label>}
        <p className="ctrl-help"><CircleHelp size={15}/>{t('La dirección es relativa a la postura de calibración. El mando mide impulsos y giros.', 'Direction is relative to the calibration pose. The controller measures acceleration and rotation.')}</p>
      </Panel>
      {connected && <button className="ctrl-disconnect" type="button" onClick={() => { link.close(); setNotice(t('Has salido de la sala.', 'You left the room.')) }}><Link2 size={16}/>{t('Desvincular mando', 'Disconnect controller')}</button>}
      </div>
      {notice && <p role="status" className="ctrl-help">{notice}</p>}
    </div>
    {pairing && <ClientPairing lang={lang} link={link} onClose={() => setPairing(false)}/>}
  </main>
}
