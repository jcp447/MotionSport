import { AvatarPortrait } from './AvatarPortrait'
import type { Lang } from '../core/types'
import type { TennisPresentation } from '../motion/types'

export function TennisScoreboard({ score, training, hidden, lang }: {
  score: TennisPresentation; training?: string; hidden: boolean; lang: Lang
}) {
  const gamesLabel = lang === 'es' ? 'Juegos' : 'Games'
  return <section className="tennis-scoreboard" data-testid="tennis-scoreboard" data-hidden={hidden}
    aria-hidden={hidden} aria-label={lang === 'es' ? 'Marcador de tenis' : 'Tennis scoreboard'}>
    <div className="tennis-score-row">
      {score.sides.map((side, index) => <div className="tennis-score-side" key={index}>
        <div className="tennis-games" aria-label={gamesLabel + ' · ' + side.games} data-testid={'tennis-games-' + index}>
          {Array.from({ length: Math.max(score.targetGames ?? 6, side.games) }, (_, n) =>
            <i key={n} data-won={n < side.games} style={{ backgroundColor: n < side.games ? side.players[0].color : undefined }} />)}
        </div>
        <div className="tennis-score-name">
          {side.players.map((player, slot) => <span key={slot} title={player.name}>
            <AvatarPortrait character={player.character} name={player.name}/>{player.name}
          </span>)}
        </div>
        <b className="tennis-points" data-testid={'tennis-points-' + index}>{side.points}</b>
      </div>)}
    </div>
    {training && <small>{lang === 'es' ? 'Entrenamiento' : 'Practice'} · {training}</small>}
  </section>
}
