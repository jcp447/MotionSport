import { characterCatalog, type CatalogCharacter } from '../characters/catalog'
import { randomInteger } from '../characters/profile'
import type { GameConfig } from '../core/types'

/** Roster sampling never advances the sport's random stream for decisions or physics. */
export function makeOpponentPicker() {
  let previous = new Set<string>()
  return function selectOpponents(config: GameConfig, count: number) {
    const claimed = new Set(config.players.map(p=>p.name.toLowerCase()))
    const claimedIds = new Set(config.players.map(p=>p.character?.id))
    const pool=characterCatalog.filter(p=>!claimedIds.has(p.id)&&!claimed.has(p.name.toLowerCase()))
    const fresh=pool.filter(p=>!previous.has(p.id))
    const choices=fresh.length>=count-config.players.length?fresh:pool
    const roster:CatalogCharacter[]=[]
    for(let i=config.players.length;i<count;i++) roster.push(choices.splice(randomInteger(choices.length),1)[0])
    if(roster.length) previous=new Set(roster.map(p=>p.id))
    return roster
  }
}
