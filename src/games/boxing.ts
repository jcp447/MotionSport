import type { Action, GameConfig, GameEngine, GameFrame } from '../core/types'
import { avatar, clamp, Events, opposite, sideSign, skill, teams, words, type Side } from './sportTools'

const punches = {
  jab: { lead: 0.21, cost: 8, recovery: 0.32, damage: 6 },
  hook: { lead: 0.34, cost: 15, recovery: 0.53, damage: 12 },
  uppercut: { lead: 0.44, cost: 21, recovery: 0.63, damage: 16 },
}
type Punch = keyof typeof punches
function fighter() {
  return { hp: 100, stamina: 100, hits: 0, cooldown: 0, defense: '', cover: 0, offset: 0, anim: 0, recoil: 0,
    pose: '', attack: null as { kind: Punch; delay: number; power: number; aim: number } | null }
}
export function createGame(config: GameConfig): GameEngine {
  const slots = teams(config), fighters = [fighter(), fighter()], events = new Events()
  const difficulty = skill(config.difficulty) * (config.mode === 'training' ? 0.6 : 1)
  let clock = 40, round = 1, interval = 0, elapsed = 0, cpuWait = 1.15
  let finished = false, winner: number | undefined
  let message = words('Al centro del cuadrilátero', 'Meet in the ring')
  function finish(side?: Side) {
    winner = side === undefined ? undefined : slots[side].human
    finished = true
    message = side === undefined ? words('Empate', 'Draw') : words('Victoria de ' + slots[side].name, slots[side].name + ' wins')
    events.emit('win')
  }
  function command(side: Side, a: Action) {
    const f = fighters[side]
    if (finished || interval > 0 || f.cooldown > 0 || f.attack) return
    const action = a.kind === 'swing' ? 'jab' : a.kind
    if (action === 'block' || action === 'dodge') {
      const dodge = action === 'dodge', cost = dodge ? 14 : 6
      if (f.stamina < cost) return
      f.stamina -= cost; f.defense = action; f.cover = dodge ? 0.57 : 0.8
      f.offset = dodge ? (a.aim < 0 ? -0.65 : 0.65) : 0
      f.cooldown = f.cover + 0.18; f.anim = f.cover; f.pose = action
      return
    }
    const kind: Punch = action === 'hook' || action === 'uppercut' ? action : 'jab'
    const spec = punches[kind], p = clamp(a.power)
    if (f.stamina < spec.cost) { message = words('Recupera resistencia', 'Recover stamina'); return }
    f.stamina -= spec.cost
    const lead = spec.lead * (1.1 - p * .28)
    f.attack = { kind, delay: lead, aim: clamp(a.aim, -1, 1), power: p }
    f.pose = kind; f.anim = lead + .21; f.cooldown = lead + spec.recovery
    f.defense = ''; f.cover = 0
  }
  function impact(side: Side) {
    const f = fighters[side], target = fighters[opposite(side)], a = f.attack!
    f.attack = null
    const dodged = target.cover > 0 && target.defense === 'dodge' && (a.kind !== 'hook' || Math.abs(target.offset - a.aim) > 0.5)
    let damage = dodged ? 0 : punches[a.kind].damage * (0.45 + a.power * 0.55) * (0.82 + f.stamina / 560)
    const blocked = target.cover > 0 && target.defense === 'block'
    if (blocked) { damage *= a.kind === 'uppercut' ? 0.55 : 0.12; target.stamina = Math.max(0, target.stamina - 4) }
    target.hp = Math.max(0, target.hp - damage)
    if (damage > 2.5) {
      f.hits++
      target.recoil = Math.min(.38, .11 + damage * .018)
      target.anim = Math.max(target.anim, .25)
      if (!target.attack && !target.cover) target.pose = 'recoil'
    }
    message = dodged ? words('Esquiva', 'Dodge') : blocked ? words('Guardia', 'Guard') : words('Contacto · ' + slots[side].name, 'Contact · ' + slots[side].name)
    events.emit(damage > 2.5 ? 'hit' : 'miss')
  }
  function cpu() {
    const caution = Math.random(), other = fighters[0], f = fighters[1]
    if (other.attack && caution < difficulty) {
      command(1, { kind: caution < 0.4 ? 'block' : 'dodge', power: 0.6, aim: Math.random() - 0.5, spin: 0 })
    } else if (f.stamina > 25) {
      const r = Math.random()
      command(1, { kind: r < 0.45 ? 'jab' : r < 0.82 ? 'hook' : 'uppercut', power: 0.45 + difficulty * Math.random(), aim: Math.random() - 0.5, spin: 0 })
    }
    cpuWait = 0.34 + (1 - difficulty) * 0.54 + Math.random() * 0.36
  }
  function step(dt: number) {
    if (finished) return
    elapsed += dt
    if (interval > 0) { interval -= dt; return }
    clock = Math.max(0, clock - dt)
    for (const side of [0, 1] as Side[]) {
      const f = fighters[side]
      f.cooldown = Math.max(0, f.cooldown - dt); f.cover = Math.max(0, f.cover - dt); f.anim = Math.max(0, f.anim - dt)
      f.recoil *= Math.exp(-6 * dt)
      if (!f.cover) { f.defense = ''; f.offset *= Math.exp(-9 * dt) }
      if (!f.attack && !f.cover) f.stamina = Math.min(100, f.stamina + 12 * dt)
      if (f.attack) { f.attack.delay -= dt; if (f.attack.delay <= 0) impact(side) }
    }
    if (fighters.some(f => f.hp <= 0)) { finish(fighters[0].hp === fighters[1].hp ? undefined : fighters[0].hp > fighters[1].hp ? 0 : 1); return }
    if (slots[1].human < 0) { cpuWait -= dt; if (cpuWait <= 0) cpu() }
    if (!clock) {
      if (round === (config.mode === 'training' ? 1 : 3)) {
        const points = fighters.map(f => f.hits + f.hp / 10)
        finish(points[0] === points[1] ? undefined : points[0] > points[1] ? 0 : 1)
      } else {
        round++; interval = 2; clock = 40; message = words('Descanso', 'Round break')
        fighters.forEach(f => { f.stamina = Math.min(100, f.stamina + 30); f.attack = null; f.cover = 0 })
      }
    }
  }
  function frame(): GameFrame {
    const time = String(Math.ceil(clock)).padStart(2, '0')
    return {
      entities: fighters.map((f, i) => avatar('p' + i, slots[i], f.offset + Math.sin(elapsed * 1.4 + i) * 0.12,
        sideSign(i as Side) * ((f.attack ? 0.64 : 0.84) + f.recoil + Math.cos(elapsed * 1.7 + i) * 0.06), f.anim > 0 ? f.pose : '')),
      scores: fighters.map((f, i) => ({ label: slots[i].name, character:slots[i].character, value: '♥ ' + Math.ceil(f.hp) + ' · ⚡ ' + Math.round(f.stamina) })),
      status: words('Asalto ' + round + ' · 0:' + time, 'Round ' + round + ' · 0:' + time),
      hint: interval > 0 || finished || events.current ? message : words('Jab rápido, gancho potente. Bloquea o esquiva para recuperar tiempo.', 'Jab for speed, hook for power. Block or dodge to buy time.'),
      activePlayer: 0, finished, winner, event: events.current,
    }
  }
  return { act: (index, a) => { if (index >= 0 && index < slots.length && slots[index].human === index) command(index as Side, a) }, frame, step }
}
