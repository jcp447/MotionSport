// Classic worker for the MediaPipe Emscripten loader (importScripts).
importScripts('./vision.js')
let model
onmessage = async ({data}) => {
  try {
    if (data.players) {
      const files = await vision.FilesetResolver.forVisionTasks(new URL('.',location.href).href.slice(0,-1))
      model = await vision.PoseLandmarker.createFromOptions(files,{
        baseOptions:{modelAssetPath:new URL('./lite.task',location.href).href,delegate:'CPU'},
        runningMode:'VIDEO', numPoses:Math.min(6,data.players+1),
        minPoseDetectionConfidence:.55, minTrackingConfidence:.55
      })
      postMessage({ready:true})
      return
    }
    const {landmarks,worldLandmarks}=model.detectForVideo(data.image,data.time)
    postMessage({time:data.time,people:landmarks.map((image,i)=>({image,world:worldLandmarks[i]}))})
  } catch (error) {
    postMessage({error:String(error)})
  } finally { data.image?.close() }
}
