import { characterCatalog, type CatalogCharacter } from './catalog'
import { appearance, kitColors, normalizeAppearance, randomInteger, type Appearance } from './profile'

export type CharacterDraft = { name:string; hand:'right'|'left'; character:Appearance }
export type SavedCharacter = CharacterDraft & { key:string }
export type CharacterLibrary = { selected:string|null; profiles:SavedCharacter[] }
const storageKey='motionsport:characters'
const sessionKey='motionsport:session-avatar'
const blank:CharacterLibrary={selected:null,profiles:[]}

export function readLibrary():CharacterLibrary {
  try {
    const data=JSON.parse(localStorage.getItem(storageKey)??'null')
    if(!data || data.version!==1 || !Array.isArray(data.profiles)) return blank
    const profiles:SavedCharacter[]=[]
    for(const entry of data.profiles) {
      const character=normalizeAppearance(entry?.character)
      if(character&&typeof entry.key==='string'&&typeof entry.name==='string') profiles.push({
        key:entry.key,name:entry.name.slice(0,24),hand:entry.hand==='left'?'left':'right',character,
      })
    }
    return {selected:profiles.some(p=>p.key===data.selected)?data.selected:null,profiles}
  } catch { return blank }
}
export function writeLibrary(library:CharacterLibrary) {
  try { localStorage.setItem(storageKey,JSON.stringify({version:1,...library}));return true }
  catch { return false }
}
export function saveCharacter(library:CharacterLibrary,draft:CharacterDraft,key?:string):CharacterLibrary {
  const profile={...draft,name:draft.name.trim().slice(0,24),key:key??crypto.randomUUID()}
  return {selected:profile.key,profiles:[profile,...library.profiles.filter(p=>p.key!==profile.key)]}
}
export function sessionCharacter(next=false,exclude?:string):CatalogCharacter {
  if(!next) {
    try {
      const current=sessionStorage.getItem(sessionKey)
      const found=characterCatalog.find(p=>p.id===current)
      if(found) return found
    } catch { /* Browsing mode can disable local storage. */ }
  }
  const pool=characterCatalog.filter(p=>p.id!==exclude)
  const random=pool[randomInteger(pool.length)]
  try { sessionStorage.setItem(sessionKey,random.id) } catch { /* Session still works in memory. */ }
  return random
}
export function starterCharacter(name:string,hand:CharacterDraft['hand'],avatar?:'man'|'woman',color?:string):CharacterDraft {
  const shirt=kitColors.indexOf(color??'')
  return { name,hand,character:appearance({body:avatar==='woman'?1:0,hair:avatar==='woman'?6:2,
    shirt:shirt>=0?shirt:2}) }
}
