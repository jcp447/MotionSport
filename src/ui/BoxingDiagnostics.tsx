import type { Lang } from '../core/types'
import type { PunchReading } from '../games/boxingIntent'

const descriptions = {
  quiet: ['Guardia estable', 'Steady guard'],
  tracking: ['Sin señal fiable', 'No reliable signal'],
  reset: ['Recuperando la referencia', 'Reacquiring guard'],
  short: ['Recorrido insuficiente', 'Insufficient travel'],
  turn: ['Giro o movimiento incoherente', 'Turn or inconsistent path'],
  return: ['Retirada o recuperación', 'Return or recovery'],
  unclear: ['Dirección ambigua', 'Ambiguous direction'],
  opening: ['Avance del brazo', 'Arm extension'],
  sweep: ['Arco hacia dentro', 'Inward sweep'],
  rise: ['Ascenso con avance', 'Rising and advancing'],
  phone: ['Impulso sostenido', 'Sustained impulse'],
  button: ['Control manual', 'Manual input'],
  busy: ['Guante en recuperación', 'Glove recovering'],
  tired: ['Sin energía', 'Out of energy'],
  preparing: ['Preparación', 'Wind-up'],
  straight: ['Directo', 'Cross'],
  jab: ['Jab', 'Jab'],
  hook: ['Lateral', 'Hook'],
  uppercut: ['Ascendente', 'Uppercut'],
  camera: ['Cámara', 'Camera'],
  mobile: ['Móvil', 'Phone'],
  manual: ['Botón', 'Button'],
} as const

export function BoxingDiagnostics({ readings, lang }: { readings: PunchReading[]; lang: Lang }) {
  const es = lang === 'es'
  const text = (key: keyof typeof descriptions) => descriptions[key][es ? 0 : 1]
  return (
    <div className="punch-readings" data-testid="boxing-gestures">
      {readings.map((r) => {
        const source = r.source === 'button' ? 'manual' : r.source === 'phone' ? 'mobile' : 'camera'
        const side = r.hand === 'right' ? (es ? 'Derecha' : 'Right') : es ? 'Izquierda' : 'Left'
        const target = r.low ? (es ? 'cuerpo' : 'body') : es ? 'cabeza' : 'head'
        const decision = r.accepted
          ? es
            ? 'Golpe'
            : 'Strike'
          : r.reason === 'quiet'
            ? es
              ? 'Guardia'
              : 'Guard'
            : es
              ? 'Sin golpe'
              : 'No punch'
        return (
          <div key={r.hand} data-hand={r.hand} data-accepted={r.accepted}>
            <strong>
              {side} · {r.kind ? text(r.kind) + ' · ' + target : decision}
            </strong>
            <span>
              {r.kind && !r.accepted ? (es ? 'Descartado · ' : 'Rejected · ') : ''}
              {text(r.reason)}
            </span>
            <span>
              {text(source)} · {es ? 'Confianza' : 'Confidence'} {Math.round(100 * r.confidence)}%
              {r.ms > 0 ? ' · ' + r.ms + ' ms' : ''}
            </span>
          </div>
        )
      })}
    </div>
  )
}
