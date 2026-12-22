// Classic worker for the MediaPipe Emscripten loader (importScripts).
importScripts('./vision.js')
let model, files, players, delegate, slowGPU=0
async function load(device){
  delegate=device
  model=await vision.PoseLandmarker.createFromOptions(files,{
    ...(device==='GPU'?{canvas:new OffscreenCanvas(1,1)}:{}),
    baseOptions:{modelAssetPath:new URL('./lite.task',location.href).href,delegate},
    runningMode:'VIDEO', numPoses:Math.min(6,players+1),
    minPoseDetectionConfidence:.55, minTrackingConfidence:.55
  })
}
onmessage = async ({data}) => {
  try {
    if(data.players){
      players=data.players
      files=await vision.FilesetResolver.forVisionTasks(new URL('.',location.href).href.slice(0,-1))
      if(data.gpu){
        try { await load('GPU') } catch { await load('CPU') }
      } else await load('CPU')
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
    if(delegate==='GPU'&&data.image){
      try {
        model.close()
        await load('CPU')
        postMessage({ready:true,delegate})
        return
      }catch{}
    }
    postMessage({error:String(error)})
  } finally { data.image?.close() }
}
