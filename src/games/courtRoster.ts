import type { GameConfig } from '../core/types'

const courtNames = {
  man: ['Matt','Leonard','Nico','Bruno','Elián','Dario','Jules','Álex','Raúl','Óscar','Emilio','Mateo'],
  woman: ['Lucía','Vera','Alba','Nora','Irene','Ada','Inés','Maya','Lina','Sara','Lola','Clara'],
} as const

/** Keep each court roster unique and rotate the previous match's opponents. */
export function makeOpponentPicker() {
  let lastOpponents = new Set<string>()
  return function selectOpponents(config: GameConfig, count: number) {
    const claimed = new Set(config.players.map(p=>p.name.toLowerCase()))
    const choices = (['man','woman'] as const).flatMap(avatar =>
      courtNames[avatar].filter(name=>!claimed.has(name.toLowerCase()) && !lastOpponents.has(name))
        .map(name=>({name,avatar})))
    const roster = []
    for (let i=config.players.length; i<count; i++) {
      const [sample] = crypto.getRandomValues(new Uint32Array(1))
      roster.push(choices.splice(sample%choices.length,1)[0])
    }
    if (roster.length) lastOpponents = new Set(roster.map(p=>p.name))
    return roster
  }
}
