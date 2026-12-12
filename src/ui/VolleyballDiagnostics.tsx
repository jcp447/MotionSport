import { beachCourt, type VolleyballDiagnostic, type VolleyballFrame } from '../core/volleyball'
import type { Entity, Lang } from '../core/types'

const actions = {
  underhand:['Saque de abajo','Underhand serve'], overhand:['Saque por arriba','Overhand serve'], float:['Saque flotante','Float serve'],
  jumpServe:['Saque en salto','Jump serve'], receive:['Recepción','Receive'], set:['Colocación','Set'],
  spike:['Remate','Spike'], tip:['Finta','Tip'], block:['Bloqueo','Block']
} as const
const roles = {waiting:['Espera','Waiting'],receive:actions.receive,set:actions.set,attack:['Ataque','Attack'],block:actions.block,serve:['Saque','Serve']} as const
const states = {ground:['En el suelo','Grounded'],loading:['Impulso','Taking off'],airborne:['En el aire','Airborne'],
  landing:['Aterrizaje','Landing'],diving:['Plancha','Dive'],sliding:['Deslizamiento','Slide'],rising:['Incorporación','Recovery']} as const
const inputs = {lift:['Elevación','Lift'],push:['Empuje','Push'],attack:['Golpe descendente','Downward swing'],forward:['Balanceo hacia delante','Forward swing']} as const
const outcomes = {accepted:['Aceptado','Accepted'],buffered:['En espera','Buffered'],rejected:['Rechazado','Rejected']} as const
const reasons: Record<NonNullable<NonNullable<VolleyballDiagnostic['gesture']>['reason']>,readonly [string,string]> = {
  outOfReach:['El balón queda fuera de alcance','Ball is out of reach'],
  noContact:['El balón no tocó la superficie durante el gesto','The ball missed the surface during the gesture'],
  stale:['Se perdió el seguimiento','Tracking was lost'],
  preparation:['Preparación, sin contacto','Wind-up, no contact'],
  notForward:['Falta impulso hacia delante','No forward drive'],
  early:['Antes de la ventana aérea','Before the airborne window'],
  forward:['Impulso hacia delante','Forward drive'],
}
const phases={
  toss:['Lanzamiento','Toss'],takeoff:['Impulso del salto','Takeoff'],preparation:['Preparación','Wind-up'],
  forward:['Aceleración hacia delante','Forward swing'],contact:['Contacto','Contact'],
  followThrough:['Finalización','Follow-through'],landing:['Aterrizaje','Landing'],
}

export function VolleyballDiagnostics({data,entities,lang}:{data:VolleyballFrame;entities:Entity[];lang:Lang}) {
  const es=lang==='es', l=es?0:1
  const vector=(v:{x:number;y:number;z:number})=>[v.x,v.y,v.z].map(n=>n.toFixed(2)).join(' ')
  const magnitude=(v:{x:number;y:number;z:number})=>Math.hypot(v.x,v.y,v.z)
  const angular=magnitude(data.spin)
  const axis=angular>.001 ? vector({x:data.spin.x/angular,y:data.spin.y/angular,z:data.spin.z/angular}) : '—'
  const force={x:data.magnus.x*beachCourt.mass,y:data.magnus.y*beachCourt.mass,z:data.magnus.z*beachCourt.mass}
  const jumpKinds={serve:actions.jumpServe,attack:['Remate','Spike'],block:actions.block,normal:['Normal','Normal']}
  return <section className="game-status" data-testid="volleyball-diagnostics">
    <strong>{es?'Diagnóstico de voleibol':'Volleyball diagnostics'}</strong>
    <span data-testid="volleyball-impact" data-kind={data.impact?.kind || ''}>
      {es?'Último contacto':'Last contact'} · {data.impact ? actions[data.impact.kind][l] : '—'}
    </span>
    <span>{es?'Velocidad del balón':'Ball speed'} · {magnitude(data.velocity).toFixed(1)} m/s · XYZ {vector(data.velocity)}</span>
    <span>{es?'Velocidad angular y eje':'Angular speed and axis'} · {angular.toFixed(1)} rad/s · XYZ {axis}</span>
    <span>{es?'Aceleración Magnus':'Magnus acceleration'} · {magnitude(data.magnus).toFixed(2)} m/s² · XYZ {vector(data.magnus)}</span>
    <span>{es?'Fuerza Magnus XYZ':'Magnus force XYZ'} · {vector(force)} N</span>
    {data.impact && <>
      <span>{es?'Punto de contacto XYZ':'Contact point XYZ'} · {vector(data.impact.at)} m</span>
      <span>{es?'Centro del balón en el contacto':'Ball centre at impact'} · {vector(data.impact.center)} m</span>
      {(data.impact.kind==='spike'||data.impact.kind==='tip'||data.impact.kind==='jumpServe') && <span>
        {es?'Franja de impacto (1 arriba, 5 abajo)':'Contact band (1 top, 5 bottom)'} · {Math.max(1,Math.min(5,
          Math.ceil((1-(data.impact.at.y-data.impact.center.y)/beachCourt.radius)*2.5)))} / 5
      </span>}
      <span>{es?'Contacto respecto al centro XYZ':'Contact relative to centre XYZ'} · {vector({
        x:data.impact.at.x-data.impact.center.x,y:data.impact.at.y-data.impact.center.y,z:data.impact.at.z-data.impact.center.z,
      })} m</span>
      <span>{es?'Normal de contacto XYZ':'Contact normal XYZ'} · {vector(data.impact.normal)}</span>
      {data.impact.measuredOutgoing && <span>
        {es?'Velocidad antes de la asistencia XYZ':'Velocity before guidance XYZ'} · {vector(data.impact.measuredOutgoing)} m/s
      </span>}
      <span>{es?'Velocidad de salida XYZ':'Outgoing velocity XYZ'} · {vector(data.impact.outgoing)} m/s</span>
      <span>{es?'Velocidad del golpe antes y después del límite':'Shot speed before and after the limit'} · {data.impact.rawSpeed.toFixed(2)} → {data.impact.limitedSpeed.toFixed(2)} m/s</span>
      <span>{es?'Altura de contacto respecto a la red':'Contact height relative to net'} · {(data.impact.at.y-beachCourt.net).toFixed(2)} m</span>
      <span>{es?'Palma en el impacto respecto al centro XYZ':'Palm at impact relative to centre XYZ'} · {vector({
        x:data.impact.arm.palm.x-data.impact.center.x,y:data.impact.arm.palm.y-data.impact.center.y,z:data.impact.arm.palm.z-data.impact.center.z,
      })} m</span>
      <span>{es?'Hombro / muñeca / dedos al golpear XYZ':'Shoulder / wrist / fingers on contact XYZ'} · {[data.impact.arm.shoulder,data.impact.arm.wrist,data.impact.arm.fingertips].map(vector).join(' / ')} m</span>
      <span>{es?'Extensión total / horizontal · salto':'Total / horizontal extension · jump'} · {data.impact.arm.reach.toFixed(2)} / {data.impact.arm.horizontalReach.toFixed(2)} m · {data.impact.arm.jumpHeight.toFixed(2)} m</span>
      <span>{es?'Impulso normal / tangencial XYZ':'Normal / tangential impulse XYZ'} · {vector(data.impact.normalImpulse)} / {vector(data.impact.tangentialImpulse)} N·s</span>
      <span>{es?'Cambio de rotación XYZ':'Change in spin XYZ'} · {vector(data.impact.spinChange)} rad/s</span>
      <span>{es?'Margen utilizado y extensión alta':'Used allowance and high reach'} · {(data.impact.assistance*100).toFixed(1)} cm · {Math.round(data.impact.reach*100)} %</span>
      <span>{es?'Impulso total y pulso solicitado':'Total impulse and requested pulse'} · {data.impact.impulse.toFixed(2)} N·s · {data.impact.pulse || '—'} ms</span>
    </>}
    {data.diagnostics.map(({player,human,state,role,gesture,surface,jump,jumpPeak,handAboveNet,missedJumps,duplicates,swingPhase,phoneSpeed,shoulders,handsRelativeToBall,maxHandReach,arm,peakFingertip,attack})=><section key={player}
      className="game-status" data-testid={human?'volleyball-player-diagnostic':'volleyball-cpu-diagnostic'} data-role={role} data-state={state} data-jump={jump?.kind}
      data-jump-at={jump?.pressedAt}>
      <strong>{entities.find(e=>e.id===`p${player}`)?.faceKey} · {roles[role][l]} · {states[state][l]}</strong>
      {swingPhase && <span>{es?'Fase del golpe':'Swing phase'} · {phases[swingPhase][l]}</span>}
      {human && <span>{es?'Velocidad estimada del móvil':'Estimated phone speed'} · {phoneSpeed.toFixed(2)} m/s</span>}
      {shoulders && <span>{es?'Hombros XYZ':'Shoulders XYZ'} · {shoulders.map(vector).join(' / ')} m</span>}
      {arm && <span>{es?'Extensión de hombro a dedos (actual / máxima anatómica)':'Shoulder-to-fingers extension (current / anatomical maximum)'} · {arm.reach.toFixed(2)} / {maxHandReach.toFixed(2)} m · {es?'Horizontal':'Horizontal'} {arm.horizontalReach.toFixed(2)} m</span>}
      {handsRelativeToBall && <span>{es?'Manos respecto al centro del balón XYZ':'Hands relative to ball centre XYZ'} · {handsRelativeToBall.map(vector).join(' / ')} m</span>}
      {attack && <>
        <span>{es?'Palma inicial y actual XYZ':'Initial and current palm XYZ'} · {vector(attack.origin)} / {arm ? vector(arm.palm) : '—'} m</span>
        <span>{es?'Orientación de la palma XYZ':'Palm orientation XYZ'} · {vector(attack.normal)}</span>
        <span>{es?'Llegada de la colocación XYZ':'Incoming set XYZ'} · {vector(attack.incoming)} m/s</span>
        {attack.intercept && <span>{es?'Intercepción prevista XYZ':'Predicted interception XYZ'} · {vector(attack.intercept)} m</span>}
        <span>{es?'Activación de palma (reloj de partida)':'Palm activation (match clock)'} · {attack.activeAt?.toFixed(3)??'—'} s</span>
        <span>{es?'Contactos ignorados (preparación / dorso y borde / solapamiento)':'Ignored contacts (preparation / back and edge / overlap)'} · {attack.ignoredPreparation} / {attack.ignoredBackOrEdge} / {attack.ignoredOverlap}</span>
      </>}
      <span>{es?'Gesto':'Gesture'} · {gesture ? [inputs[gesture.input][l],gesture.interpreted && actions[gesture.interpreted][l],
        outcomes[gesture.result][l],gesture.reason && reasons[gesture.reason][l]].filter(Boolean).join(' → ') : '—'}</span>
      <span>{es?'Separación entre balón y superficie':'Ball-to-surface gap'} · {surface ? `${surface.gap.toFixed(2)} m` : '—'}</span>
      {surface && <span>{es?'Radio de la superficie':'Surface radius'} · {surface.radius.toFixed(2)} m · {surface.active ? es?'Activa':'Active' : es?'En espera':'Idle'}</span>}
      {surface?.allowance ? <span>{es?'Margen de contacto disponible':'Available contact allowance'} · {(surface.allowance*100).toFixed(1)} cm</span> : null}
      <span>{es?'Botón de salto (reloj de partida)':'Jump button (match clock)'} · {jump ? [
        (jump.pressedAt/1000).toFixed(3)+' s',jump.kind && jumpKinds[jump.kind][l],outcomes[jump.result][l]
      ].filter(Boolean).join(' → ') : '—'}</span>
      <span>{es?'Altura máxima del salto':'Peak jump height'} · {jumpPeak.toFixed(2)} m · {es?'Mano respecto a la red':'Hand relative to net'} · {handAboveNet.toFixed(2)} m</span>
      {arm && <span>{es?'Dedos sobre la cabeza':'Fingers above head'} · {arm.heightAboveHead.toFixed(2)} m · {es?'Altura máxima de la mano durante el salto':'Peak hand height during jump'} · {peakFingertip?.toFixed(2)??'—'} m</span>}
      <span>{es?'Intentos de salto fallidos':'Missed jump attempts'} · {missedJumps} · {es?'Posibles duplicados descartados':'Potential duplicates suppressed'} · {duplicates}</span>
    </section>)}
  </section>
}
