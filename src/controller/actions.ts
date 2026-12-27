import type { Lang, SportId } from '../core/types'

export const sportNames: Record<SportId, [string, string]> = {
  sword: ['Espadas', 'Swords'],
  tennis: ['Tenis', 'Tennis'], bowling: ['Bolos', 'Bowling'], golf: ['Golf', 'Golf'], boxing: ['Boxeo', 'Boxing'],
  baseball: ['Béisbol', 'Baseball'], pingpong: ['Ping-pong', 'Table tennis'], badminton: ['Bádminton', 'Badminton'], volleyball: ['Voleibol', 'Volleyball']
}
export const sportActions: Record<SportId, string[]> = {
  tennis: ['serve', 'forehand', 'backhand', 'volley'],
  bowling: ['roll'],
  golf: ['swing', 'club', 'address', 'aimleft', 'aimright', 'drive', 'iron', 'putt'],
  sword: ['slash', 'chop', 'diagonal', 'parry', 'brace'],
  boxing: ['jab', 'straight', 'hook', 'uppercut', 'body', 'lowguard', 'block', 'dodge', 'advance', 'retreat'],
  baseball: ['swing', 'pitch', 'bunt', 'power'],
  pingpong: ['serve', 'forehand', 'backhand', 'topspin', 'backspin', 'block', 'smash', 'drop'],
  badminton: ['serve', 'clear', 'drop', 'smash'],
  volleyball: ['serve','receive','set','spike','tip','underhand','overhand','float']
}
const labels: Record<string, [string, string]> = {
  slash: ['Corte lateral', 'Slash'], chop: ['Corte vertical', 'Chop'], diagonal: ['Diagonal', 'Diagonal'],
  parry: ['Guardia —', 'Guard —'], brace: ['Guardia |', 'Guard |'],
  toss: ['Lanzar la pelota', 'Toss ball'],
  serve: ['Sacar', 'Serve'], forehand: ['Derecha', 'Forehand'], backhand: ['Revés', 'Backhand'], volley: ['Volea', 'Volley'],
  roll: ['Lanzar', 'Roll'], swing: ['Golpear', 'Swing'], club: ['Cambiar palo', 'Cycle club'], drive: ['Driver', 'Driver'],
  iron: ['Hierro', 'Iron'], putt: ['Putt', 'Putt'], address:['Preparar / práctica','Arm / practice'], aimleft:['Apuntar ←','Aim ←'], aimright:['Apuntar →','Aim →'], advance:['Avanzar','Step in'], retreat:['Retroceder','Step back'], body: ['Al cuerpo','Body shot'], lowguard: ['Guardia baja','Low guard'], jab: ['Jab', 'Jab'], straight: ['Directo','Cross'], hook: ['Gancho', 'Hook'], uppercut: ['Uppercut', 'Uppercut'],
  block: ['Bloquear', 'Block'], dodge: ['Esquivar', 'Dodge'], pitch: ['Lanzar', 'Pitch'], bunt: ['Toque', 'Bunt'], power: ['Bateo fuerte', 'Power hit'],
  fastball: ['Recta', 'Fastball'], curve: ['Curva', 'Curveball'], changeup: ['Cambio', 'Changeup'],
  screwball: ['Curva inversa', 'Screwball'], splitter: ['Splitter', 'Splitter'],
  topspin: ['Liftado', 'Topspin'], backspin: ['Cortado', 'Backspin'], clear: ['Despejar', 'Clear'], drop: ['Dejada', 'Drop shot'],
  smash: ['Remate', 'Smash'], receive: ['Recibir', 'Receive'], set: ['Colocar', 'Set'], spike: ['Rematar', 'Spike'],
  tip: ['Finta','Tip'], underhand: ['Saque de abajo','Underhand serve'], overhand: ['Saque por arriba','Overhand serve'],
  float: ['Saque flotante','Float serve'], jump: ['Saltar','Jump'],
}
export const actionName = (kind: string, lang: Lang) => labels[kind]?.[lang === 'es' ? 0 : 1] ?? kind
export const isSport = (value: string | null): value is SportId => !!value && Object.hasOwn(sportNames, value)
