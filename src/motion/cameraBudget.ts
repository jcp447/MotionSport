// One in flight, zero queued. A slow model never drains a backlog.
export class CameraBudget {
  busy=false
  dropped=0
  level=0
  shared=false
  private slow=0
  private fast=0
  private sent=-Infinity
  private cost=0
  private warming=true
  constructor(private players=1){}
  get width(){return Math.max(this.players>1?512:320,[640,512,384,320][this.level])}
  begin(now:number){
    // Reserve render time on machines where inference shares the main
    // thread. Worker results still run as soon as the newest frame arrives.
    const period=this.shared?Math.max(31,Math.min(200,this.cost*1.65)):31
    if(this.busy||now-this.sent<period){this.dropped++;return false}
    this.sent=now
    this.busy=true
    return true
  }
  finish(now:number,gameHz:number){
    this.busy=false
    const elapsed=now-this.sent
    // Do not let one-off model warmup throttle subsequent frames.
    if(this.warming){
      this.warming=false
      if(elapsed>250)return
    }
    this.cost=this.cost ? .8*this.cost+.2*elapsed : elapsed
    const overloaded=this.cost>38||gameHz>0&&gameHz<40
    this.slow=overloaded?this.slow+1:0
    this.fast=this.cost<23&&gameHz>=50?this.fast+1:0
    if(this.slow>=6||this.fast>=120){
      this.level=Math.max(0,Math.min(3,this.level+(this.slow?1:-1)))
      this.slow=this.fast=0
    }
  }
}
