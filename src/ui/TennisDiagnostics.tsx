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
  const hitter = impact && (players[impact.player]?.name ?? `CPU ${impact.player + 1}`)
  const strokes: Record<string, string> = { serve: 'Saque', forehand: 'Derecha', backhand: 'Revés', volley: 'Volea', lob: 'Globo', slice: 'Cortado', topspin: 'Liftado' }
  return <section className="tennis-diagnostics" data-testid="tennis-diagnostics" aria-label={t('Diagnóstico de tenis', 'Tennis diagnostics')}>
    <div><h2>{t('Pelota', 'Ball')}</h2>
      <dl>
        <dt>{t('Velocidad XYZ (m/s)', 'Velocity XYZ (m/s)')}</dt><dd>{vector(data.ballVelocity)}</dd>
        <dt>{t('Rotación XYZ (rad/s)', 'Spin XYZ (rad/s)')}</dt><dd data-testid="ball-spin">{vector(data.ballSpin)}</dd>
        <dt>{t('Último impacto XYZ (m)', 'Last contact XYZ (m)')}</dt><dd data-testid="tennis-impact" data-kind={impact?.kind ?? ''}>{impact ? `${hitter} · ${lang === 'es' ? strokes[impact.kind] ?? impact.kind : impact.kind} · ${vector(impact.position)}` : '—'}</dd>
        <dt>{t('Trayectoria en pista', 'Trail on court')}</dt><dd data-testid="ball-trail">{data.trail.length} {t('muestras', 'samples')}</dd>
      </dl>
    </div>
    {peers.filter(peer => players.some(p => p.id === peer.id)).map(peer => {
      const tracker = data.controllers.find(c => players[c.player]?.id === peer.id)
      return <div key={peer.id}><h2>{peer.name}</h2><dl>
        <dt>{t('Red · ida y vuelta', 'Network round trip')}</dt><dd>{peer.connected && peer.rtt !== null ? `${peer.rtt} ms` : '—'}</dd>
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
