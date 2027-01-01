import { StartSignal, useMatchGate } from '../ui/MatchGate'
import { useEffect, useRef, useState, type CSSProperties } from 'react'
import { ArrowLeft, Music2, Pause, Maximize, Play, Radio, Volume2 } from 'lucide-react'
import type { Lang, Player } from '../core/types'
import type { HostRoom, PeerInfo } from '../net/host'
import { characterCatalog as cast } from '../characters/catalog'
import { AvatarPortrait } from '../ui/AvatarPortrait'
import { useBodyCamera } from '../ui/BodyCamera'
import { songs, chart, duration, url, type Song, type Mode } from './chart'
import { Judge, readBody } from './judge'
import { best, history, ranking, save, type Result } from './history'
import { stage } from './stage'
import { hook, accents, names as guides, type Frame } from './capture'
import { Backdrop } from './Backdrop'
import './dance.css'

type Props = {
  lang: Lang
  profile: Player
  room: HostRoom
  peers: PeerInfo[]
  camera: boolean
  exit: () => void
  pair: () => void
}
type Setup = {
  roles: number[]
  size: number
  players: Player[]
  song: Song
  mode: Mode
  level: number
  audio: HTMLAudioElement
}
const colors = ['#dfff59', '#54e7ff', '#ff9bcf', '#ffb651']
const levels = (es: boolean) =>
  es ? ['Fácil', 'Normal', 'Difícil', 'Experto'] : ['Easy', 'Normal', 'Hard', 'Expert']
const modes = (es: boolean) => ({
  hybrid: es ? 'Cámara + móvil' : 'Camera + phone',
  camera: es ? 'Solo cámara' : 'Camera only',
  phone: es ? 'Solo móvil' : 'Phone only',
})
const theme = (s: Song) =>
  ({ '--ink': s.stage[0], '--neon': s.stage[1], '--gold': s.stage[2] }) as CSSProperties
const time = (t: number) => Math.floor(t / 60) + ':' + String(Math.floor(t % 60)).padStart(2, '0')
function Cover({ song }: { song: Song }) {
  return (
    <div className={'disc ' + song.id} style={theme(song)}>
      <svg viewBox="0 0 300 150" aria-hidden="true">
        {Array.from({ length: 13 }, (_, i) =>
          song.id === 'lagoon' ? (
            <path key={i} d={`M-8 ${55 + i * 7} Q76 ${-40 + i * 6} 150 ${60 + i * 6} T310 ${40 + i * 7}`} />
          ) : song.id === 'metro' ? (
            <rect
              key={i}
              x={12 + i * 9}
              y={-40 + i * 8}
              width={276 - i * 18}
              height={230 - i * 16}
              rx="17"
              transform={`rotate(${i * 5 - 24} 150 75)`}
            />
          ) : (
            <ellipse key={i} cx="150" cy="75" rx="116" ry="33" transform={`rotate(${i * 14} 150 75)`} />
          ),
        )}
      </svg>
      <strong>{song.title}</strong>
    </div>
  )
}
export function DanceHistory({ lang }: { lang: Lang }) {
  const rounds = history(),
    es = lang === 'es'
  return rounds.length ? (
    <details className="dance-history">
      <summary>
        ♫ {es ? 'Baile' : 'Dance'} · {rounds.length}
      </summary>
      {rounds.map((r) => (
        <p key={r.at}>
          <b>{r.title}</b> · {levels(es)[r.level]} · {modes(es)[r.mode]} ·{' '}
          {new Date(r.at).toLocaleDateString()}
          {r.results.map((a, i) => (
            <span key={i}>
              <br />
              {a.name} · {a.points} · {a.accuracy}% · {a.stars} ★ · {a.perfect} PERFECT
            </span>
          ))}
        </p>
      ))}
    </details>
  ) : null
}
export default function Dance(props: Props) {
  const { lang, profile, room, peers, camera, exit, pair } = props
  const es = lang === 'es'
  const [song, choose] = useState(songs[0]),
    [level, setLevel] = useState(0)
  const [assign, setAssign] = useState([-1, -1, -1, -1])
  const [limit, setLimit] = useState(4)
  const size = Math.min(limit, song.roles.length)
  const roles = assign.map((r, i) => (r < 0 ? i : r) % size)
  const [selection, select] = useState<Mode>()
  const [count, setCount] = useState(1),
    [filter, setFilter] = useState(-1),
    [sort, order] = useState('bpm')
  const [chosen, setChosen] = useState<number[]>([-1, -1, -1, -1])
  const [names, rename] = useState<string[]>([])
  const [session, start] = useState<Setup>()
  const [playing, preview] = useState(''),
    player = useRef<HTMLAudioElement | null>(null)
  const [problem, warn] = useState('')
  const remotes = peers.filter((p) => p.connected).slice(0, 4)
  const mode = selection ?? (remotes.length ? (camera ? 'hybrid' : 'phone') : 'camera')
  const namesOf = levels(es)
  const players: Player[] = (
    mode === 'camera' ? Array.from({ length: count }, (_, i) => (i ? cast[i] : profile)) : remotes
  ).map((p, i) => ({
    id: p.id,
    name: names[i]?.trim() || p.name,
    color: colors[i],
    character: cast[chosen[i]]?.character ?? p.character ?? cast[i].character,
  }))
  const ready = mode === 'camera' || (remotes.length > 0 && remotes.every((r) => r.calibrated))
  function stop() {
    player.current?.pause()
    preview('')
  }
  useEffect(() => () => player.current?.pause(), [])
  const fail = () =>
    warn(es ? 'No se pudo reproducir el audio. Vuelve a intentarlo.' : 'Audio unavailable. Please try again.')
  function launch() {
    stop()
    warn('')
    const audio = new Audio(url(song))
    player.current = audio
    // Unlock playback inside the start gesture before waiting for calibration.
    audio.play().catch((e) => {
      if (e.name !== 'AbortError') fail()
    })
    audio.pause()
    audio.currentTime = 0
    start({ roles, size, song, level, players, mode, audio })
  }
  if (session)
    return (
      <Show
        config={session}
        lang={lang}
        room={room}
        leave={() => {
          stop()
          start(undefined)
        }}
      />
    )
  const catalog = songs
    .filter((s) => filter < 0 || s.difficulty === filter)
    .sort((a, b) =>
      sort === 'title'
        ? a.title.localeCompare(b.title)
        : sort === 'time'
          ? duration(a) - duration(b)
          : a.bpm - b.bpm,
    )
  return (
    <main className="dance lobby" style={theme(song)}>
      <header>
        <button onClick={exit}>
          <ArrowLeft /> {es ? 'Deportes' : 'Sports'}
        </button>
        <h1>{es ? 'Baile' : 'Dance'}</h1>
        <button
          onClick={() => {
            stop()
            pair()
          }}
        >
          <Radio /> {es ? 'Mandos' : 'Phones'} · {remotes.length}
        </button>
      </header>
      <div className="d-filters">
        <b>MotionSport / Studio</b>
        <select
          aria-label={es ? 'Filtrar' : 'Filter'}
          value={filter}
          onChange={(e) => {
            stop()
            const f = +e.target.value
            setFilter(f)
            if (f >= 0) {
              choose(songs.find((s) => s.difficulty === f)!)
              setLevel(f)
            }
          }}
        >
          <option value={-1}>{es ? 'Todas' : 'All tracks'}</option>
          {songs.map((s) => (
            <option key={s.id} value={s.difficulty}>
              {namesOf[s.difficulty]}
            </option>
          ))}
        </select>
        <select aria-label={es ? 'Ordenar' : 'Sort'} value={sort} onChange={(e) => order(e.target.value)}>
          <option value="bpm">BPM ↑</option>
          <option value="title">A–Z</option>
          <option value="time">{es ? 'Duración' : 'Duration'}</option>
        </select>
      </div>
      <section className="tracks">
        {catalog.map((s) => (
          <article key={s.id} className={s === song ? 'selected' : ''}>
            <button
              aria-pressed={s === song}
              onClick={() => {
                stop()
                choose(s)
                setLevel(s.difficulty)
              }}
            >
              <Cover song={s} />
              <div>
                {s.artist} · {time(duration(s))} · {s.bpm} BPM
                <br />
                {namesOf[s.difficulty]} · {s.roles.length} {es ? 'en escena' : 'on stage'} · 1–4{' '}
                {es ? 'jugadores' : 'players'}
              </div>
            </button>
            <footer>
              <span>
                ★ {es ? 'Récord' : 'Best'} · {best(s.id, mode, level, players[0]?.name ?? profile.name)}
              </span>
              <button
                onClick={() => {
                  stop()
                  if (playing === s.id) return
                  const a = new Audio(url(s))
                  player.current = a
                  a.currentTime = 20
                  preview(s.id)
                  a.ontimeupdate = () => {
                    if (player.current === a && a.currentTime >= 32) stop()
                  }
                  a.play().catch(() => {
                    if (player.current === a) {
                      stop()
                      fail()
                    }
                  })
                }}
              >
                {playing === s.id ? <Pause /> : <Volume2 />} 12 s
              </button>
            </footer>
          </article>
        ))}
      </section>
      <section className="d-options">
        <label>
          {es ? 'Seguimiento' : 'Tracking'}
          <select value={mode} onChange={(e) => select(e.target.value as Mode)}>
            {Object.entries(modes(es)).map(([id, m]) => (
              <option key={id} value={id}>
                {m}
              </option>
            ))}
          </select>
        </label>
        <label>
          {es ? 'Dificultad' : 'Difficulty'}
          <select value={level} onChange={(e) => setLevel(+e.target.value)}>
            {namesOf.map((d, i) => (
              <option key={i} value={i}>
                {d}
              </option>
            ))}
          </select>
        </label>
        {mode === 'camera' && (
          <label>
            {es ? 'Jugadores' : 'Players'}
            <select value={count} onChange={(e) => setCount(+e.target.value)}>
              {[1, 2, 3, 4].map((i) => (
                <option key={i}>{i}</option>
              ))}
            </select>
          </label>
        )}
        <button className="d-go" disabled={!ready} onClick={launch}>
          <Play />
          {es ? 'Bailar' : 'Dance'} · {song.title}
        </button>
      </section>
      {song.roles.length > 1 && (
        <label>
          {es ? 'Bailarines en escena ' : 'Performers '}
          <select value={size} onChange={(e) => setLimit(+e.target.value)}>
            {song.roles.map((_, j) => (
              <option key={j} value={j + 1}>
                {j + 1}
              </option>
            ))}
          </select>
        </label>
      )}
      <div className="d-roster">
        {players.map((p, i) => (
          <div key={i} style={{ borderColor: p.color }}>
            <AvatarPortrait {...p} />
            <input
              aria-label={'P' + (i + 1)}
              maxLength={20}
              value={names[i] ?? p.name}
              onChange={(e) => {
                const a = names.slice()
                a[i] = e.target.value
                rename(a)
              }}
            />
            <select
              aria-label={(es ? 'Personaje ' : 'Character ') + (i + 1)}
              value={chosen[i]}
              onChange={(e) => setChosen(chosen.map((c, j) => (i === j ? +e.target.value : c)))}
            >
              <option value="-1">{es ? 'Mi perfil' : 'My profile'}</option>
              {cast.map((c, k) => (
                <option value={k} key={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
            <select
              aria-label={(es ? 'Guía ' : 'Coach ') + (i + 1)}
              value={roles[i]}
              style={{ color: accents[song.roles[roles[i]]] }}
              onChange={(e) => setAssign(assign.map((r, j) => (i === j ? +e.target.value : r)))}
            >
              {song.roles.slice(0, size).map((id, j) => (
                <option key={id} value={j}>
                  {j + 1} · {guides[id]}
                </option>
              ))}
            </select>
          </div>
        ))}
      </div>
      <p>
        {!ready
          ? es
            ? 'Vincula y calibra un móvil por jugador desde Mandos.'
            : 'Pair and calibrate one phone per player.'
          : es
            ? 'Imita al guía como en un espejo. Deja espacio para moverte.'
            : 'Mirror the coach. Leave space to move.'}
      </p>
      {mode !== 'phone' && (
        <small>
          {es
            ? 'Al pulsar Bailar se solicitará la cámara. Procesamiento local, sin grabar.'
            : 'Dance requests camera access. Local processing, no recording.'}
        </small>
      )}
      {mode !== 'camera' && (
        <p>
          {es
            ? 'Sujeta el móvil con firmeza y apunta su extremo superior en la dirección del brazo.'
            : 'Grip the phone securely with its top pointing along your arm.'}
        </p>
      )}
      {problem && <p role="alert">{problem}</p>}
    </main>
  )
}

function Icon({ f, prev }: { f: Frame; prev: Frame }) {
  const xy = (v: Frame['hip']) => [42 + 32 * (v.x - f.hip.x), 78 - v.y * 32].join(',')
  const walk = f.hip.x - prev.hip.x
  const angle = (a: Frame) => Math.atan2(a.across.z, a.across.x)
  const turn = Math.atan2(Math.sin(angle(f) - angle(prev)), Math.cos(angle(f) - angle(prev)))
  return (
    <svg
      viewBox="0 0 84 84"
      fill="none"
      stroke="currentColor"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <circle cx={42 + 32 * (f.head.x - f.hip.x)} cy={78 - f.head.y * 32} r="4.3" fill="currentColor" />
      <polyline strokeWidth="9" points={[f.hip, f.shoulder].map(xy).join(' ')} />
      {f.sides.map((s, i) => (
        <g key={i} strokeWidth="4.5">
          <polyline points={[f.shoulder, s.a, s.elbow, s.hand].map(xy).join(' ')} />
          <polyline points={[f.hip, s.joint, s.knee, s.ankle, s.toe].map(xy).join(' ')} />
          <circle cx={42 + 32 * (s.hand.x - f.hip.x)} cy={78 - s.hand.y * 32} r="2" stroke="var(--gold)" />
        </g>
      ))}
      {Math.abs(walk) > 0.09 && (
        <path
          strokeWidth="3"
          transform={walk < 0 ? 'translate(84) scale(-1 1)' : ''}
          d="M56 64h21l-5 -5m5 5l-5 5"
        />
      )}
      {Math.abs(turn) > 0.54 && (
        <path
          strokeWidth="3"
          stroke="var(--gold)"
          transform={turn > 0 ? 'translate(84) scale(-1 1)' : ''}
          d="M21 39Q35 55 65 39l-8 -2m8 2l-3 8"
        />
      )}
    </svg>
  )
}

function Show({
  config,
  room,
  lang,
  leave,
}: {
  config: Setup
  room: HostRoom
  lang: Lang
  leave: () => void
}) {
  const { players, song, level, mode, audio } = config
  const es = lang === 'es',
    beat = 60 / song.bpm
  const [tracks] = useState(() => Array.from({ length: config.size }, (_, i) => chart(song, level, i)))
  const moves = tracks[config.roles[0]]
  const [judges] = useState(() => players.map((_, i) => new Judge(tracks[config.roles[i]], mode, level)))
  const [results, finish] = useState<Result[]>(),
    [manual, pause] = useState(false)
  const [camera, enable] = useState(mode !== 'phone'),
    [failed, fail] = useState(false)
  const [timeNow, setTime] = useState(0),
    [details, inspect] = useState(false)
  const [flat, fallback] = useState(false)
  const [blocked, block] = useState(false)
  const [present, setPresent] = useState<boolean[]>([])
  const playing = useRef(false)
  const [record, capture] = useState(false)
  const samples = useRef<{ time: number; pose: (number | null)[] }[]>([])
  const screen = useRef<HTMLDivElement>(null),
    canvas = useRef<HTMLCanvasElement>(null)
  const rig = useRef<ReturnType<typeof stage> | null>(null)
  const unavailable = useRef(false)
  const resume = () => {
    block(false)
    pause(false)
  }
  const cam = useBodyCamera(
    config,
    lang,
    !!results,
    manual,
    details,
    camera,
    enable,
    () => {
      if (mode !== 'camera' || (camera && !unavailable.current)) resume()
    },
    () => {
      unavailable.current = true
      enable(false)
      fail(true)
      if (mode === 'camera') {
        audio.pause()
        pause(true)
      }
    },
    mode === 'camera',
  )
  useEffect(() => {
    if (camera) {
      unavailable.current = false
      fail(false)
    }
  }, [camera])
  const gate=useMatchGate(room,mode==='camera'?[]:players,cam.pending||(!camera&&mode==='camera'),true,manual,!!results)
  const {paused}=gate
  const body = cam.body
  const end = useRef(false)
  useEffect(() => {
    try {
      rig.current = stage(canvas.current!, song, tracks)
      rig.current.draw(0)
    } catch {
      fallback(true)
    }
    const off = room.onPose((id, pose) => {
      const i = players.findIndex((p) => p.id === id)
      if (i < 0 || mode === 'camera') return
      const now = performance.now()
      const delay = (room.getSnapshot().find((p) => p.id === id)?.rtt ?? 0) / 2
      const at = now - Math.min(95, delay)
      body.phone(i, pose, at)
      if (playing.current && !audio.paused && pose) {
        const { phone } = readBody(body, i, now, audio.currentTime)
        if (phone) judges[i].add('phone', phone)
      }
    })
    const hide = () => {
      if (document.hidden) {
        audio.pause()
        pause(true)
      }
    }
    document.addEventListener('visibilitychange', hide)
    return () => {
      off()
      document.removeEventListener('visibilitychange', hide)
      room.setGame(null, 'lobby')
      rig.current?.dispose()
      rig.current = null
    }
  }, [config, room, body])
  useEffect(() => {
    playing.current = !paused && !results
    if (results) {
      room.setGame(null, 'result')
      return
    }
    room.setGame(
      'dance',
      paused ? 'paused' : 'playing',
      mode === 'camera' ? [] : players.map((p) => p.id),
    )
    let cancelled=false,starting=!paused&&audio.paused
    if(paused)audio.pause()
    else if(starting)audio.play().then(()=>{starting=false}).catch(()=>{
      if(!cancelled){block(true);pause(true)}
    })
    let raf = 0,
      last = -1,
      previous = -1,
      status = -Infinity
    function tick(now: number) {
      if (end.current) return
      raf = requestAnimationFrame(tick)
      body.step(now)
      if (paused||starting) return
      if (audio.paused && !audio.ended) {
        pause(true)
        return
      }
      const t = audio.currentTime
      if (t === previous && !audio.ended) return
      previous = t
      rig.current?.draw(t, audio.ended)
      if (now - status > 350) {
        status = now
        setPresent(
          players.map((_, i) => {
            const tr = body.tracks.get(i)
            const seen = camera && tr && !tr.lost && !tr.locked && now - tr.at < 450
            const connected = now - (body.phones.get(i)?.at ?? -Infinity) < 350
            return !!((mode === 'phone' || seen) && (mode === 'camera' || connected))
          }),
        )
      }
      const ended = audio.ended
      for (const [i, judge] of judges.entries()) {
        const { camera: video } = readBody(body, i, now, t)
        if (video && camera) {
          judge.add('camera', video)
          if (record && i === 0 && video.t > (samples.current.at(-1)?.time ?? -1) + 0.045)
            samples.current.push({
              time: video.t,
              pose: video.v.slice(0, 10).map((v, j) => (video.confidence[j] > 0.45 ? v : null)),
            })
        }

        const before = judge.index
        judge.advance(ended ? Infinity : t)
        if (judge.index > before && judge.rating === 'PERFECT' && moves[judge.index - 1]?.special)
          room.sendDanceBonus(players[i].id)
      }
      if (now - last > 42 || ended) {
        last = now
        setTime(t)
      }
      if (ended) {
        end.current = true
        const rows = ranking(
          judges.map(({ points, accuracy, stars, perfect }, i) => ({
            name: players[i].name,
            points,
            accuracy,
            stars,
            perfect,
          })),
        )
        save({ at: Date.now(), id: song.id, title: song.title, level, mode, results: rows })
        finish(rows)
      }
    }
    raf = requestAnimationFrame(tick)
    return () => {cancelled=true;cancelAnimationFrame(raf)}
  }, [paused, results, config, body, room, record, camera])
  const beats = timeNow / beat
  const startCue = moves.findIndex((m) => m.end > timeNow)
  const next = startCue < 0 ? [] : moves.slice(startCue, startCue + 3)
  const special = next.find((m) => m.special)
  function download() {
    const data = JSON.stringify({ song, moves, samples: samples.current }, null, 2)
    const a = document.createElement('a')
    a.href = URL.createObjectURL(new Blob([data], { type: 'application/json' }))
    a.download = song.id + '-poses.json'
    a.click()
    setTimeout(() => URL.revokeObjectURL(a.href), 1000)
  }
  return (
    <div
      ref={screen}
      className={'dance show cast-' + tracks.length + ' ' + song.id + (hook(beats) ? ' chorus' : '')}
      style={{ ...theme(song), '--pulse': 1 - (beats % 1), '--spin': beats * 3 + 'deg' } as CSSProperties}
    >
      <Backdrop song={song} />
      <div className="d-rays" />
      <div className="d-floor" />
      <div className="spotlights">
        {[-1, 1].map((s) => (
          <i key={s} style={{ transform: 'rotate(' + s * (24 + 13 * Math.sin(beats * 0.53)) + 'deg)' }} />
        ))}
      </div>
      <canvas ref={canvas} className="d-coach" />
      {flat && (
        <div className="d-flat">
          {tracks.map(([m], i) => (
            <Icon key={i} f={m.at(timeNow)} prev={m.at(timeNow - 0.3)} />
          ))}
        </div>
      )}
      <div className="d-hud">
        {players.map((p, i) => {
          const j = judges[i]
          return (
            <div key={i} style={{ color: p.color }}>
              <AvatarPortrait {...p} />
              <div>
                <small>
                  {present[i] === false ? '⚠ ' : ''}
                  {p.name} · {guides[song.roles[config.roles[i]]]}
                </small>
                <b>
                  {j.points} <small>×{j.multiplier}</small>
                </b>
                <small className="d-stars">
                  {'★'.repeat(j.stars)}
                  {'☆'.repeat(5 - j.stars)}
                </small>
                <em key={j.index} className={j.rating}>
                  {j.rating} {j.combo > 1 ? '· ' + j.combo : ''}
                </em>
              </div>
            </div>
          )
        })}
        <button
          aria-label={es ? 'Pantalla completa' : 'Fullscreen'}
          onClick={() =>
            document.fullscreenElement ? document.exitFullscreen() : screen.current?.requestFullscreen?.()
          }
        >
          <Maximize />
        </button>
        {!results && (
          <button
            aria-label={es ? 'Pausa' : 'Pause'}
            onClick={() => {
              audio.pause()
              pause(true)
            }}
          >
            <Pause />
          </button>
        )}
      </div>
      <div className="d-cues">
        {special && <strong>★ ×2 · {Math.ceil((special.end - timeNow) / beat)}</strong>}
        {[...new Set(config.roles.slice(0, players.length))].map((role) => {
          const id = song.roles[role],
            steps = tracks[role].slice(startCue, startCue + next.length)
          return (
            <section key={role} style={{ color: accents[id] }}>
              <b>
                {role + 1} · {guides[id]}
              </b>
              {steps.map((m) => (
                <div key={m.end} className={m.special ? 'bonus' : ''}>
                  <Icon f={m.at(m.end)} prev={m.at(m.start)} />
                  <i
                    style={{
                      transform: 'scaleX(' + Math.max(0, (timeNow - m.start) / (m.end - m.start)) + ')',
                    }}
                  />
                </div>
              ))}
            </section>
          )
        })}
      </div>
      {!paused && beats < 4 && <b className="d-count">{Math.ceil(4 - beats)}</b>}
      <footer className="d-time">
        <Music2 size={15} /> {song.title} · {time(timeNow)}
        <progress value={timeNow} max={duration(song)} />
      </footer>
      {cam.overlay}
      {!manual&&!results&&<StartSignal gate={gate} lang={lang} prompt={cam.notice}/>}
      {manual && !results && (
        <div className="d-shade">
          <section>
            <h2>
              {song.title} · {modes(es)[mode]}
            </h2>
            {mode !== 'phone' && cam.settings}
            {failed && (
              <p>
                {es
                  ? 'Cámara no disponible. Revisa los permisos o cambia de modalidad.'
                  : 'Camera unavailable. Check permissions or switch modes.'}
              </p>
            )}
            {blocked && (
              <p>{es ? 'Pulsa reanudar para activar el audio.' : 'Press resume to enable audio.'}</p>
            )}
            {camera && (
              <details onToggle={(e) => inspect(e.currentTarget.open)}>
                <summary>{es ? 'Diagnóstico y edición local' : 'Diagnostics & local editing'}</summary>
                {cam.diagnostics}
                <label>
                  <input type="checkbox" checked={record} onChange={(e) => capture(e.target.checked)} />
                  {es
                    ? 'Capturar coordenadas de P1 en memoria durante el baile, sin vídeo'
                    : 'Capture P1 coordinates in memory during dance, no video'}
                </label>
                {!!samples.current.length && <button onClick={download}>JSON ↓</button>}
              </details>
            )}
            <footer>
              <button onClick={leave}>{es ? 'Salir' : 'Exit'}</button>
              <button className="d-go" disabled={mode === 'camera' && !camera} onClick={resume}>
                {es ? 'Reanudar' : 'Resume'}
              </button>
            </footer>
          </section>
        </div>
      )}
      {results && (
        <div className="d-shade results">
          <section>
            <div className="d-confetti" aria-hidden="true">
              {Array.from({ length: 28 }, (_, i) => (
                <i
                  key={i}
                  style={{
                    left: ((i * 37) % 100) + '%',
                    animationDelay: (i % 7) * 0.14 + 's',
                    background: colors[i % 4],
                  }}
                />
              ))}
            </div>
            <h2>★ {song.title}</h2>
            <p>
              {modes(es)[mode]} · {levels(es)[level]}
            </p>
            {results.map((r, i) => (
              <div key={i}>
                <b>
                  {i + 1}. {r.name} · {r.points}
                </b>{' '}
                <strong>
                  {'★'.repeat(r.stars)}
                  {'☆'.repeat(5 - r.stars)}
                </strong>
                <br />
                {r.accuracy}% · {r.perfect} PERFECT
              </div>
            ))}
            {!!samples.current.length && <button onClick={download}>JSON ↓</button>}
            <button className="d-go" onClick={leave}>
              {es ? 'Volver al catálogo' : 'Back to tracks'}
            </button>
          </section>
        </div>
      )}
    </div>
  )
}
