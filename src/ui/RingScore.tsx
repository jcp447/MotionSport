import { BoxingDiagnostics } from './BoxingDiagnostics'
import type { GameFrame, Lang } from '../core/types'
import './ring.css'

const digits = [0x3f, 0x06, 0x5b, 0x4f, 0x66, 0x6d, 0x7d, 0x07, 0x7f, 0x6f]
const segments = ['M3 2H13', 'M14 3V13', 'M14 15V25', 'M13 26H3', 'M2 25V15', 'M2 13V3', 'M3 14H13']
function Clock({ seconds }: { seconds: number }) {
  const time = Math.floor(seconds / 60) + ':' + String(seconds % 60).padStart(2, '0')
  return (
    <svg viewBox="0 0 64 28" className="ring-led" role="timer" aria-label={time}>
      <title>{time}</title>
      {[0, 2, 3].map((k, i) => (
        <g key={k} transform={'translate(' + [1, 28, 47][i] + ' 0)'}>
          {segments.map((d, j) => (
            <path
              key={j}
              d={d}
              stroke="currentColor"
              strokeWidth="2.8"
              opacity={digits[Number(time[k])] & (1 << j) ? 1 : 0.085}
            />
          ))}
        </g>
      ))}
      <circle cx="22" cy="9" r="1.7" fill="currentColor" />
      <circle cx="22" cy="19" r="1.7" fill="currentColor" />
    </svg>
  )
}

export function RingScore({ frame, lang }: { frame: GameFrame; lang: Lang }) {
  const fight = frame.fight!
  return (
    <div className="ring-hud">
      {frame.ringside!.map((fighter, i) => (
        <section key={i} data-guard={frame.entities[i]?.sword?.guarding}>
          <header>
            <strong>{frame.scores[i].label}</strong>
            <b>{fighter.points} PTS</b>
          </header>
          <div className="ring-health">
            <i style={{ width: fighter.hp + '%' }} />
          </div>
          <div className="ring-energy">
            <i style={{ width: fighter.stamina + '%' }} />
          </div>
          <small>
            {fight.wins ? <>{'◆'.repeat(fight.wins[i])}{'◇'.repeat(2-fight.wins[i])} · {frame.entities[i]?.sword?.guarding ? (lang==='es'?'Guardia':'Guard') : (lang==='es'?'Equilibrio':'Balance')} {Math.ceil(fighter.hp)}%</> : <>{fighter.hits} {lang === 'es' ? 'golpes' : 'hits'} · {fighter.falls}{' '}
            {lang === 'es' ? 'caídas' : 'downs'}</>}
          </small>
          {fight.gestures?.some(r=>r.player===i) && (
            <BoxingDiagnostics readings={fight.gestures.filter(r=>r.player===i)} lang={lang}/>
          )}
          {fight.duel?.danger[i] && <div role="status" className="ring-danger">{lang==='es'?'¡CUIDADO!':'WATCH OUT!'}</div>}
        </section>
      ))}
      <div className="ring-clock">
        <small>
          {lang === 'es' ? 'ASALTO' : 'ROUND'} {fight.round}
        </small>
        <Clock seconds={fight.seconds} />
      </div>
      {fight.down !== undefined && (frame.finished || fight.count > 0) && (
        <div className="ring-number" key={frame.finished ? 'end' : fight.count}>
          {frame.finished ? (frame.ringside![fight.down].falls >= 3 ? 'TKO' : 'KO') : fight.count}
        </div>
      )}
      {fight.notice && (
        <div className="ring-notice" key={frame.event?.id}>
          {fight.notice[lang]}
        </div>
      )}
    </div>
  )
}
