// Classic worker for the MediaPipe Emscripten loader (importScripts).
importScripts('./vision.js')
let model, bytes, files, players, delegate, slowGPU=0, retriedInference=false
async function load(device){
  delegate=device
  model=await vision.PoseLandmarker.createFromOptions(files,{
    ...(device==='GPU'?{canvas:new OffscreenCanvas(1,1)}:{}),
    baseOptions:{...(bytes?{modelAssetBuffer:bytes.slice()}:{modelAssetPath:new URL('./lite.task',location.href).href}),delegate},
    runningMode:'VIDEO', numPoses:Math.max(1,Math.min(6,players)),
    minPoseDetectionConfidence:.55, minTrackingConfidence:.55
  })
}
async function loadWithFallback(requestGPU){
  const first=requestGPU?'GPU':'CPU'
  try { await load(first) }
  catch(firstError){
    model?.close()
    model=undefined
    const fallback=first==='GPU'?'CPU':'GPU'
    if(fallback==='GPU'&&typeof OffscreenCanvas!=='function')throw firstError
    try { await load(fallback) }
    catch(fallbackError){
      throw Error(`${first} initialization failed (${String(firstError)}); ${fallback} fallback failed (${String(fallbackError)})`)
    }
  }
}
onmessage = async ({data}) => {
  try {
    if(data.switchBackend){
      model?.close()
      model=undefined
      await loadWithFallback(data.switchBackend==='GPU')
      postMessage({ready:true,delegate})
      return
    }
    if(data.players){
      players=data.players
      bytes=data.bytes
      // WASM also needs a texture context for image input. Fail over before
      // loading the model twice if only DOM canvases support WebGL.
      const gl=new OffscreenCanvas(1,1).getContext('webgl2')
      if(!gl)throw Error('WebGL2 unavailable in worker')
      gl.getExtension('WEBGL_lose_context')?.loseContext()
      files=await vision.FilesetResolver.forVisionTasks(new URL('.',location.href).href.slice(0,-1))
      await loadWithFallback(data.gpu)
      postMessage({ready:true,delegate})
      return
    }
    const start=performance.now()
    const {landmarks,worldLandmarks}=model.detectForVideo(data.image,data.time)
    const inference=performance.now()-start
    if(delegate==='GPU'){
      slowGPU=inference>230?slowGPU+1:0
      if(slowGPU>=2)throw Error('GPU missed the tracking deadline twice')
    }
    postMessage({time:data.time,inference,
      people:landmarks.map((image,i)=>({image,world:worldLandmarks[i]}))})
  } catch (error) {
    if(data.image&&!retriedInference&&((delegate==='GPU')||(delegate==='CPU'&&typeof OffscreenCanvas==='function'))){
      retriedInference=true
      const failedDelegate=delegate
      const alternate=failedDelegate==='GPU'?'CPU':'GPU'
      try {
        model.close()
        await load(alternate)
        postMessage({ready:true,delegate})
        return
      }catch(fallbackError){
        postMessage({error:`${failedDelegate} inference failed (${String(error)}); ${alternate} fallback failed (${String(fallbackError)})`,phase:'inference'})
        return
      }
    }
    postMessage({error:String(error),phase:data.image?'inference':'model'})
  } finally { data.image?.close() }
}
