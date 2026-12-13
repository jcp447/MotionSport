import { useEffect, useState } from 'react'
import { paintPortrait } from '../characters/face'
import { fallbackAppearance } from '../characters/catalog'
import { readTraits,type Appearance } from '../characters/profile'

const portraits=new Map<string,string>()

function portrait(appearance:Appearance) {
  const key=appearance.d.join(',')
  const cached=portraits.get(key)
  if(cached) return cached
  const canvas=document.createElement('canvas')
  canvas.width=canvas.height=112
  paintPortrait(canvas,readTraits(appearance))
  const url=canvas.toDataURL()
  if(portraits.size>=64) portraits.delete(portraits.keys().next().value!)
  portraits.set(key,url)
  return url
}

export function AvatarPortrait({character,name}:{character?:Appearance;name:string}) {
  const [image,setImage]=useState<string>()
  useEffect(()=>setImage(portrait(character??fallbackAppearance(name))),[character,name])
  return <img src={image} alt="" className="character-portrait" aria-hidden="true" width="112" height="112"/>
}
