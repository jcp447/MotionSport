import {useEffect,useRef,useState} from 'react'
import {BodyFusion,type Detection} from '../motion/body'
import type {GameConfig,Lang,Entity} from '../core/types'
import type {Vec3} from '../motion/types'
import './bodyCamera.css'
import {CameraBudget} from '../motion/cameraBudget'

const bones=[[0,7],[0,8],[11,12],[11,13],[12,14],[13,15],[14,16],[15,17],[16,18],[15,19],[16,20],
  [15,21],[16,22],[11,23],[12,24],[23,24],[23,25],[24,26],[25,27],[26,28],[27,29],[28,30],[29,31],[30,32]]
const colors=['#dfff59','#54e7ff','#ff9bcf','#ffb651','#dab1ff','#92ffbd']
function draw(canvas:HTMLCanvasElement,video:HTMLVideoElement,people:Detection[],ids:Map<Detection,number>,config:Pick<GameConfig,'players'>){
  const ctx=canvas.getContext('2d')
  if(!ctx)return
  const w=480,h=Math.round(w*video.videoHeight/video.videoWidth)
  if(canvas.width!==w||canvas.height!==h){canvas.width=w;canvas.height=h}
  ctx.translate(w,0)
  ctx.scale(-1,1)
  ctx.drawImage(video,0,0,w,h)
  ctx.resetTransform()
  ctx.lineWidth=3
  ctx.font='bold 17px sans-serif'
  for(const person of people){
    const id=ids.get(person)
    const p=person.image.map(v=>({x:(1-v.x)*w,y:v.y*h,ok:v.visibility>=.6}))
    const color=id===undefined?'#ccc':colors[id%colors.length]
    const neck={x:(p[11].x+p[12].x)/2,y:(p[11].y+p[12].y)/2,ok:p[11].ok&&p[12].ok}
    p.push(neck)
    for(const [a,b] of [...bones,[0,33]]){
      const ok=p[a].ok&&p[b].ok
      ctx.setLineDash(ok?[]:[4,5])
      ctx.strokeStyle=ok?color:'#f59d65'
      ctx.beginPath()
      ctx.moveTo(p[a].x,p[a].y)
      ctx.lineTo(p[b].x,p[b].y)
      ctx.stroke()
    }
    ctx.setLineDash([])
    p.forEach(({x,y,ok},i)=>{
      if(i>0&&i<7)return
      ctx.fillStyle=ok?color:'#ff654c'
      ctx.strokeStyle='#162b32'
      ctx.beginPath()
      ctx.arc(x,y,4,0,Math.PI*2)
      ctx.stroke()
      ctx.fill()
    })
    if(id!==undefined){
      const x=Math.min(w-118,Math.max(4,neck.x-46)),y=Math.max(22,p[0].y-24)
      ctx.fillStyle='#132927dd'
      ctx.fillRect(x,y-18,116,24)
      ctx.fillStyle=color
      ctx.fillText(config.players[id].name,x+5,y,106)
    }
  }
}

interface Metrics {
  ms:number;hz:number;capture:number;preview:number;inference:number;dropped:number
  resolution:string;last:number;delegate:string;hardwareTime:boolean
}
function capture(body:BodyFusion,config:Pick<GameConfig,'players'>,canvas:()=>HTMLCanvasElement|null,
    report:(metrics:Metrics)=>void,failed:()=>void){
  const video=document.createElement('video')
  video.muted=true
  video.playsInline=true
  let worker:Worker|undefined,stream:MediaStream|undefined,stopped=false,raf=0,timer=0
  const budget=new CameraBudget()
  let videoFrame=0,lastVideo=-1,lastPaint=-Infinity,ready=false,stalls=0
  let people:Detection[]=[],ids=new Map<Detection,number>()
  let started=performance.now(),frames=0,poses=0,paints=0,changing=false
  const metrics:Metrics={ms:0,hz:0,capture:0,preview:0,inference:0,dropped:0,
    resolution:'',last:0,delegate:'CPU',hardwareTime:false}
  function stop(){
    stopped=true
    clearInterval(monitor)
    cancelAnimationFrame(raf)
    if(videoFrame)video.cancelVideoFrameCallback(videoFrame)
    clearTimeout(timer)
    worker?.terminate()
    stream?.getTracks().forEach(t=>t.stop())
    video.srcObject=null
    body.clear()
  }
  function fail(){
    if(!stopped){console.warn("Body camera unavailable");stop();failed()}
  }
  function schedule(){
    if(typeof video.requestVideoFrameCallback==='function')
      videoFrame=video.requestVideoFrameCallback(tick)
    else raf=requestAnimationFrame(tick)
  }
  function tick(_:number,meta?:VideoFrameCallbackMetadata){
    if(stopped)return
    schedule()
    const media=meta?.mediaTime??video.currentTime
    if(video.readyState<2||media===lastVideo||!video.videoWidth)return
    lastVideo=media
    const now=performance.now()
    const stamp=meta?.captureTime
    metrics.hardwareTime=stamp!==undefined&&stamp>0&&stamp<=now
    const at=metrics.hardwareTime?stamp!:Math.min(meta?.presentationTime??now,now)
    frames++
    // Always draw live video. Overlay only recently accepted landmarks.
    const view=canvas()
    if(view&&now-lastPaint>=30){
      draw(view,video,now-metrics.last<250?people:[],ids,config)
      paints++
      lastPaint=now
    }
    if(!ready)return
    if(now-at>250){budget.dropped++;return}
    if(!budget.begin(now))return
    timer=window.setTimeout(fail,metrics.delegate==='GPU'?16000:6000)
    const w=Math.min(video.videoWidth,budget.width)
    const h=Math.round(w*video.videoHeight/video.videoWidth)
    const bitmap=w===video.videoWidth?createImageBitmap(video):
      createImageBitmap(video,{resizeWidth:w,resizeHeight:h,resizeQuality:'low'})
    bitmap.then(image=>{
      if(stopped){image.close();return}
      if(performance.now()-at>250){
        image.close()
        clearTimeout(timer)
        budget.dropped++
        budget.finish(performance.now(),body.gameHz)
        return
      }
      metrics.resolution=video.videoWidth+'×'+video.videoHeight+' → '+image.width+'×'+image.height
      worker!.postMessage({image,time:at},[image])
    }).catch(fail)
  }
  const monitor=window.setInterval(()=>{
    if(stopped)return
    const now=performance.now(),elapsed=now-started
    if(elapsed>=950){
      metrics.capture=frames*1000/elapsed
      metrics.preview=paints*1000/elapsed
      metrics.hz=poses*1000/elapsed
      started=now
      frames=poses=paints=0
    }
    if(ready)report({...metrics,dropped:budget.dropped})
  },250)
  async function start(){
    if(!window.isSecureContext||!window.OffscreenCanvas||!window.createImageBitmap)throw Error()
    stream=await navigator.mediaDevices.getUserMedia({video:{facingMode:'user',width:{ideal:640},height:{ideal:480},frameRate:{ideal:30,max:30}},audio:false})
    if(stopped){stop();return}
    const track=stream.getVideoTracks()[0]
    track.onended=fail
    video.srcObject=stream
    await video.play()
    if(stopped)return
    schedule()
    worker=new Worker(new URL(import.meta.env.BASE_URL+'downloads/body/pose.js',location.origin))
    worker.onerror=fail
    timer=window.setTimeout(fail,45000)
    worker.onmessage=({data})=>{
      if(stopped||data.error)return fail()
      clearTimeout(timer)
      if(data.ready){
        if(budget.busy)budget.dropped++
        budget.busy=false
        ready=true
        metrics.delegate=data.delegate??'CPU'
        return
      }
      const now=performance.now()
      const old=budget.width
      budget.finish(now,body.gameHz)
      metrics.ms=now-data.time
      metrics.inference=data.inference??metrics.ms
      if(old!==budget.width&&!changing&&track.applyConstraints){
        changing=true
        track.applyConstraints({width:{ideal:budget.width},height:{ideal:budget.width*.75},
          frameRate:{ideal:30,max:30}}).catch(()=>{}).finally(()=>{changing=false})
      }
      if(metrics.ms>250||data.time<=metrics.last){
        budget.dropped++
        if(++stalls>16)fail()
        return
      }
      stalls=0
      poses++
      metrics.last=data.time
      people=data.people
      ids=body.ingest(people,data.time)
    }
    worker.postMessage({players:body.count,gpu:new URLSearchParams(location.search).get('bodyGPU')==='1'})
  }
  start().catch(fail)
  return stop
}
const fmt=(v?:Vec3)=>v?[v.x,v.y,v.z].map(x=>x.toFixed(2)).join(' '):'—'

export function useBodyCamera(config:Pick<GameConfig,'players'>,lang:Lang,finished:boolean,paused:boolean,details:boolean,enabled:boolean,setEnabled:(v:boolean)=>void,resume:()=>void,failed:()=>void,handsFree=false){
  const t=(es:string,en:string)=>lang==='es'?es:en
  const [body]=useState(()=>new BodyFusion(config.players.length))
  const callbacks=useRef({resume,failed})
  callbacks.current={resume,failed}
  const [calibrating,calibrate]=useState(enabled)
  const [countdown,count]=useState(0)
  const [error,setError]=useState(false)
  const [show,setShow]=useState(true),[left,setLeft]=useState(false),[size,setSize]=useState(21)
  const [stats,setStats]=useState<Metrics & {next:number}>()
  const view=useRef<HTMLCanvasElement>(null)
  const entities=useRef<Entity[]>([])
  useEffect(()=>{
    if(!enabled||finished)return
    setStats(undefined)
    const stop=capture(body,config,()=>view.current,metrics=>{
      setStats({...metrics,next:body.next})
    },()=>{callbacks.current.failed();callbacks.current.resume();setError(true)})
    const leave=()=>{stop();callbacks.current.failed()}
    const hidden=()=>{if(document.hidden)leave()}
    document.addEventListener('visibilitychange',hidden)
    window.addEventListener('pagehide',leave)
    return ()=>{
      document.removeEventListener('visibilitychange',hidden)
      window.removeEventListener('pagehide',leave)
      stop()
    }
  },[body,config,enabled,finished])

  useEffect(()=>{
    if(!paused||!enabled){calibrate(false);count(0);return}
    if(!calibrating)return
    let since=0
    const id=window.setInterval(()=>{
      const now=performance.now()
      const stable=body.next===-1&&[...body.tracks.values()].every(t=>!t.lost&&now-t.at<390&&
        Math.abs(t.vx)<.00025&&Math.abs(t.center.y-t.calibration.origin.y)<.06&&Math.abs(t.center.x-t.calibration.origin.x)<.09)
      if(!stable){since=0;count(0);return}
      since ||= now
      const left=Math.ceil((2000-now+since)/1000)
      count(left)
      if(left<=0){calibrate(false);callbacks.current.resume()}
    },100)
    return ()=>clearInterval(id)
  },[body,paused,enabled,calibrating])
  const next=stats?.next??0
  const prompt=countdown>0?t('Reanudando en ','Resuming in ')+countdown:body.lowerHands?t('Bajad las manos para volver a vincular','Lower hands to link again'):!stats?t('Iniciando cámara…','Starting camera…'):next>=0?
    config.players[next]?.name+(handsFree?t(' · Levanta una mano',' · Raise one hand'):t(' · Levanta solo la mano del mando',' · Raise only your controller hand')):
    t('Seguimiento activo','Tracking active')
  const preview=<canvas ref={view} aria-label={t('Postura en directo','Live body pose')}/>
  const settings=<div className="camera-settings">
    <label><input type="checkbox" checked={enabled} onChange={e=>{
      setStats(undefined);setError(false);calibrate(e.target.checked);setEnabled(e.target.checked)
    }}/>{t('Seguimiento corporal con cámara','Camera body tracking')}</label>
    <small>{t('Solo en esta consola, sin grabar. Colócate de frente y muestra las rodillas si puedes.','Local only, no recording. Face the camera with your knees in view if possible.')}</small>
    {enabled&&<>
      {paused&&preview}<b>{prompt}</b>
      <label><input type="checkbox" checked={show} onChange={()=>setShow(!show)}/>{t('Ver minicámara','Show camera')}</label>
      <label><input type="checkbox" checked={left} onChange={()=>setLeft(!left)}/>{t('Esquina izquierda','Left corner')}</label>
      <label>{t('Tamaño','Size')} <input type="range" min="14" max="33" value={size} onChange={e=>setSize(+e.target.value)}/></label>
      <button className="btn quiet" onClick={()=>{body.clear();count(0);calibrate(true);setStats(undefined)}}>{t('Recalibrar','Recalibrate')}</button>
    </>}
    {error&&<small role="alert">{t('Cámara no disponible. Revisa permisos y compatibilidad. Puedes seguir con el mando.','Camera unavailable. Check permissions and compatibility. Controller still works.')}</small>}
  </div>
  const overlay=enabled&&!finished&&!paused&&<div className="body-view" style={{[left?'left':'right']:'1%',width:size+'%'}}>
    {show&&preview}
    {(next>=0||!show)&&<span>{show?prompt:t('● Cámara','● Camera')}</span>}
  </div>
  const diagnostics=enabled&&details&&stats&&<div className="game-diagnostics">
    <strong>{prompt} · Pose Lite {stats.delegate} · {stats.resolution}
      <br/>FPS {t('juego / cámara / vista / pose','game / camera / preview / pose')} {[body.gameHz,stats.capture,stats.preview,stats.hz].map(n=>n.toFixed(1)).join(' / ')}
      <br/>{t('Inferencia','Inference')} {stats.inference.toFixed(1)} ms · {t('Latencia','Latency')} {stats.hardwareTime?'':'≈'}{stats.ms.toFixed()} ms · {t('Edad','Age')} {stats.last?(performance.now()-stats.last).toFixed():'—'} ms · {t('Descartados','Dropped')} {stats.dropped} · {t('Pérdidas / recuperaciones','Losses / recoveries')} {body.losses}/{body.recoveries}</strong>
    {[...body.tracks].map(([i,tr])=>{
      const v=tr.value,q=body.phones.get(i)?.pose.q
      const e=entities.current.find(e=>e.body===v)
      const hand=e?.arm??e?.hands?.find(a=>a.hand===v.hand)
      const f=hand&&{x:(hand.wrist.x-hand.shoulder.x),y:hand.wrist.y-hand.shoulder.y,z:hand.wrist.z-hand.shoulder.z}
      const measure=v[v.hand]
      return <div key={i}>{config.players[i].name} · {tr.lost?'⚠':'●'} · {v.hand} · q {fmt(q)} {q?.w.toFixed(2)}
        <br/>Yaw / pitch / roll ° {[v.turn,v.lean,v.tilt].map(x=>Math.round(x*180/Math.PI)).join(' / ')} · {t('Flexión','Bend')} {Math.round(v.crouch*100)} cm · {tr.reason}
        <br/>{t('Sin filtrar','Raw')} L {fmt(tr.target.left)} · R {fmt(tr.target.right)}
        <br/>{t('Filtrado','Filtered')} L {fmt(v.left)} · R {fmt(v.right)} · {t('Distancia relativa','Relative range')} ×{v.range.toFixed(2)}
        <br/>{t('Alcance fusionado','Fused reach')} {fmt(f)} · Δ {f?Math.hypot(f.x-measure.x,f.y-measure.y,f.z-measure.z).toFixed(2):'—'} m
        <br/>{t('Confianza por punto','Joint confidence')} {tr.points.map((p,j)=>j+'·'+Math.round(p.visibility*100)+'%').join(' ')}</div>
    })}
  </div>
  return {body,settings,overlay,diagnostics,entities}
}
