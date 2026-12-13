import { AvatarPortrait } from './AvatarPortrait'
import type { GameFrame, Lang } from '../core/types'

export function VolleyballScoreboard({frame,lang,hidden}:{frame:GameFrame;lang:Lang;hidden:boolean}) {
  const match=frame.volleyball!, es=lang==='es'
  return <section className="tennis-scoreboard volleyball-scoreboard" data-testid="volleyball-scoreboard" data-hidden={hidden}
    aria-label={es?'Marcador de voleibol':'Volleyball scoreboard'} aria-hidden={hidden}>
    <div className="tennis-score-row">{frame.scores.map((team,i)=><div className="tennis-score-side" key={i}>
      <div className="tennis-score-name">
        {frame.entities.filter(e=>e.kind==='player'&&Number(e.id.slice(1))%2===i).map(player=>
          <span key={player.id} title={player.faceKey}><AvatarPortrait character={player.character} name={player.faceKey??player.id}/>{player.faceKey}</span>)}
      </div>
      <b className="tennis-points">{team.value}</b>
    </div>)}</div>
    <small>{es?'A':'To'} {match.target} · {es?'Ventaja de dos':'Win by two'}</small>
  </section>
}
