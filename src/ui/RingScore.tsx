import type { GameFrame, Lang } from '../core/types'
import './ring.css'

export function RingScore({ frame, lang }: { frame: GameFrame; lang: Lang }) {
  const fight = frame.fight!
  return (
    <div className="ring-hud">
      {frame.ringside!.map((fighter, i) => (
        <section key={i}>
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
            {fighter.hits} {lang === 'es' ? 'golpes' : 'hits'} · {fighter.falls}{' '}
            {lang === 'es' ? 'caídas' : 'downs'}
          </small>
        </section>
      ))}
      <div className="ring-clock">
        <small>
          {lang === 'es' ? 'ASALTO' : 'ROUND'} {fight.round}
        </small>
        <strong>
          {Math.floor(fight.seconds / 60)}:{String(fight.seconds % 60).padStart(2, '0')}
        </strong>
      </div>
      {fight.notice && (
        <div className="ring-notice" key={frame.event?.id}>
          {fight.notice[lang]}
        </div>
      )}
    </div>
  )
}
