export type Choice = readonly [spanish: string, english: string]
const options = (...values: Choice[]) => values
export const skinColors = ['#fae0c3','#f0c79e','#e7af83','#d8986a','#bc7e54','#97613e','#754a35','#523329']
export const hairColors = ['#251d22','#49302b','#704736','#a45639','#d79353','#eac485','#a8a0a5','#514075','#b96870']
export const irisColors = ['#30262a','#5f4331','#826744','#3c6d5f','#497892','#777488','#a97543']
export const kitColors = ['#c7444a','#3668ad','#40856c','#dfad43','#df793e','#cc7393','#7856a0','#ede5d8','#30303c','#666b76','#82604c','#3d9297']
export const lipColors = ['#653a40','#87434f','#9f4d5b','#ad6964','#604650']
export const headOptions = options(['Ovalada','Oval'],['Redonda','Round'],['Alargada','Long'],['Rectangular','Rounded rectangle'],
  ['Cuadrada','Soft square'],['Triangular','Triangle'],['Mandíbula ancha','Broad jaw'],['Barbilla estrecha','Narrow chin'],['Mejillas llenas','Full cheeks'])
export const hairOptions = options(['Calva','Bald'],['Rapado','Buzz cut'],['Corto con raya','Short part'],['Flequillo de lado','Side fringe'],
  ['Ondulado corto','Short waves'],['Rizado','Curly'],['Media melena','Bob'],['Largo liso','Long straight'],['Largo ondulado','Long waves'],
  ['Coleta','Ponytail'],['Entradas','Receding'],['Flequillo recto','Straight fringe'],['Raya central','Centre part'],['Peinado hacia atrás','Slicked back'],['Moños dobles','Twin buns'],['Moño alto','High bun'])
export const eyeOptions = options(['Circulares','Round'],['Ovalados','Oval'],['Estrechos','Narrow'],['Curvados','Curved'],
  ['Horizontales','Horizontal'],['Angulares','Angled'],['Pequeños','Small'],['Amables','Kind'])
export const browOptions = options(['Rectas','Straight'],['Arqueadas','Arched'],['Inclinadas','Slanted'],['Angulares','Angular'],['Cortas','Short'],['Largas','Long'])
export const noseOptions = options(['Redonda','Round'],['Ovalada','Oval'],['Triangular','Triangle'],['Puntiaguda','Pointed'],['Ancha','Wide'],['Estrecha','Narrow'],['Pequeña','Small'],['Alargada','Long'])
export const mouthOptions = options(['Sonrisa','Smile'],['Neutra','Neutral'],['Pequeña','Small'],['Abierta','Open'],['Recta','Straight'],
  ['Triste','Sad'],['Labios','Lips'],['Con dientes','Toothy smile'])
export const glassesOptions = options(['Sin gafas','None'],['Redondas','Round'],['Ovaladas','Oval'],['Rectangulares','Rectangle'],
  ['Cuadradas','Square'],['Grandes','Large'],['Pequeñas','Small'])
export const beardOptions = options(['Sin barba','None'],['Barba corta','Short beard'],['Barba completa','Full beard'],['Perilla','Goatee'],['Patillas','Sideburns'])
export const moustacheOptions = options(['Sin bigote','None'],['Fino','Thin'],['Arqueado','Curved'],['Ancho','Wide'])
export const clothingOptions = options(['Liso','Plain'],['Polo','Polo'],['Ribete deportivo','Sports trim'],['Emblema','Emblem'],['Chaqueta','Track jacket'],['Top de pista','Track top'])

type FieldDefinition = readonly [min: number, max: number, fallback: number]
const amount: FieldDefinition = [-4,4,0]
const index = (list: readonly unknown[], fallback = 0): FieldDefinition => [0,list.length-1,fallback]
/** Field order is part of wire v1. Append new fields only in a new version. */
export const fields = {
  body:[0,1,0], height:amount, build:amount, head:index(headOptions), skin:index(skinColors,2),
  jaw:amount, cheeks:amount, hair:index(hairOptions,2), hairColor:index(hairColors,1),
  eyes:index(eyeOptions,1), eyeColor:index(irisColors), eyeSize:amount, eyeGap:amount, eyeY:amount, eyeTilt:amount,
  brows:index(browOptions,1), browColor:index(hairColors,1), browWeight:amount, browSize:amount, browGap:amount, browY:amount, browTilt:amount,
  nose:index(noseOptions), noseSize:amount, noseY:amount, mouth:index(mouthOptions), mouthSize:amount, mouthY:amount,mouthColor:index(lipColors),
  ears:[0,2,1], beard:index(beardOptions), moustache:index(moustacheOptions), glasses:index(glassesOptions),
  glassesColor:index(kitColors,8), freckles:[0,1,0], mole:[0,2,0], wrinkles:[0,1,0], makeup:[0,2,0],
  shirt:index(kitColors,2), lower:index(kitColors,8), clothes:index(clothingOptions),
  detailSize:amount, detailY:amount, beardColor:index(hairColors,1), glassesSize:amount, glassesY:amount, lens:[0,3,0],
  footwear:index(kitColors,7), sole:index(kitColors,8), trim:index(kitColors,7), pants:[0,2,0], accessory:[0,3,0],
} as const satisfies Record<string,FieldDefinition>
export type Field = keyof typeof fields
export type Traits = Record<Field,number>
const keys = Object.keys(fields) as Field[]
const fieldIndex = new Map(keys.map((key,i)=>[key,i]))

export type Appearance = Readonly<{ v: 2; d: readonly number[]; id?: string }>
export function appearance(values: Partial<Traits> = {}, id?: string): Appearance {
  return {v:2,d:keys.map(key=>{
    const [min,max,fallback]=fields[key]
    const value=values[key]
    return typeof value==='number' && Number.isFinite(value) ? Math.min(max,Math.max(min,Math.round(value))) : fallback
  }),...(id ? {id} : {})}
}
export const readTraits = (profile: Appearance): Traits => Object.fromEntries(keys.map((key,i)=>[key,profile.d[i]])) as Traits
export function updateTrait(profile: Appearance, field: Field, value: number): Appearance {
  const values=readTraits(profile)
  values[field]=value
  return appearance(values)
}
export function normalizeAppearance(value: unknown): Appearance | undefined {
  if (!value || typeof value!=='object') return
  const p=value as {v?:unknown;d?:unknown;id?:unknown}
  const versionLength=p.v===1?keys.indexOf('footwear'):p.v===2?keys.length:0
  if(!versionLength || !Array.isArray(p.d) || p.d.length!==versionLength) return
  const data=p.d
  if(!keys.slice(0,versionLength).every((key,i)=>Number.isInteger(data[i])&&data[i]>=fields[key][0]&&data[i]<=fields[key][1])) return
  if(p.id!==undefined&&(typeof p.id!=='string'||!/^ms-[a-z0-9-]{1,24}$/.test(p.id))) return
  return {v:2,d:keys.map((key,i)=>data[i]??fields[key][2]),...(typeof p.id==='string' ? {id:p.id} : {})}
}
export function trait(profile: Appearance,key: Field) { return profile.d[fieldIndex.get(key)!] }
export const shirtColor = (profile: Appearance) => kitColors[trait(profile,'shirt')]
export const bodyType = (profile: Appearance): 'woman'|'man' => trait(profile,'body')===1 ? 'woman' : 'man'
export function randomInteger(length:number) {
  return crypto.getRandomValues(new Uint32Array(1))[0] % length
}
