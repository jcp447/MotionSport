import { useEffect, useRef } from 'react'
import { ArrowLeft, ArrowRight, RotateCcw, RotateCw } from 'lucide-react'
import type { Action, Lang } from '../core/types'
import { bowlingAdjustments } from '../core/bowling'

function AimButton({label,kind,sign,disabled,onAdjust}: {
  label:string
  kind:typeof bowlingAdjustments[number]
  sign:number
  disabled?:boolean
  onAdjust:(a:Action)=>void
}) {
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  const step = () => onAdjust({kind,power:0,aim:sign,spin:0})
  const stop = () => {clearTimeout(timer.current); timer.current=undefined}
  useEffect(()=>stop,[])
  useEffect(()=>{ if(disabled) stop() },[disabled])
  const Icon=kind==='bowl-shift' ? sign<0?ArrowLeft:ArrowRight : sign<0?RotateCcw:RotateCw
  return <button type="button" className="bowl-aim-button" disabled={disabled} aria-label={label}
    onPointerDown={e=>{
      if(e.button!==0) return
      e.currentTarget.setPointerCapture(e.pointerId)
      step()
      const repeat=()=>{ step(); timer.current=setTimeout(repeat,85) }
      timer.current=setTimeout(repeat,295)
    }}
    onPointerUp={stop} onPointerCancel={stop} onLostPointerCapture={stop} onBlur={stop}
    onClick={e=>{if(e.detail===0) step()}}
    onKeyDown={e=>{
      if(e.repeat && (e.key===' '||e.key==='Enter')) { e.preventDefault(); step() }
    }}><Icon size={28}/></button>
}

export function BowlingAim({lang,disabled,onAdjust}:{lang:Lang;disabled?:boolean;onAdjust:(a:Action)=>void}) {
  const es=lang==='es'
  return <div className="bowl-aim" aria-label={es?'Preparar el lanzamiento':'Set up the delivery'}>
    {bowlingAdjustments.map((kind,index)=><div className="bowl-aim-pair" key={kind}>
      <span>{index===0?(es?'Mover':'Move'):(es?'Girar':'Rotate')}</span>
      <AimButton kind={kind} sign={-1} label={index===0?(es?'Mover a la izquierda':'Move left'):(es?'Girar a la izquierda':'Turn left')} disabled={disabled} onAdjust={onAdjust}/>
      <AimButton kind={kind} sign={1} label={index===0?(es?'Mover a la derecha':'Move right'):(es?'Girar a la derecha':'Turn right')} disabled={disabled} onAdjust={onAdjust}/>
    </div>)}
  </div>
}
