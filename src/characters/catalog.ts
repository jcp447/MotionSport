import { appearance, bodyType, fields, randomInteger, shirtColor, type Appearance, type Field, type Traits } from './profile'

/** Designed silhouettes, arranged as one stable catalogue for every sport. */
const designs: readonly (readonly [string,string,Partial<Traits>])[] = [
  ['alma','Alma',{body:1,skin:3,head:0,hair:9,hairColor:0,eyes:3,brows:1,mouth:7,clothes:1,shirt:0,freckles:1,height:2}],
  ['bruno','Bruno',{skin:4,head:6,hair:1,eyes:4,brows:3,browWeight:3,nose:4,beard:2,shirt:1,build:3}],
  ['celia','Celia',{body:1,skin:0,head:7,hair:11,hairColor:4,eyes:0,eyeColor:3,glasses:1,mouth:2,shirt:2,height:-2}],
  ['dante','Dante',{skin:6,head:3,hair:5,eyes:5,brows:4,nose:2,mouth:7,shirt:3,height:4}],
  ['ema','Ema',{body:1,skin:2,head:4,hair:6,hairColor:7,eyes:2,brows:0,nose:5,glasses:3,shirt:4,build:2}],
  ['fabian','Fabián',{skin:1,head:2,hair:10,hairColor:6,eyes:6,brows:5,nose:7,moustache:1,wrinkles:1,shirt:5}],
  ['gala','Gala',{body:1,skin:5,head:0,hair:7,hairColor:1,eyes:1,eyeTilt:2,mouth:6,shirt:6,height:1,mole:2}],
  ['hector','Héctor',{skin:3,head:5,hair:13,hairColor:0,eyes:2,brows:3,nose:3,beard:3,shirt:7,height:3}],
  ['ines','Inés',{body:1,skin:1,head:8,hair:8,hairColor:5,eyes:7,mouth:0,freckles:1,shirt:8,build:2}],
  ['juno','Juno',{skin:7,head:1,hair:0,eyes:4,brows:2,glasses:5,moustache:3,shirt:9,build:4,height:-1}],
  ['kai','Kai',{skin:2,head:3,hair:3,hairColor:0,eyes:4,brows:2,nose:5,mouth:4,shirt:10,height:2}],
  ['lea','Lea',{body:1,skin:0,head:2,hair:12,hairColor:3,eyes:1,eyeColor:4,brows:5,nose:7,glasses:2,shirt:11,height:4}],
  ['maia','Maia',{body:1,skin:6,head:8,hair:5,hairColor:1,eyes:7,mouth:3,mole:1,shirt:3,build:3}],
  ['nil','Nil',{skin:0,head:7,hair:4,hairColor:3,eyes:0,eyeColor:3,nose:6,freckles:1,shirt:4,height:-2}],
  ['odette','Odette',{body:1,skin:4,head:5,hair:12,hairColor:0,eyes:5,brows:2,makeup:2,shirt:5,height:3}],
  ['pablo','Pablo',{skin:4,head:8,hair:2,hairColor:2,eyes:3,brows:5,nose:4,moustache:2,shirt:6,build:4}],
  ['queralt','Queralt',{body:1,skin:1,head:3,hair:9,hairColor:4,eyes:2,eyeColor:4,mouth:1,glasses:4,shirt:7}],
  ['ravi','Ravi',{skin:5,head:4,hair:3,eyes:6,nose:2,beard:1,moustache:1,shirt:8,height:2}],
  ['samira','Samira',{body:1,skin:7,head:2,hair:8,hairColor:0,eyes:5,brows:0,mouth:6,shirt:9,height:3}],
  ['teo','Teo',{skin:2,head:1,hair:11,hairColor:3,eyes:6,brows:4,nose:6,glasses:6,freckles:1,shirt:10,height:-3}],
  ['uma','Uma',{body:1,skin:3,head:6,hair:1,hairColor:1,eyes:0,brows:1,mouth:7,shirt:11,build:3}],
  ['vera','Vera',{body:1,skin:0,head:7,hair:6,hairColor:6,eyes:3,brows:1,glasses:1,wrinkles:1,shirt:0,height:-1}],
  ['wil','Wil',{skin:1,head:2,hair:0,eyes:2,brows:0,nose:7,mouth:5,beard:4,shirt:1,height:4}],
  ['ximena','Ximena',{body:1,skin:4,head:4,hair:7,hairColor:2,eyes:7,eyeColor:2,mouth:6,makeup:1,shirt:2}],
  ['yago','Yago',{skin:2,head:6,hair:10,hairColor:3,eyes:3,brows:2,nose:3,moustache:2,shirt:4,build:2}],
  ['zora','Zora',{body:1,skin:6,head:5,hair:4,hairColor:7,eyes:5,eyeColor:5,mouth:4,glasses:2,shirt:5,height:-1}],
  ['rui','Rui',{skin:3,head:0,hair:13,eyes:1,eyeColor:2,brows:3,shirt:7,beard:3,height:1}],
  ['nadir','Nadir',{skin:7,head:7,hair:5,eyes:4,eyeTilt:-2,nose:5,mouth:2,shirt:0,height:3}],
  ['luz','Luz',{body:1,skin:2,head:1,hair:3,hairColor:8,eyes:0,brows:4,mouth:0,glasses:5,shirt:6,build:2}],
  ['mar','Mar',{body:1,skin:1,head:8,hair:11,hairColor:2,eyes:1,eyeColor:4,mole:1,nose:2,shirt:11,height:-1}],
  ['ibai','Ibai',{skin:5,head:4,hair:12,hairColor:0,eyes:2,brows:5,nose:4,beard:2,shirt:2,height:2}],
  ['sira','Sira',{body:1,skin:5,head:3,hair:9,hairColor:3,eyes:7,mouth:7,freckles:1,shirt:3,height:-2}],
]
export const characterCatalog = designs.map(([slug,name,values],i)=>{
  const character=appearance({lower:8,footwear:i%3===0?7:values.shirt,trim:[7,8,3,11][i%4],pants:i%3,accessory:i%5===0?1:0,clothes:i%4,beardColor:values.hairColor??1,browColor:values.hairColor??1,...values},'ms-'+slug)
  return {id:character.id!,name,color:shirtColor(character),avatar:bodyType(character),character}
})
export type CatalogCharacter = typeof characterCatalog[number]

export function randomAppearance(): Appearance {
  const base=characterCatalog[randomInteger(characterCatalog.length)].character.d
  const traits:Partial<Traits>={}
  for(const [i,key] of (Object.keys(fields) as Field[]).entries()) traits[key]=base[i]
  for(const key of ['body','head','skin','hair','hairColor','eyes','eyeColor','brows','nose','mouth','shirt','lower','clothes','footwear','sole','trim','pants','accessory'] as const) {
    traits[key]=randomInteger(fields[key][1]+1)
  }
  traits.height=randomInteger(7)-3
  traits.build=randomInteger(7)-3
  traits.browColor=traits.hairColor
  traits.beardColor=traits.hairColor
  return appearance(traits)
}
export function fallbackAppearance(name:string, avatar?:'man'|'woman') {
  let hash=0
  for(const char of name) hash=(Math.imul(hash,31)+char.charCodeAt(0))>>>0
  const choices=avatar ? characterCatalog.filter(p=>p.avatar===avatar) : characterCatalog
  return choices[hash%choices.length].character
}
