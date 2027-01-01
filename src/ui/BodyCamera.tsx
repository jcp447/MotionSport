import {cameras} from '../motion/cameraManager'
import {useEffect,useRef,useState} from 'react'
import {BodyFusion,type Detection} from '../motion/body'
import type {GameConfig,Lang,Entity} from '../core/types'
import type {Vec3} from '../motion/types'
import './bodyCamera.css'
import {CameraBudget} from '../motion/cameraBudget'
import {browserEnvironment,cameraErrorText,cameraPermission,classifyCameraError,waitForVideo,type CameraFailure} from '../motion/cameraSupport'
import type {PoseLandmarker} from '@mediapipe/tasks-vision'

type VisionModule=typeof import('@mediapipe/tasks-vision')
declare global { interface Window { vision?:VisionModule } }

const bones=[[0,7],[0,8],[11,12],[11,13],[12,14],[13,15],[14,16],[15,17],[16,18],[15,19],[16,20],
  [15,21],[16,22],[11,23],[12,24],[23,24],[23,25],[24,26],[25,27],[26,28],[27,29],[28,30],[29,31],[30,32]]
const colors=['#dfff59','#54e7ff','#ff9bcf','#ffb651','#dab1ff','#92ffbd']
let neutral:{key:string;at:number;pose:ReturnType<BodyFusion['remember']>}|undefined
let activeCapture:(()=>void)|undefined
let mainVision:Promise<VisionModule>|undefined
// Keep only the immutable model bytes across sport changes. Tracking state,
// image buffers and the camera itself belong to the current session.
let modelBytes:Promise<Uint8Array | undefined>|undefined
function poseAsset(){
  return modelBytes??=fetch(new URL(import.meta.env.BASE_URL+'downloads/body/lite.task',location.origin))
    .then(async response=>{
      if(!response.ok)throw new Error(response.statusText)
      const bytes=new Uint8Array(await response.arrayBuffer())
      if(bytes.length<1024||bytes[0]===60)throw new Error('Invalid pose asset')
      return bytes
    }).catch(()=>{modelBytes=undefined;return undefined})
}
function cameraAdvice(code:CameraFailure,es:boolean,windows:boolean){
  if(code==='permission-denied')return es?
    'Permite el acceso a la cámara en el navegador y en los ajustes de privacidad del sistema.':
    'Allow camera access in your browser and system privacy settings.'
  if(code!=='camera-busy')return ''
  const close=es?'Cierra otras pestañas o aplicaciones que usen la cámara.':'Close other tabs or apps using the camera.'
  if(!windows)return close
  return close+(es?' En Windows revisa Privacidad → Cámara → acceso de las aplicaciones de escritorio. En Chrome comprueba la webcam seleccionada.':
    ' Check Windows privacy settings for desktop camera access and the camera selected in your browser.')
}
function loadMainVision():Promise<VisionModule>{
  if(window.vision)return Promise.resolve(window.vision)
  if(!mainVision){
    const loading=new Promise<VisionModule>((resolve,reject)=>{
    const script=document.createElement('script')
    script.src=new URL(import.meta.env.BASE_URL+'downloads/body/vision.js',location.origin).href
    script.onload=()=>window.vision?resolve(window.vision):reject(new Error('Local MediaPipe bundle did not expose its API'))
    script.onerror=()=>reject(new Error(`Could not load local MediaPipe bundle: ${script.src}`))
    document.head.append(script)
    })
    mainVision=loading.catch(error=>{mainVision=undefined;throw error})
  }
  return mainVision
}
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
    const p=person.image.map(v=>({x:(1-v.x)*w,y:v.y*h,seen:v.visibility>0,ok:v.visibility>=.6}))
    const color=id===undefined?'#ccc':colors[id%colors.length]
    const neck={x:(p[11].x+p[12].x)/2,y:(p[11].y+p[12].y)/2,seen:p[11].seen&&p[12].seen,ok:p[11].ok&&p[12].ok}
    p.push(neck)
    for(const [a,b] of [...bones,[0,33]]){
      if(!p[a].seen||!p[b].seen)continue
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
      if(!p[i].seen||i>0&&i<7)return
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
  opened:number;access?:number;firstImage?:number;asset?:number;modelReady?:number;linkedAt?:number
  profile:number;previousFailure?:string;device?:string
  ms:number;hz:number;inferenceHz:number;capture:number;preview:number;inference:number;dropped:number
  resolution:string;last:number;delegate:string;hardwareTime:boolean
  os:string;browser:string;permission:string;camera:string;video:string;model:string;pose:string;capabilities:string
  stale:number;loss:number;renderAge:number;firstPose?:number;lastFrame:number;error:string;fallback:string;recoveries:number;detected:number;linked:number
}
let graphics:ReturnType<typeof webglSupport>|undefined
function webglSupport(){
  try {
    const gl=document.createElement('canvas').getContext('webgl')
    if(!gl)return 'none'
    const info=gl.getExtension('WEBGL_debug_renderer_info')
    const renderer=info?String(gl.getParameter(info.UNMASKED_RENDERER_WEBGL)):''
    gl.getExtension('WEBGL_lose_context')?.loseContext()
    // A software GL implementation shares CPU time with inference and rendering.
    return /swiftshader|llvmpipe|softpipe|software rasterizer|basic render driver/i.test(renderer)?'software':'available'
  }catch{return 'none'}
}
function capture(body:BodyFusion,config:Pick<GameConfig,'players'>,canvas:()=>HTMLCanvasElement|null,
    report:(metrics:Metrics)=>void,failed:(failure:CameraFailure,error:unknown)=>void){
  // A retry gets a fresh session. Late callbacks and bitmaps from an old
  // worker must never change the budget or state of its replacement.
  activeCapture?.()
  let disposed=false,retryTimer=0,recoveries=0
  let close:()=>void=()=>{}
  function dispose(){
    disposed=true
    clearTimeout(retryTimer)
    close()
    if(activeCapture===dispose)activeCapture=undefined
  }
  function launch(){
    close=session(body,config,m=>report({...m,recoveries}),canvas,(code,error,retry)=>{
      if(disposed)return
      if(retry&&recoveries<2){
        recoveries++
        retryTimer=window.setTimeout(launch,300*recoveries)
      }else{
        dispose()
        failed(code,error)
      }
    })
  }
  activeCapture=dispose
  launch()
  return dispose
}

function session(body:BodyFusion,config:Pick<GameConfig,'players'>,report:(metrics:Metrics)=>void,
    canvas:()=>HTMLCanvasElement|null,failed:(failure:CameraFailure,error:unknown,retry?:boolean)=>void){
  const controller=new AbortController()
  const video=document.createElement('video')
  video.muted=true
  video.playsInline=true
  video.autoplay=true
  video.setAttribute('playsinline','')
  let worker:Worker|undefined,stream:MediaStream|undefined,stopped=false,raf=0,videoFrame=0
  let sessionKey=""
  let videoTrack:MediaStreamTrack|undefined,mainLandmarker:PoseLandmarker|undefined
  const resized=document.createElement('canvas')
  let mainDelegate:'CPU'|'GPU'|undefined,mainFallbackStarted=false,mainGPUAttempted=false

  let inferTimer=0,initTimer=0,monitor=0
  const budget=new CameraBudget(body.count)
  let lastVideo=-1,lastPaint=-Infinity,ready=false,stalls=0,recovering=false
  let lastFrameAt=0,frameCount=0,lastSent=-1
  let probe:CanvasRenderingContext2D|null=null,previous:Uint8ClampedArray|undefined
  // Firefox MediaStreams can advance currentTime with zero decoded frames.
  // Only after a callback stall, verify progress at watchdog rate (4 Hz).
  function checkProgress(now:number){
    if(!probe||video.readyState<2)return
    try {
      probe.drawImage(video,0,0,8,8)
      const pixels=probe.getImageData(0,0,8,8).data
      if(previous&&pixels.some((v,i)=>v!==previous![i]))lastFrameAt=now
      previous=pixels
    }catch{probe=null}
  }
  let changing=false,useAnimationFrame=false,slowInference=0,gpuAttempted=false
  let scratch:OffscreenCanvas|undefined
  let people:Detection[]=[],ids=new Map<Detection,number>()
  let started=performance.now(),frames=0,poses=0,inferences=0,paints=0
  const opened=started
  const {os,browser}=browserEnvironment(navigator)
  const webgl=graphics??=webglSupport()
  if(webgl==='software'&&body.count>1)budget.level=1
  let lastResult=-Infinity
  const misses:number[]=[]
  function paint(view:HTMLCanvasElement,now:number){
    const unlinked=now-lastResult<220?people:[]
    const visible=body.preview(now,unlinked,ids)
    draw(view,video,visible.people,visible.ids,config)
    metrics.firstImage??=performance.now()-opened
    paints++
    lastPaint=now
  }
  const metrics:Metrics={opened,profile:1,ms:0,hz:0,inferenceHz:0,capture:0,preview:0,inference:0,dropped:0,
    resolution:'',last:0,delegate:'CPU',hardwareTime:false,os,browser,permission:'unknown',camera:'checking',
    video:'waiting',model:'MediaPipe Pose Landmarker Lite',pose:'loading',lastFrame:0,
    detected:0,linked:0,stale:0,loss:0,renderAge:0,
    capabilities:[
      `getUserMedia:${typeof Reflect.get(Reflect.get(navigator,'mediaDevices')??{},'getUserMedia')==='function'}`,
      `Worker:${typeof Worker==='function'}`,`WebAssembly:${typeof WebAssembly==='object'}`,
      `ImageBitmap:${typeof createImageBitmap==='function'}`,`OffscreenCanvas:${typeof OffscreenCanvas==='function'}`,
      `requestVideoFrameCallback:${typeof HTMLVideoElement.prototype.requestVideoFrameCallback==='function'}`,
      `WebGL:${webgl}`,`WebGPU API:${'gpu' in navigator}`,
    ].join(' · '),error:'',fallback:'none',recoveries:0}
  const publish=()=>{if(!stopped)report({...metrics,renderAge:body.renderAge,dropped:budget.dropped})}
  const loadMainModel=async(delegate:'CPU'|'GPU')=>{
    const vision=await loadMainVision()
    const bytes=await asset
    const files=await vision.FilesetResolver.forVisionTasks(
      new URL(import.meta.env.BASE_URL+'downloads/body',location.origin).href)
    return vision.PoseLandmarker.createFromOptions(files,{
      // Even the WASM delegate uploads textures. Some browsers expose OffscreenCanvas without WebGL.
      canvas:document.createElement('canvas'),
      baseOptions:{
        ...(bytes?{modelAssetBuffer:bytes.slice()}:{modelAssetPath:new URL(import.meta.env.BASE_URL+'downloads/body/lite.task',location.origin).href}),
        delegate,
      },
      runningMode:'VIDEO',numPoses:Math.max(1,Math.min(6,body.count)),
      minPoseDetectionConfidence:.55,minTrackingConfidence:.55,
    })
  }
  function acceptPose(data:{time:number;inference:number;people:Detection[]}){
    clearTimeout(inferTimer)
    const now=performance.now(),old=budget.width
    inferences++
    budget.finish(now,body.gameHz)
    metrics.ms=now-data.time
    metrics.inference=data.inference
    metrics.detected=data.people.length
    if(old!==budget.width&&!changing&&videoTrack?.applyConstraints){
      changing=true
      const settings=videoTrack.getSettings?.()??{}
      videoTrack.applyConstraints({width:{ideal:budget.width},height:{ideal:budget.width*.75},
        frameRate:{ideal:30}}).then(()=>{metrics.fallback=`capture scaled to ${budget.width}px under load`})
        .catch(()=>{metrics.fallback=`browser retained ${settings.width??video.videoWidth}px camera mode`})
        .finally(()=>{changing=false})
    }
    if(data.time<=metrics.last){
      budget.dropped++
      if(++stalls>16)void recover('recognition',new Error('Pose timestamps are stale'))
      return
    }
    stalls=0
    if(metrics.ms>250){
      metrics.pose='slow'
      // Let adaptive downscaling take effect first. Software WebGL can
      // starve the renderer if we promote an already overloaded device.
      if(++slowInference>=5&&budget.level>=(body.count>1?1:3)&&body.gameHz>=40&&
          webgl==='available'&&!gpuAttempted&&
          (metrics.delegate==='CPU'||metrics.delegate.startsWith('CPU'))&&
          (mainLandmarker||typeof OffscreenCanvas==='function')){
        gpuAttempted=true
        metrics.fallback='CPU inference is slow; trying WebGL'
        if(mainLandmarker)void switchMainToGpu(new Error('CPU inference exceeded 250 ms'))
        else {
          ready=false
          initTimer=window.setTimeout(()=>void startMainThreadFallback(new Error('Backend switch timed out')),15000)
          try { worker?.postMessage({switchBackend:'GPU'}) }
          catch(error){void startMainThreadFallback(error)}
        }
      }
      // The fusion clock gates camera-only gestures on capture age.
      if(metrics.ms>370||!ready){
        if(metrics.ms<800)body.confirmStationary(data.people,data.time)
        metrics.stale++
        budget.dropped++
        publish()
        return
      }
    }else slowInference=0
    metrics.last=data.time
    lastResult=now
    people=data.people
    ids=body.ingest(people,data.time,now)
    if(ids.size)poses++
    if(ids.size===body.count)metrics.linkedAt??=now-opened
    if(body.tracks.size){
      misses.push(Number(ids.size<body.tracks.size))
      if(misses.length>90)misses.shift()
      metrics.loss=100*misses.reduce((sum,n)=>sum+n,0)/misses.length
    }else misses.length=0
    metrics.linked=ids.size
    if(people.length)metrics.firstPose??=now-opened
    // A slow worker can finish between two widely spaced frame callbacks.
    // Present the newly associated skeletons immediately in that case.
    const preview=canvas()
    if(preview&&video.readyState>=2&&now-lastPaint>55)paint(preview,now)
    metrics.pose=people.length?'active':'no-body'
  }
  async function startMainThreadFallback(workerError:unknown){
    if(stopped||recovering||mainFallbackStarted)return
    // Start conservatively when inference shares the render thread.
    budget.shared=true
    budget.level=3
    mainFallbackStarted=true
    recovering=true
    ready=false
    clearTimeout(inferTimer)
    clearTimeout(initTimer)
    worker?.terminate()
    worker=undefined
    budget.busy=false
    initTimer=window.setTimeout(()=>fail('model',new Error('Timed out loading the local main-thread pose model')),60000)
    metrics.pose='loading main-thread fallback'
    metrics.fallback=`worker failed: ${cameraErrorText(workerError)}; trying local main thread`
    publish()
    let lastError=workerError
    for(const delegate of ['CPU','GPU'] as const){
      try {
        mainLandmarker=await loadMainModel(delegate)
        if(stopped){mainLandmarker.close();mainLandmarker=undefined;return}
        clearTimeout(initTimer)
        mainDelegate=delegate
        metrics.delegate=`${delegate} main thread`
        metrics.modelReady??=performance.now()-opened
        metrics.pose='ready'
        metrics.error=cameraErrorText(workerError)
        metrics.fallback=`worker failed; using local ${delegate} main-thread inference`
        ready=true
        recovering=false
        publish()
        return
      }catch(error){
        lastError=new Error(`${cameraErrorText(workerError)}; ${delegate} main-thread initialization failed: ${cameraErrorText(error)}`)
        mainLandmarker?.close()
        mainLandmarker=undefined
      }
    }
    recovering=false
    fail('model',lastError)
  }
  async function switchMainToGpu(cpuError:unknown){
    if(stopped||recovering||mainGPUAttempted||!mainLandmarker)return
    mainGPUAttempted=true
    recovering=true
    ready=false
    clearTimeout(inferTimer)
    budget.busy=false
    metrics.pose='switching to main-thread WebGL'
    metrics.fallback='CPU main-thread inference failed; trying WebGL'
    publish()
    mainLandmarker.close()
    mainLandmarker=undefined
    initTimer=window.setTimeout(()=>fail('model',new Error('Timed out switching to the local GPU backend')),45000)
    try {
      mainLandmarker=await loadMainModel('GPU')
      if(stopped){mainLandmarker.close();mainLandmarker=undefined;return}
      clearTimeout(initTimer)
      mainDelegate='GPU'
      metrics.delegate='GPU main thread'
      metrics.pose='ready'
      metrics.fallback='using local GPU main-thread inference'
      ready=true
      recovering=false
      publish()
    }catch(error){
      recovering=false
      fail('recognition',new Error(`CPU main-thread inference failed (${cameraErrorText(cpuError)}); GPU main-thread fallback failed (${cameraErrorText(error)})`))
    }
  }
  const clearTimers=()=>{
    clearTimeout(inferTimer)
    clearTimeout(initTimer)
    clearInterval(monitor)
    controller.abort()
  }
  function release(){
    cancelAnimationFrame(raf)
    if(videoFrame&&typeof video.cancelVideoFrameCallback==='function')
      video.cancelVideoFrameCallback(videoFrame)
    videoFrame=0
    worker?.terminate()
    worker=undefined
    try { mainLandmarker?.close() } catch { /* context already lost */ }
    mainLandmarker=undefined
    mainDelegate=undefined
    mainFallbackStarted=false
    mainGPUAttempted=false
    if(videoTrack)videoTrack.onended=null
    // The session abort above releases the shared camera lease.
    stream=undefined
    video.pause()
    video.srcObject=null
    ready=false
    budget.busy=false
  }
  function stop(){
    if(stopped)return
    stopped=true
    clearTimers()
    const at=performance.now(),pose=body.remember(at)
    neutral=sessionKey&&pose?{at,key:sessionKey,pose}:undefined
    release()
    body.clear()
  }
  function fail(failure:CameraFailure,error:unknown){
    if(stopped)return
    metrics.error=cameraErrorText(error)
    if(failure==='permission-denied')metrics.permission='denied'
    if(!stream)metrics.camera=failure==='permission-denied'?'permission denied'
      :failure==='no-camera'?'not found':metrics.camera==='checking'?'not tested':'unavailable'
    metrics.video=stream?'stopped':'unavailable'
    metrics.pose='unavailable'
    publish()
    stop()
    failed(failure,error)
  }
  function schedule(){
    if(!useAnimationFrame&&typeof video.requestVideoFrameCallback==='function')
      videoFrame=video.requestVideoFrameCallback(tick)
    else raf=requestAnimationFrame(tick)
  }
  function tick(_:number,meta?:VideoFrameCallbackMetadata){
    if(stopped||useAnimationFrame&&meta)return
    schedule()
    const decoded=video.getVideoPlaybackQuality?.().totalVideoFrames
    const media=meta?.presentedFrames??meta?.mediaTime??(decoded||video.currentTime)
    if(video.readyState<2||media===lastVideo||!video.videoWidth)return
    lastVideo=media
    const now=performance.now()
    if(!probe||decoded)lastFrameAt=now
    frameCount=decoded??0
    metrics.lastFrame=now
    metrics.video='live'
    const stamp=meta?.captureTime
    metrics.hardwareTime=stamp!==undefined&&stamp>0&&stamp<=now
    // Some tracks report captureTime on a different clock. A stale
    // hardware stamp must not starve a live, newly presented stream.
    if(metrics.hardwareTime&&now-stamp!>250)metrics.hardwareTime=false
    const at=Math.max(lastSent+.01,metrics.hardwareTime?stamp!:Math.min(meta?.presentationTime??now,now))
    frames++
    // Always draw live video. Overlay only recently accepted landmarks.
    const view=canvas()
    if(view&&now-lastPaint>=(budget.level>1?55:30))paint(view,now)
    if(!ready)return
    if(now-at>250){budget.dropped++;return}
    if(!budget.begin(now))return
    lastSent=at
    if(!mainLandmarker)inferTimer=window.setTimeout(()=>void startMainThreadFallback(new Error('Pose worker inference timed out')),metrics.delegate==='GPU'||!inferences?16000:6000)
    const w=Math.min(video.videoWidth,budget.width)
    const h=Math.max(1,Math.round(w*video.videoHeight/video.videoWidth))
    metrics.resolution=video.videoWidth+'×'+video.videoHeight+' → '+w+'×'+h
    if(mainLandmarker){
      try {
        const inferenceStart=performance.now()
        let input:HTMLCanvasElement|HTMLVideoElement=video
        if(w<video.videoWidth){
          if(resized.width!==w||resized.height!==h){resized.width=w;resized.height=h}
          const ctx=resized.getContext('2d')
          if(ctx){ctx.drawImage(video,0,0,w,h);input=resized}
        }
        const result=mainLandmarker.detectForVideo(input,at)
        const inference=performance.now()-inferenceStart
        acceptPose({time:at,inference,people:result.landmarks.map((image,index)=>({
          image:image.map(point=>({x:point.x,y:point.y,z:point.z,visibility:point.visibility??0})),
          world:result.worldLandmarks[index].map(point=>({x:point.x,y:point.y,z:point.z,visibility:point.visibility??0}))
        }))})
      } catch(error) {
        if(mainDelegate==='CPU'&&!mainGPUAttempted)void switchMainToGpu(error)
        else fail('recognition',error)
      }
      return
    }
    const makeImage=async()=>{
      let bitmapError:unknown
      if(typeof createImageBitmap==='function'){
        try {
          return await createImageBitmap(video,{resizeWidth:w,resizeHeight:h,resizeQuality:'low'})
        } catch(error) {
          bitmapError=error
        }
      }
      if(typeof OffscreenCanvas==='function'){
        try {
          metrics.fallback='createImageBitmap failed; using OffscreenCanvas'
          if(!scratch||scratch.width!==w||scratch.height!==h)scratch=new OffscreenCanvas(w,h)
          const source=scratch
          const context=source.getContext('2d')
          if(!context)throw new Error('OffscreenCanvas 2D context is unavailable')
          context.drawImage(video,0,0,w,h)
          return source.transferToImageBitmap()
        } catch(error) { bitmapError=error }
      }
      if(typeof createImageBitmap==='function'){
        try {
          metrics.fallback='camera frame resize unavailable; using native frame size'
          return await createImageBitmap(video)
        } catch(error) {
          bitmapError=error
        }
      }
      if(typeof VideoFrame==='function')return new VideoFrame(video,{timestamp:Math.round(at*1000)})
      throw new Error(`This browser cannot transfer camera frames to the local pose worker: ${cameraErrorText(bitmapError)}`)
    }
    const target=worker
    const bitmap=makeImage()
    bitmap.then(image=>{
      if(stopped||!target||target!==worker){image.close();return}
      if(performance.now()-at>250){
        image.close()
        clearTimeout(inferTimer)
        budget.dropped++
        budget.finish(performance.now(),body.gameHz)
        return
      }
      const width='width' in image?image.width:image.displayWidth
      const height='height' in image?image.height:image.displayHeight
      metrics.resolution=video.videoWidth+'×'+video.videoHeight+' → '+width+'×'+height
      try { target.postMessage({image,time:at},[image]) }
      catch(error){image.close();void startMainThreadFallback(error)}
    }).catch(error=>void startMainThreadFallback(error))
  }
  let lastCheck=performance.now()
  monitor=window.setInterval(()=>{
    if(stopped)return
    const now=performance.now(),elapsed=now-started
    // A long synchronous WASM warm-up can suspend both timer and video
    // callbacks. Give the decoder a chance to present before diagnosing a stall.
    const blocked=now-lastCheck>950
    lastCheck=now
    if(blocked&&lastFrameAt)lastFrameAt=now
    if(elapsed>=950){
      metrics.capture=frames*1000/elapsed
      metrics.preview=paints*1000/elapsed
      metrics.hz=poses*1000/elapsed
      metrics.inferenceHz=inferences*1000/elapsed
      started=now
      frames=poses=inferences=paints=0
    }
    if(lastFrameAt&&!useAnimationFrame&&typeof video.requestVideoFrameCallback==='function'&&
        now-lastFrameAt>950){
      // A stalled callback is not necessarily a stalled video. Try polling
      // decoded frames before reopening the device, even after a good start.
      if(!frameCount){
        const thumb=document.createElement('canvas')
        thumb.width=thumb.height=8
        probe=thumb.getContext('2d',{willReadFrequently:true})
      }
      lastVideo=frameCount||video.currentTime
      if(videoFrame&&typeof video.cancelVideoFrameCallback==='function')video.cancelVideoFrameCallback(videoFrame)
      videoFrame=0
      useAnimationFrame=true
      metrics.fallback='requestVideoFrameCallback→requestAnimationFrame'
      schedule()
    }
    if(probe&&!frameCount)checkProgress(now)
    if(lastFrameAt&&now-lastFrameAt>4000){
      recover('frozen',new Error('No new camera video frame for more than 4 seconds'))
      return
    }
    publish()
  },250)
  let asset:ReturnType<typeof poseAsset>
  async function start(){
    if(!window.isSecureContext)throw Object.assign(new Error('Camera access requires HTTPS or localhost'),{name:'InsecureContextError'})
    const mediaDevices=Reflect.get(navigator,'mediaDevices') as MediaDevices|undefined
    if(typeof mediaDevices?.getUserMedia!=='function')throw Object.assign(new Error('navigator.mediaDevices.getUserMedia is unavailable'),{name:'NotSupportedError'})
    if(typeof WebAssembly!=='object')
      throw Object.assign(new Error('This browser needs WebAssembly for local pose tracking'),{name:'NotSupportedError'})
    void cameraPermission().then(value=>{if(!stream)metrics.permission=value})
    metrics.error=''
    metrics.pose='loading model'
    publish()
    const pending=cameras.acquire('body',controller.signal,(profile,error)=>{
      if(stopped)return
      metrics.profile=profile
      metrics.previousFailure=cameraErrorText(error)
      metrics.fallback='camera constraints profile '+profile+'/4'
      publish()
    })
    // Overlap the local asset download with the permission prompt/driver
    // startup. Never gate video.play() or the first preview on the network.
    asset=poseAsset()
    void asset.then(bytes=>{if(bytes)metrics.asset=performance.now()-opened})
    stream=await pending
    if(stopped)return
    metrics.access=performance.now()-opened
    const track=stream.getVideoTracks()[0]
    if(!track)throw Object.assign(new Error('Camera stream has no video track'),{name:'NotFoundError'})
    metrics.camera='available'
    metrics.permission='granted'
    metrics.device=track.label
    videoTrack=track
    track.onended=()=>void recover('frozen',new Error('Camera video track ended'))
    video.srcObject=stream
    // Load local assets in parallel with video startup. No frame is submitted until both are ready.
    void startPose().catch(error=>fail('model',error))
    metrics.resolution='Waiting for camera metadata'
    try {
      await waitForVideo(video,controller.signal)
    } catch(error) {
      if(error instanceof Error&&error.name==='VideoFrameTimeoutError')throw error
      throw Object.assign(new Error(cameraErrorText(error)),{name:'VideoPlaybackError'})
    }
    if(stopped)return
    const settings=track.getSettings?.()??{}
    metrics.resolution=`${settings.width??video.videoWidth}×${settings.height??video.videoHeight} @ ${settings.frameRate?.toFixed(1)??'?'} FPS`
    if(settings.deviceId&&body.count===1){
      sessionKey=JSON.stringify([settings.deviceId,settings.facingMode,screen.orientation?.angle,
        config.players[0].id,config.players[0].name,Math.round(video.videoWidth/video.videoHeight*10)])
      if(neutral?.key===sessionKey&&performance.now()-neutral.at<60000)body.reuse(neutral.pose)
    }
    neutral=undefined
    metrics.video='live'
    lastFrameAt=performance.now()
    const view=canvas()
    if(view)paint(view,lastFrameAt)
    publish()
    schedule()
  }
  async function startPose(){
    if(typeof Worker!=='function'){
      await startMainThreadFallback(new Error('Web Workers are unavailable'))
      return
    }
    try { worker=new Worker(new URL(import.meta.env.BASE_URL+'downloads/body/pose.js',location.origin)) }
    catch(error){await startMainThreadFallback(new Error(`Could not create the local pose worker: ${cameraErrorText(error)}`));return}
    const source=worker
    worker.onerror=event=>void startMainThreadFallback(new Error(event.message||'Pose worker failed to load'))
    initTimer=window.setTimeout(()=>void startMainThreadFallback(new Error('Timed out loading the local pose model in a worker')),45000)
    worker.onmessage=({data})=>{
      if(stopped||source!==worker)return
      if(data.error){
        const error=new Error(String(data.error))
        void startMainThreadFallback(error)
        return
      }
      clearTimeout(inferTimer)
      clearTimeout(initTimer)
      if(data.ready){
        if(budget.busy)budget.dropped++
        budget.busy=false
        ready=true
        metrics.delegate=data.delegate??'CPU'
        if(gpuAttempted&&metrics.delegate==='CPU')
          metrics.fallback='WebGL unavailable; continued with CPU'
        else if(gpuAttempted)
          metrics.fallback='switched to WebGL after slow CPU inference'
        slowInference=0
        metrics.modelReady??=performance.now()-opened
        metrics.pose='ready'
        publish()
        return
      }
      acceptPose({time:data.time,inference:data.inference??0,people:data.people})
    }
    const bytes=await asset
    if(stopped||worker!==source)return
    try { worker.postMessage({players:body.count,bytes,gpu:new URLSearchParams(location.search).get('bodyGPU')==='1'}) }
    catch(error){await startMainThreadFallback(new Error(`Could not initialize the pose worker: ${cameraErrorText(error)}`))}
  }
  function recover(failure:CameraFailure,error:unknown){
    if(stopped)return
    metrics.error=cameraErrorText(error)
    metrics.pose='recovering'
    metrics.camera='reconnecting'
    metrics.video='recovering'
    metrics.fallback='automatic recovery after '+failure
    publish()
    stop()
    failed(failure,error,true)
  }
  void start().catch(error=>{
    const failure=classifyCameraError(error,'camera')
    if(failure==='playback'||failure==='frozen')void recover(failure,error)
    else fail(failure,error)
  })
  return stop
}
const fmt=(v?:Vec3)=>v?[v.x,v.y,v.z].map(x=>x.toFixed(2)).join(' '):'—'

export function useBodyCamera(config:Pick<GameConfig,'players'>,lang:Lang,finished:boolean,paused:boolean,details:boolean,enabled:boolean,setEnabled:(v:boolean)=>void,resume:()=>void,failed:(message?:string)=>void,handsFree=false){
  const t=(es:string,en:string)=>lang==='es'?es:en
  const [body]=useState(()=>new BodyFusion(config.players.length))
  const callbacks=useRef({resume,failed,lang})
  callbacks.current={resume,failed,lang}
  const [calibrating,calibrate]=useState(enabled)
  const [lost,setLost]=useState(false)
  const autoClose=useRef(false)
  const [error,setError]=useState<{failure:CameraFailure;message:string}|null>(null)
  const [show,setShow]=useState(true),[left,setLeft]=useState(false),[size,setSize]=useState(21)
  const [attempt,setAttempt]=useState(0)
  const completed=useRef<number|undefined>(undefined)
  const roster=useRef(config)
  roster.current=config
  const [stats,setStats]=useState<Metrics & {next:number}>()
  const view=useRef<HTMLCanvasElement>(null)
  const entities=useRef<Entity[]>([])
  useEffect(()=>{
    if(!enabled||finished)return
    calibrate(true)
    setStats(undefined)
    setError(null)
    const connect=()=>capture(body,{get players(){return roster.current.players}},()=>view.current,metrics=>{
      setStats({...metrics,next:body.next})
    },(failure,raw)=>{
      setError({failure,message:cameraErrorText(raw)})
      callbacks.current.failed(`${failure}: ${cameraErrorText(raw)}. ${cameraAdvice(failure,callbacks.current.lang==='es',browserEnvironment(navigator).os==='Windows')}`)
      if(autoClose.current)callbacks.current.resume()
    })
    // Release on backgrounding without treating a tab switch as a
    // permission failure. Keep the saved preference and restart on return.
    let stop:(()=>void)|undefined
    const leave=()=>{stop?.();stop=undefined}
    const hide=()=>{calibrate(true);leave()}
    const visible=()=>{
      if(document.hidden)hide()
      else stop??=connect()
    }
    visible()
    document.addEventListener('visibilitychange',visible)
    window.addEventListener('pagehide',hide)
    window.addEventListener('pageshow',visible)
    return ()=>{
      document.removeEventListener('visibilitychange',visible)
      window.removeEventListener('pagehide',hide)
      window.removeEventListener('pageshow',visible)
      leave()
    }
  },[body,enabled,finished,attempt])

  useEffect(()=>{
    if(!enabled||finished){calibrate(false);setLost(false);completed.current=undefined;return}
    const id=window.setInterval(()=>{
      const now=performance.now()
      const ready=body.updateCalibration(now)
      if(!ready&&completed.current)setLost(true)
      if(ready&&calibrating){
        completed.current=now
        setLost(false)
        if(autoClose.current){autoClose.current=false;callbacks.current.resume()}
      }
      if(ready===calibrating)calibrate(!ready)
    },80)
    return ()=>clearInterval(id)
  },[body,enabled,finished,calibrating])
  const pending=enabled&&!finished&&(calibrating||!body.calibrated)
  const next=stats?.next??0
  const prompt=body.lowerHands?t('Bajad las manos para volver a vincular','Lower hands to link again'):!stats?t('Iniciando cámara…','Starting camera…'):next>=0?
    body.count>1&&next===0&&!body.tracks.size?
    handsFree?t('De izquierda a derecha en el vídeo, levantad una mano · ','Left to right in preview, raise one hand · ')+config.players.map(p=>p.name).join(' → '):
    t('De izquierda a derecha en el vídeo, levantad la mano del mando o hacedlo por turnos · ','Left to right in preview, raise controller hands together or take turns · ')+config.players.map(p=>p.name).join(' → '):
    config.players[next]?.name+(handsFree?t(' · Levanta una mano',' · Raise one hand'):t(' · Levanta solo la mano del mando',' · Raise only your controller hand')):
    pending?t('Mantén la posición','Hold still'):t('Seguimiento activo','Tracking active')
  const failureText=error&&({
    'insecure-context':t('La cámara requiere HTTPS o localhost. Abre la versión segura de MotionSport.','Camera access requires HTTPS or localhost. Open the secure MotionSport site.'),
    unsupported:t('Este navegador no ofrece las APIs locales necesarias (cámara, Web Worker o WebAssembly).','This browser lacks a required local API (camera, Web Worker, or WebAssembly).'),
    'no-camera':t('El navegador no detecta ninguna cámara disponible. Conecta o activa una cámara y reintenta.','The browser cannot find a camera. Connect or enable one, then retry.'),
    'permission-denied':cameraAdvice('permission-denied',lang==='es',stats?.os==='Windows'),
    'camera-busy':cameraAdvice('camera-busy',lang==='es',stats?.os==='Windows'),
    constraints:t('El dispositivo rechazó los ajustes de captura. Se intentaron resoluciones más bajas y el modo automático.','The device rejected the capture settings. Lower resolutions and automatic settings were attempted.'),
    playback:t('La cámara abrió, pero el navegador no pudo reproducir el vídeo. Mantén MotionSport en primer plano y reintenta.','The camera opened, but the browser could not play its video. Keep MotionSport in the foreground and retry.'),
    model:t('No se pudo cargar el modelo local de pose. Comprueba que MotionSport esté actualizado y reintenta.','The local pose model could not load. Check that MotionSport is up to date, then retry.'),
    recognition:t('La cámara funciona, pero falló el reconocimiento corporal. Se intentó recuperar el seguimiento.','The camera is working, but body recognition failed. Tracking recovery was attempted.'),
    frozen:t('La cámara dejó de entregar fotogramas. Se intentó reconectar; revisa que otra aplicación no la esté usando.','The camera stopped delivering frames. Reconnection was attempted; check that another app is not using it.'),
    unknown:t('No se pudo inicializar la cámara. Revisa los detalles del diagnóstico y reintenta.','The camera could not initialize. Check diagnostic details and retry.'),
  })[error.failure]
  const retry=()=>{
    setError(null)
    setStats(undefined)
    autoClose.current=true
    calibrate(true)
    setEnabled(true)
    setAttempt(value=>value+1)
  }
  const preview=<canvas ref={view} aria-label={t('Postura en directo','Live body pose')}/>
  const settings=<div className="camera-settings">
    <label><input type="checkbox" checked={enabled} onChange={e=>{
      autoClose.current=e.target.checked;setStats(undefined);setError(null);calibrate(e.target.checked);setEnabled(e.target.checked)
    }}/>{t('Seguimiento corporal con cámara','Camera body tracking')}</label>
    <small>{t('Solo en esta consola, sin grabar. Colócate de frente y muestra las rodillas si puedes.','Local only, no recording. Face the camera with your knees in view if possible.')}</small>
    {error&&<div role="alert">
      <strong>{failureText}</strong>
      <small>{t('Error exacto: ','Exact error: ')}{error.message}</small>
      <button className="btn quiet" onClick={retry}>{t('Reintentar cámara','Retry camera')}</button>
    </div>}
    {enabled&&<>
      {paused&&preview}<b>{prompt}</b>
      <label><input type="checkbox" checked={show} onChange={()=>setShow(!show)}/>{t('Ver minicámara','Show camera')}</label>
      <label><input type="checkbox" checked={left} onChange={()=>setLeft(!left)}/>{t('Esquina izquierda','Left corner')}</label>
      <label>{t('Tamaño','Size')} <input type="range" min="14" max="33" value={size} onChange={e=>setSize(+e.target.value)}/></label>
      <button className="btn quiet" onClick={()=>{body.clear();autoClose.current=true;calibrate(true);setStats(undefined)}}>{t('Recalibrar','Recalibrate')}</button>
    </>}
  </div>
  const overlay=enabled&&!finished&&!paused&&<div className="body-view" style={{[left?'left':'right']:'1%',width:size+'%'}}>
    {show&&preview}
    {(next>=0||!show)&&<span>{show?prompt:t('● Cámara','● Camera')}</span>}
  </div>
  const poseState=stats?.pose==='no-body'?t('sin cuerpo detectado','no body detected')
    :stats?.pose==='active'?t('activo','active'):stats?.pose
  const diagnostics=details&&stats&&<div className="body-camera-diagnostics" data-testid="body-camera-diagnostics"
      data-camera-status={stats.video} data-pose-status={stats.pose}>
    <strong>{t('Dispositivo / navegador','Device / browser')} {stats.os} / {stats.browser}
      <br/>{t('Cámara / permisos / flujo','Camera / permission / stream')} {stats.camera} / {stats.permission} / {stats.video} · {stats.device} {stats.resolution}
      <br/>{t('Perfil de captura','Camera profile')} {stats.profile}/4 {stats.previousFailure}
      <br/>{t('Desde inicio (ms) · acceso / imagen / archivo / modelo / primera pose / vinculados / calibración','From start (ms) · access / image / asset / model / first pose / linked / calibration')} {[stats.access,stats.firstImage,stats.asset,stats.modelReady,stats.firstPose,stats.linkedAt,completed.current&&completed.current>=stats.opened?completed.current-stats.opened:undefined].map(v=>v?.toFixed()??'—').join(' / ')}
      <br/>{t('Reconocimiento / modelo / backend','Pose / model / backend')} {poseState} ({stats.detected} {t('poses','poses')} / {stats.linked} {t('vinculadas','linked')}) / {stats.model} / {stats.delegate}
      <br/>{t('Capacidades','Capabilities')} {stats.capabilities}
      <br/>{t('Plazas','Slots')} {body.count}
      <br/>FPS {t('juego / cámara / vista / inferencia / pose','game / camera / preview / inference / pose')} {[body.gameHz,stats.capture,stats.preview,stats.inferenceHz,stats.hz].map(n=>n.toFixed(1)).join(' / ')}
      <br/>{t('Inferencia','Inference')} {stats.inference.toFixed(1)} ms · {t('Latencia','Latency')} {stats.hardwareTime?'':'≈'}{stats.ms.toFixed()} ms · {t('Edad de pose / fotograma','Pose / frame age')} {stats.last?(performance.now()-stats.last).toFixed():'—'} / {stats.lastFrame?(performance.now()-stats.lastFrame).toFixed():'—'} ms
      <br/>{t('Pérdida parcial o total (últimas 90 muestras)','Partial or total loss (last 90 samples)')} {stats.loss.toFixed(1)}% · {t('Poses caducadas','Expired poses')} {stats.stale}
      <br/>{t('Captura → fusión','Capture → fusion')} ≈{stats.renderAge.toFixed()} ms · {t('Pérdidas / recuperaciones de jugador','Player losses / recoveries')} {body.losses} / {body.recoveries}
      <br/>{t('Descartados','Dropped')} {stats.dropped} · {t('Recuperaciones','Recoveries')} {stats.recoveries} · {t('Alternativa','Fallback')} {stats.fallback}
      {stats.error&&<><br/>{t('Error exacto','Exact error')}: {stats.error}</>}</strong>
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
  const notice=pending?(lost?t('Seguimiento perdido · ','Tracking lost · '):'')+prompt:undefined
  return {body,settings,overlay,diagnostics,entities,pending,notice}
}
