import { useEffect, useRef, useState } from 'react'
import * as THREE from 'three'
import { Athlete } from '../render/actors'
import type { Appearance } from '../characters/profile'
import type { Entity, Lang } from '../core/types'
import type { TennisExpression } from '../core/tennisEvents'
import { AvatarPortrait } from './AvatarPortrait'

type Preview = { character:Appearance; view:number; closeup:boolean; animated:boolean; mood:TennisExpression }
export function CharacterPreview({character,name,lang}:{character:Appearance;name:string;lang:Lang}) {
  const canvas=useRef<HTMLCanvasElement>(null)
  const [unavailable,setUnavailable]=useState(false)
  const [closeup,setCloseup]=useState(false)
  const [mood,setMood]=useState<TennisExpression>('ready')
  const reduced=useRef(typeof matchMedia==='function' && matchMedia('(prefers-reduced-motion: reduce)').matches)
  const state=useRef<Preview>({character,view:0,closeup:false,animated:!reduced.current,mood})
  const drag=useRef<{x:number;angle:number;id:number}|null>(null)
  const t=(es:string,en:string)=>lang==='es'?es:en
  Object.assign(state.current,{character,closeup,mood})
  useEffect(()=>{
    const surface=canvas.current!
    let renderer:THREE.WebGLRenderer
    try {
      renderer=new THREE.WebGLRenderer({canvas:surface,antialias:true,alpha:false,powerPreference:'low-power'})
    } catch { setUnavailable(true); return }
    const scene=new THREE.Scene()
    scene.background=new THREE.Color('#d7e5df')
    const camera=new THREE.PerspectiveCamera(36,1,.05,12)
    const ambient=new THREE.HemisphereLight('#fff8eb','#9baab3',2.30)
    const main=new THREE.DirectionalLight('#fff9ec',1.72)
    main.position.set(-2.2,4,3.8)
    const fill=new THREE.DirectionalLight('#d7ebf3',.36)
    fill.position.set(3.2,2,1.8)
    const floor=new THREE.Mesh(new THREE.CircleGeometry(1.37,36),new THREE.MeshLambertMaterial({color:'#bccfc3'}))
    floor.rotation.x=-Math.PI*.5
    floor.position.y=-.018
    const shadow=new THREE.Mesh(new THREE.CircleGeometry(.33,24),new THREE.MeshBasicMaterial({color:'#819a89',transparent:true,opacity:.37}))
    shadow.rotation.x=-Math.PI*.5
    shadow.scale.set(1.17,.71,1)
    shadow.position.set(.085,-.009,-.071)
    scene.add(ambient,main,fill,floor,shadow)
    const material=new THREE.MeshLambertMaterial({vertexColors:true})
    const entity:Entity={kind:'player',id:'preview',x:0,y:0,z:0,yaw:0}
    let actor:Athlete|undefined, frame=0, rendered=-100, angle=0, targetY=1.04, distance=3.73
    const look=new THREE.Vector3()
    const resize=()=>{
      const {clientWidth:w,clientHeight:h}=surface
      if(w>0&&h>0) {
        renderer.setPixelRatio(Math.min(window.devicePixelRatio,1.6))
        renderer.setSize(w,h,false)
        camera.aspect=w/h
        camera.updateProjectionMatrix()
      }
    }
    const observer=new ResizeObserver(resize)
    observer.observe(surface)
    resize()
    function tick(now:number) {
      frame=requestAnimationFrame(tick)
      if(now-rendered<29) return
      const dt=Math.min(.09,(now-rendered)*.001)
      rendered=now
      const {character,view,closeup,animated,mood}=state.current
      if(!actor||entity.character!==character) {
        if(actor) {actor.removeFromParent();actor.disposeModel()}
        entity.character=character
        actor=new Athlete('tennis',entity,material,true)
        scene.add(actor)
      }
      entity.expression=mood
      actor.update(entity,dt,animated?now*.001:0,false)
      const delta=Math.atan2(Math.sin(view-angle),Math.cos(view-angle))
      angle=animated ? angle+delta*-Math.expm1(-dt*13) : view
      targetY=THREE.MathUtils.damp(targetY,closeup?1.64:1.04,animated?13:1000,dt)
      distance=THREE.MathUtils.damp(distance,closeup?1.48:3.72,animated?13:1000,dt)
      camera.position.set(Math.sin(angle)*distance,targetY+.19,Math.cos(angle)*distance)
      camera.lookAt(look.set(0,targetY,0))
      renderer.render(scene,camera)
    }
    const lost=(event:Event)=>{
      event.preventDefault()
      cancelAnimationFrame(frame)
      setUnavailable(true)
    }
    surface.addEventListener('webglcontextlost',lost)
    frame=requestAnimationFrame(tick)
    return ()=>{
      surface.removeEventListener('webglcontextlost',lost)
      cancelAnimationFrame(frame);observer.disconnect()
      actor?.disposeModel();material.dispose()
      floor.geometry.dispose();floor.material.dispose()
      shadow.geometry.dispose();shadow.material.dispose()
      renderer.dispose()
    }
  },[])
  return <div className="studio-preview" data-testid="character-preview">
    {unavailable?<div className="studio-preview-fallback"><AvatarPortrait character={character} name={name}/></div>:
      <canvas ref={canvas} aria-label={t('Vista tridimensional del personaje','3D character preview')}
        onPointerDown={e=>{drag.current={x:e.clientX,angle:state.current.view,id:e.pointerId};e.currentTarget.setPointerCapture(e.pointerId)}}
        onPointerMove={e=>{const start=drag.current;if(start?.id===e.pointerId) state.current.view=start.angle+(e.clientX-start.x)*.016}}
        onLostPointerCapture={()=>{drag.current=null}} />}
    <div className="studio-camera">
      <button type="button" onClick={()=>{state.current.view=0}} disabled={unavailable}>{t('Frente','Front')}</button>
      <button type="button" onClick={()=>{state.current.view=Math.PI*.5}} disabled={unavailable}>{t('Perfil','Side')}</button>
      <button type="button" onClick={()=>{state.current.view=Math.PI}} disabled={unavailable}>{t('Espalda','Back')}</button>
      <button type="button" onClick={()=>setCloseup(v=>!v)} disabled={unavailable}>{closeup?t('Cuerpo','Full body'):t('Cara','Face')}</button>
      <select aria-label={t('Expresión de vista previa','Preview expression')} value={mood} onChange={event=>setMood(event.target.value as TennisExpression)} disabled={unavailable}>
        <option value="ready">{t('Expresión natural','Resting expression')}</option>
        <option value="focus">{t('Concentración','Focus')}</option>
        <option value="happy">{t('Alegría','Joy')}</option>
        <option value="surprised">{t('Sorpresa','Surprise')}</option>
        <option value="celebrate">{t('Celebración','Celebration')}</option>
        <option value="frustrated">{t('Frustración','Frustration')}</option>
        <option value="defeat">{t('Decepción','Disappointment')}</option>
      </select>
    </div>
  </div>
}
