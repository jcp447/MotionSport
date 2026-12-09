import type { VolleyballDiagnostic, VolleyballFrame } from '../core/volleyball'
import type { Entity, Lang } from '../core/types'

const actions = {
  underhand:['Saque de abajo','Underhand serve'], overhand:['Saque por arriba','Overhand serve'], float:['Saque flotante','Float serve'],
  jumpServe:['Saque en salto','Jump serve'], receive:['Recepción','Receive'], set:['Colocación','Set'],
  spike:['Remate','Spike'], tip:['Finta','Tip'], block:['Bloqueo','Block'], jump:['Salto de ataque','Attack jump']
} as const
const roles = {waiting:['Espera','Waiting'],receive:actions.receive,set:actions.set,attack:['Ataque','Attack'],block:actions.block,serve:['Saque','Serve']} as const
const states = {ground:['En el suelo','Grounded'],loading:['Impulso','Taking off'],airborne:['En el aire','Airborne'],landing:['Aterrizaje','Landing']} as const
const inputs = {lift:['Elevación','Lift'],push:['Empuje','Push'],attack:['Golpe descendente','Downward swing'],forward:['Balanceo hacia delante','Forward swing']} as const
const outcomes = {accepted:['Aceptado','Accepted'],buffered:['En espera','Buffered'],rejected:['Rechazado','Rejected']} as const
const reasons: Record<NonNullable<NonNullable<VolleyballDiagnostic['gesture']>['reason']>,readonly [string,string]> = {
  noOpportunity:['Sin oportunidad de ataque o bloqueo','No attack or block opportunity'], landing:['El personaje está aterrizando','Player is landing'],
  tooLate:['El balón ya ha pasado','The ball has passed'],outOfReach:['El balón queda fuera de alcance','Ball is out of reach'],
  noContact:['El balón no tocó la superficie durante el gesto','The ball missed the surface during the gesture'],
  repeat:['El gesto ya se consumió','The gesture was already used'],stale:['Se perdió el seguimiento','Tracking was lost'],
}

export function VolleyballDiagnostics({data,entities,lang}:{data:VolleyballFrame;entities:Entity[];lang:Lang}) {
  const es=lang==='es', l=es?0:1
  const vector=(v:object)=>Object.values(v).map(n=>Number(n).toFixed(2)).join(' ')
  return <section className="game-status" data-testid="volleyball-diagnostics">
    <strong>{es?'Diagnóstico de voleibol':'Volleyball diagnostics'}</strong>
    <span data-testid="volleyball-impact" data-kind={data.impact?.kind || ''}>
      {es?'Último contacto':'Last contact'} · {data.impact ? actions[data.impact.kind][l] : '—'}
    </span>
    <span>{es?'Velocidad del balón':'Ball speed'} · {Math.hypot(...Object.values(data.velocity)).toFixed(1)} m/s</span>
    {data.impact && <>
      <span>{es?'Normal de contacto XYZ':'Contact normal XYZ'} · {vector(data.impact.normal)}</span>
      <span>{es?'Velocidad de salida XYZ':'Outgoing velocity XYZ'} · {vector(data.impact.outgoing)} m/s</span>
    </>}
    {data.diagnostics.map(({player,state,role,gesture,surface,missedJumps,duplicates})=><section key={player}
      className="game-status" data-testid="volleyball-player-diagnostic" data-role={role} data-state={state}>
      <strong>{entities.find(e=>e.id===`p${player}`)?.faceKey} · {roles[role][l]} · {states[state][l]}</strong>
      <span>{es?'Gesto':'Gesture'} · {gesture ? [inputs[gesture.input][l],gesture.interpreted && actions[gesture.interpreted][l],
        outcomes[gesture.result][l],gesture.reason && reasons[gesture.reason][l]].filter(Boolean).join(' → ') : '—'}</span>
      <span>{es?'Separación entre balón y superficie':'Ball-to-surface gap'} · {surface ? `${surface.gap.toFixed(2)} m` : '—'}</span>
      {surface && <span>{es?'Radio de la superficie':'Surface radius'} · {surface.radius.toFixed(2)} m · {surface.active ? es?'Activa':'Active' : es?'En espera':'Idle'}</span>}
      <span>{es?'Intentos de salto fallidos':'Missed jump attempts'} · {missedJumps} · {es?'Posibles duplicados descartados':'Potential duplicates suppressed'} · {duplicates}</span>
    </section>)}
  </section>
}
