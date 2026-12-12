import type { BowlingFrame } from '../core/bowling'
import type { Lang } from '../core/types'

export function BowlingScoreboard({data,active,lang}:{data:BowlingFrame;active:number;lang:Lang}) {
  const es=lang==='es'
  const call=data.call==='strike'?'STRIKE!':data.call==='spare'?'SPARE!':data.call==='turkey'?'TURKEY!':
    data.call==='gutter'?(es?'CANAL':'GUTTER'): data.call==='foul'?(es?'FALTA':'FOUL'):undefined
  return <>
    <div className="bowl-scoreboard" data-testid="bowling-scoreboard" data-hidden={data.inPlay} hidden={data.inPlay}>
      <table aria-label={es?'Marcador de bolos':'Bowling scorecard'}>
        <thead><tr><th scope="col">{es?'Jugador':'Bowler'}</th>{Array.from({length:10},(_,i)=><th key={i} scope="col">{i+1}</th>)}<th scope="col">{es?'Total':'Total'}</th></tr></thead>
        <tbody>{data.players.map((p,i)=><tr key={i} data-active={active===i}>
          <th scope="row"><i style={{background:p.color}}/><span>{p.name}</span></th>
          {Array.from({length:10},(_,round)=><td key={round}>
            <span className="bowl-balls">{Array.from({length:round===9?3:2},(_,n)=><span key={n}>{p.frames[round]?.[n]??' '}</span>)}</span>
            <span className="bowl-points">{p.cumulative[round]??' '}</span>
          </td>)}
          <td className="bowl-total">{p.total}</td>
        </tr>)}</tbody>
      </table>
    </div>
    {call && data.phase==='result' && <div className="bowl-call" data-call={data.call} role="status">{call}</div>}
  </>
}

export function BowlingDiagnostics({data,lang}:{data:BowlingFrame;lang:Lang}) {
  const es=lang==='es', d=data.debug
  if(!d) return null
  const n=(v:number)=>v.toFixed(2)
  const vec=(v:{x:number;y:number;z:number})=>[v.x,v.y,v.z].map(n).join(' / ')
  return <section className="game-status bowl-diagnostics" aria-label={es?'Diagnóstico de bolos':'Bowling diagnostics'}>
    <div><strong>{es?'Fase':'Phase'}</strong><span data-testid="bowling-phase">{data.phase}</span></div>
    <div><strong>{es?'Posición lateral · dirección':'Lateral position · heading'}</strong>
      <span data-testid="bowling-aim-reading">{n(d.offset)} m · {n(d.yaw*180/Math.PI)}°</span></div>
    <div><strong>{es?'Móvil · cuaternión':'Phone · quaternion'}</strong><span>{d.phone ? vec(d.phone.q)+' / '+n(d.phone.q.w) : '—'}</span></div>
    <div><strong>{es?'Aceleración y giro del móvil':'Phone acceleration and angular velocity'}</strong><span>{d.phone ? vec(d.phone.acceleration)+' m/s² · '+vec(d.phone.omega)+' rad/s' : '—'}</span></div>
    <div><strong>{es?'Mano y muestras de trayectoria':'Hand and trajectory samples'}</strong><span>{vec(d.hand)} m · {d.trail.length}</span></div>
    <div><strong>{es?'Liberación · potencia · giro':'Release · power · spin'}</strong><span>{d.releaseAt!==undefined ? n(d.releaseAt)+' s · '+n(d.launch!.power*100)+' % · '+n(d.launch!.spin) : '—'}</span></div>
    <div><strong>{es?'Bola · velocidad lineal y angular':'Ball · linear and angular velocity'}</strong><span>{vec(d.velocity)} m/s · {vec(d.angular)} rad/s</span></div>
    <div><strong>{es?'Fricción y deslizamiento':'Friction and slide'}</strong><span>{n(d.friction)} · {n(d.slip)} m/s</span></div>
    <div><strong>{es?'Contactos · energía máxima · bolos':'Contacts · peak energy · pins'}</strong><span>{d.contacts} · {n(d.pinEnergy)} J · {data.knocked}</span></div>
  </section>
}
