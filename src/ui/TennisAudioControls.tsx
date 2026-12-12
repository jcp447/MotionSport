import type { TennisMix } from '../audio/tennisMix'
import type { Lang } from '../core/types'

const channels = [
  ['announcer','Locutor','Announcer'],
  ['effects','Efectos','Sound effects'],
  ['crowd','Ambiente','Ambience'],
] as const

export function TennisAudioControls({lang,mix,change,bowling}: {lang:Lang; mix:TennisMix; bowling?:boolean; change:(mix:TennisMix)=>void}) {
  const es = lang === 'es'
  return <fieldset className="tennis-audio-controls">
    <legend>{bowling ? (es ? 'Audio de bolos' : 'Bowling audio') : (es ? 'Audio de tenis' : 'Tennis audio')}</legend>
    {channels.map(([channel,spanish,english])=><label key={channel}>
      <span>{es ? spanish : english}</span>
      <input aria-label={es ? spanish : english} type="range" min="0" max="100" value={Math.round(mix[channel]*100)}
        onChange={event=>change({...mix,[channel]:Number(event.target.value)/100})}/>
      <output>{Math.round(mix[channel]*100)} %</output>
    </label>)}
  </fieldset>
}
