import type {Detection,Joint} from './body'

// Never retimestamp a camera gesture. Arrival time controls only the short
// hold between inferences. Capture age imposes a separate hard expiry.
export class PoseContinuity {
  private confidence=new Uint8Array(33)
  private seen=new Float64Array(33).fill(-Infinity)
  private start:Joint[]=[]
  private end:Joint[]=[]
  private world:Joint[]=[]
  private captured=-Infinity
  private received=-Infinity
  private cadence=50
  private blend=0
  private hold=210

  // Calibration tolerates a skipped inference, but never a frozen stream.
  freshForCalibration(now:number){
    return now-this.received<Math.max(390,this.hold*1.6)&&now-this.captured<810
  }

  weight(now:number){
    const stale=Math.max(now-this.received-this.hold,now-this.captured-680)
    return Math.max(0,Math.min(1,1-stale/210))
  }

  update(d:Detection,at:number,now:number){
    const interval=now-this.received
    if(interval>0&&interval<550)this.cadence=Math.max(interval,.8*this.cadence+.2*interval)
    const previous=this.preview(now)
    this.hold=Math.min(440,Math.max(210,1.65*this.cadence,now-at+45))
    this.blend=Math.min(44,this.cadence*.65)
    this.received=now
    this.captured=at
    this.start=previous??d.image
    const world:Joint[]=[]
    this.end=d.image.map((p,i)=>{
      const w=d.world[i],v=Math.min(p.visibility,w.visibility)
      const tracked=this.confidence[i]&&now-this.seen[i]<this.hold
      const reliable=v>=(tracked?.43:.60)
      this.confidence[i]=Number(reliable)
      const old=this.start[i]
      if(!reliable){
        if(previous&&now-this.seen[i]<Math.min(290,this.hold)){
          world.push(this.world[i])
          return {...old,visibility:.49}
        }
        world.push({...w,visibility:0})
        return {...p,visibility:0}
      }
      this.seen[i]=now
      world.push({...w,visibility:Math.max(.61,v)})
      const distance=Math.hypot(p.x-old.x,p.y-old.y)
      const gain=!previous||!old.visibility||distance>.038?1:distance<.0018?0:.28+.72*distance/.038
      return {...p,x:old.x+(p.x-old.x)*gain,y:old.y+(p.y-old.y)*gain,visibility:Math.max(.61,v)}
    })
    this.world=world
    return {image:this.end,world}
  }

  preview(now:number){
    const weight=this.weight(now)
    if(!weight)return
    const t=Math.max(0,Math.min(1,(now-this.received)/Math.max(1,this.blend)))
    return this.end.map((p,i)=>{
      const a=this.start[i]
      const fast=Math.hypot(p.x-a.x,p.y-a.y)>.038
      const k=fast||!a.visibility?1:t
      return {...p,x:a.x+(p.x-a.x)*k,y:a.y+(p.y-a.y)*k,
        visibility:now-this.seen[i]>this.hold+160?0:p.visibility*weight}
    })
  }
}
