import type { Lang, Player } from '../core/types'
import type { Quat, TennisTelemetry, Vec3 } from '../motion/types'
import type { PeerInfo } from '../net/host'

const vector = (v: Vec3) => [v.x, v.y, v.z].map(n => n.toFixed(2)).join('  ')
const components = (q: Quat) => [q.x, q.y, q.z, q.w]

function Rotation({ q, id }: { q: Quat; id: string }) {
  return <dd data-testid={id} data-q={components(q).join(',')}>{components(q).map(n => n.toFixed(3)).join('  ')}</dd>
}

export function TennisDiagnostics({ data, peers, players, lang }: {
  data: TennisTelemetry; peers: PeerInfo[]; players: Player[]; lang: Lang
}) {
  const t = (es: string, en: string) => lang === 'es' ? es : en
  const impact = data.impact
  const playerName = (slot: number) => data.presentation?.sides[slot % 2]?.players[slot >> 1]?.name ?? players[slot]?.name ?? "—"
  const miss = data.collision?.miss
  const strokes: Record<string, string> = { serve: 'Saque', forehand: 'Derecha', backhand: 'Revés', volley: 'Volea', lob: 'Globo', slice: 'Cortado', topspin: 'Liftado', smash: 'Remate', drop: 'Dejada' }
  let stroke = impact ? (lang === 'es' ? strokes[impact.kind] ?? impact.kind : impact.kind) : ''
  if (impact?.kind === 'lob' && impact.lobStyle) stroke = impact.lobStyle === 'attacking' ? t('Globo ofensivo', 'Attacking lob') : t('Globo defensivo', 'Defensive lob')
  if (impact?.kind === 'volley' && impact.backhand !== undefined) stroke = impact.backhand ? t('Volea de revés', 'Backhand volley') : t('Volea de derecha', 'Forehand volley')
  const missReason = { reach: t('Fuera de alcance', 'Out of reach'), motion: t('Movimiento insuficiente o mal orientado', 'Insufficient or misdirected swing'), late: t('Fuera de tiempo', 'Outside timing window') }
  return <section className="tennis-diagnostics" data-testid="tennis-diagnostics" aria-label={t('Diagnóstico de tenis', 'Tennis diagnostics')}>
    <div><h2>{t('Pelota', 'Ball')}</h2>
      <dl>
        <dt>{t('Velocidad XYZ (m/s)', 'Velocity XYZ (m/s)')}</dt><dd>{vector(data.ballVelocity)}</dd>
        <dt>{t('Rotación XYZ (rad/s)', 'Spin XYZ (rad/s)')}</dt><dd data-testid="ball-spin">{vector(data.ballSpin)}</dd>
        <dt>{t('Último impacto XYZ (m)', 'Last contact XYZ (m)')}</dt><dd data-testid="tennis-impact" data-kind={impact?.kind ?? ''}>{impact ? `${playerName(impact.player)} · ${stroke} · ${vector(impact.position)}` : '—'}</dd>
        <dt>{t('Trayectoria en pista', 'Trail on court')}</dt><dd data-testid="ball-trail">{data.trail.length} {t('muestras', 'samples')}</dd>
      </dl>
    </div>
    {data.collision && <div><h2>{t('Contacto', 'Contact')}</h2>
      <dl>
        <dt>{t('Radio de la pelota', 'Ball radius')}</dt><dd>{(data.collision.ballRadius * 100).toFixed(1)} cm</dd>
        {impact?.assisted !== undefined && <>
          <dt>{t('Detección del último impacto', 'Last contact detection')}</dt>
          <dd>{impact.assisted ? t('Con asistencia', 'Assisted') : t('Contacto directo', 'Direct contact')}</dd>
        </>}
        {impact?.incoming && <><dt>{t('Entrada XYZ (m/s)', 'Incoming XYZ (m/s)')}</dt><dd>{vector(impact.incoming)}</dd></>}
        {impact?.outgoing && <><dt>{t('Salida XYZ (m/s)', 'Outgoing XYZ (m/s)')}</dt><dd>{vector(impact.outgoing)}</dd></>}
        {impact?.racketVelocity && <><dt>{t('Cuerdas en el impacto XYZ (m/s)', 'Strings at contact XYZ (m/s)')}</dt><dd>{vector(impact.racketVelocity)}</dd></>}
        <dt>{t('Último fallo · distancia a las cuerdas', 'Last miss · string clearance')}</dt>
        <dd data-testid="tennis-miss">{miss ? `${playerName(miss.player)} · ${missReason[miss.reason]} · ${(miss.gap * 100).toFixed(1)} cm` : '—'}</dd>
      </dl>
      <p>{t('Cuerdas en turquesa, margen en ámbar y fallo en rosa. Las flechas muestran entrada en azul, salida en verde, movimiento de las cuerdas en violeta y normal en blanco.',
        'Turquoise outlines the strings, amber the margin, and pink marks a miss. Arrows show incoming velocity in blue, outgoing in green, string velocity in purple and the face normal in white.')}</p>
    </div>}
    {peers.filter(peer => players.some(p => p.id === peer.id)).map(peer => {
      const tracker = data.controllers.find(c => players[c.player]?.id === peer.id)
      const volume = data.collision?.rackets.find(r => players[r.player]?.id === peer.id)
      return <div key={peer.id}><h2>{peer.name}</h2><dl>
        <dt>{t('Red · ida y vuelta', 'Network round trip')}</dt><dd>{peer.connected && peer.rtt !== null ? `${peer.rtt} ms` : '—'}</dd>
        {volume && <><dt>{t('Margen de asistencia', 'Assist margin')}</dt><dd>{(volume.margin * 100).toFixed(1)} cm</dd></>}
        {tracker ? <>
          <dt>{t('Teléfono (x y z w)', 'Phone (x y z w)')}</dt><Rotation q={tracker.pose.q} id="phone-quaternion"/>
          <dt>{t('Raqueta (x y z w)', 'Racket (x y z w)')}</dt><Rotation q={tracker.racket} id="racket-quaternion"/>
          <dt>{t('Aceleración XYZ (m/s²)', 'Acceleration XYZ (m/s²)')}</dt><dd>{vector(tracker.pose.acceleration)}</dd>
          <dt>{t('Giro XYZ (rad/s)', 'Angular rate XYZ (rad/s)')}</dt><dd>{vector(tracker.pose.omega)}</dd>
        </> : <><dt>{t('Seguimiento', 'Tracking')}</dt><dd>{peer.connected ? t('Sin pose activa', 'No active pose') : t('Desconectado', 'Disconnected')}</dd></>}
      </dl></div>
    })}
    {!peers.some(peer => players.some(p => p.id === peer.id)) && <p>{t('Vincula un mando y activa los sensores para comparar el teléfono con la raqueta.', 'Pair a controller and enable its sensors to compare phone and racket orientation.')}</p>}
  </section>
}
