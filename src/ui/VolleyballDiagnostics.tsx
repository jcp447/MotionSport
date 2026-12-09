import type { VolleyballDiagnostic, VolleyballFrame } from '../core/volleyball'
import type { Entity, Lang } from '../core/types'

const actions = {
  underhand:['Saque de abajo','Underhand serve'], overhand:['Saque por arriba','Overhand serve'], float:['Saque flotante','Float serve'],
  jumpServe:['Saque en salto','Jump serve'], receive:['Recepción','Receive'], set:['Colocación','Set'],
  spike:['Remate','Spike'], tip:['Finta','Tip'], block:['Bloqueo','Block']
} as const
const roles = {waiting:['Espera','Waiting'],receive:actions.receive,set:actions.set,attack:['Ataque','Attack'],block:actions.block,serve:['Saque','Serve']} as const
const states = {ground:['En el suelo','Grounded'],loading:['Impulso','Taking off'],airborne:['En el aire','Airborne'],landing:['Aterrizaje','Landing']} as const
const inputs = {lift:['Elevación','Lift'],push:['Empuje','Push'],attack:['Golpe descendente','Downward swing'],forward:['Balanceo hacia delante','Forward swing']} as const
const outcomes = {accepted:['Aceptado','Accepted'],buffered:['En espera','Buffered'],rejected:['Rechazado','Rejected']} as const
const reasons: Record<NonNullable<NonNullable<VolleyballDiagnostic['gesture']>['reason']>,readonly [string,string]> = {
  outOfReach:['El balón queda fuera de alcance','Ball is out of reach'],
  noContact:['El balón no tocó la superficie durante el gesto','The ball missed the surface during the gesture'],
  stale:['Se perdió el seguimiento','Tracking was lost'],
}

export function VolleyballDiagnostics({data,entities,lang}:{data:VolleyballFrame;entities:Entity[];lang:Lang}) {
  const es=lang==='es', l=es?0:1
  const vector=(v:{x:number;y:number;z:number})=>[v.x,v.y,v.z].map(n=>n.toFixed(2)).join(' ')
  const magnitude=(v:{x:number;y:number;z:number})=>Math.hypot(v.x,v.y,v.z)
  const angular=magnitude(data.spin)
  const axis=angular>.001 ? vector({x:data.spin.x/angular,y:data.spin.y/angular,z:data.spin.z/angular}) : '—'
  const jumpKinds={serve:actions.jumpServe,attack:['Remate','Spike'],block:actions.block,normal:['Normal','Normal']}
  return <section className="game-status" data-testid="volleyball-diagnostics">
    <strong>{es?'Diagnóstico de voleibol':'Volleyball diagnostics'}</strong>
    <span data-testid="volleyball-impact" data-kind={data.impact?.kind || ''}>
      {es?'Último contacto':'Last contact'} · {data.impact ? actions[data.impact.kind][l] : '—'}
    </span>
    <span>{es?'Velocidad del balón':'Ball speed'} · {magnitude(data.velocity).toFixed(1)} m/s · XYZ {vector(data.velocity)}</span>
    <span>{es?'Velocidad angular y eje':'Angular speed and axis'} · {angular.toFixed(1)} rad/s · XYZ {axis}</span>
    <span>{es?'Aceleración Magnus':'Magnus acceleration'} · {magnitude(data.magnus).toFixed(2)} m/s² · XYZ {vector(data.magnus)}</span>
    {data.impact && <>
      <span>{es?'Punto de contacto XYZ':'Contact point XYZ'} · {vector(data.impact.at)} m</span>
      <span>{es?'Normal de contacto XYZ':'Contact normal XYZ'} · {vector(data.impact.normal)}</span>
      <span>{es?'Velocidad de salida XYZ':'Outgoing velocity XYZ'} · {vector(data.impact.outgoing)} m/s</span>
    </>}
    {data.diagnostics.map(({player,state,role,gesture,surface,jump,jumpPeak,handAboveNet,missedJumps,duplicates})=><section key={player}
      className="game-status" data-testid="volleyball-player-diagnostic" data-role={role} data-state={state} data-jump={jump?.kind}
      data-jump-at={jump?.pressedAt}>
      <strong>{entities.find(e=>e.id===`p${player}`)?.faceKey} · {roles[role][l]} · {states[state][l]}</strong>
      <span>{es?'Gesto':'Gesture'} · {gesture ? [inputs[gesture.input][l],gesture.interpreted && actions[gesture.interpreted][l],
        outcomes[gesture.result][l],gesture.reason && reasons[gesture.reason][l]].filter(Boolean).join(' → ') : '—'}</span>
      <span>{es?'Separación entre balón y superficie':'Ball-to-surface gap'} · {surface ? `${surface.gap.toFixed(2)} m` : '—'}</span>
      {surface && <span>{es?'Radio de la superficie':'Surface radius'} · {surface.radius.toFixed(2)} m · {surface.active ? es?'Activa':'Active' : es?'En espera':'Idle'}</span>}
      <span>{es?'Botón de salto (reloj de partida)':'Jump button (match clock)'} · {jump ? [
        (jump.pressedAt/1000).toFixed(3)+' s',jump.kind && jumpKinds[jump.kind][l],outcomes[jump.result][l]
      ].filter(Boolean).join(' → ') : '—'}</span>
      <span>{es?'Altura máxima del salto':'Peak jump height'} · {jumpPeak.toFixed(2)} m · {es?'Mano respecto a la red':'Hand relative to net'} · {handAboveNet.toFixed(2)} m</span>
      <span>{es?'Intentos de salto fallidos':'Missed jump attempts'} · {missedJumps} · {es?'Posibles duplicados descartados':'Potential duplicates suppressed'} · {duplicates}</span>
    </section>)}
  </section>
}
