import { useEffect, useRef } from 'react'
import { paintPortrait } from '../characters/face'
import { fallbackAppearance } from '../characters/catalog'
import { readTraits,type Appearance } from '../characters/profile'

export function AvatarPortrait({character,name}:{character?:Appearance;name:string}) {
  const canvas=useRef<HTMLCanvasElement>(null)
  useEffect(()=>{
    if(canvas.current) paintPortrait(canvas.current,readTraits(character??fallbackAppearance(name)))
  },[character,name])
  return <canvas ref={canvas} width={112} height={112} className="character-portrait" aria-hidden="true"/>
}
