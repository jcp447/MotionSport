import {it,expect} from 'vitest'
import {GripFusion} from '../src/motion/fusion'
import {PoseTimeline} from '../src/motion/timeline'
import {readMotion} from '../src/controller/sensors'
import {Quaternion} from 'three'

function replay(sign:number,hz:number,angle:number,noLinear=false) {
  const filter=new GripFusion(true), timeline=new PoseTimeline()
  for(let i=0;i<=hz*1.5;i++) {
    const t=i*1000/hz, elapsed=Math.max(0,i/hz-1)
    const a=elapsed?{x:2*sign,y:9*sign,z:4*sign}:{x:0,y:0,z:0}
    const e={acceleration:noLinear?null:a,accelerationIncludingGravity:{...a,z:a.z+sign*9.81},
      rotationRate:{alpha:0,beta:0,gamma:elapsed?90:0}} as unknown as DeviceMotionEvent
    const pose=filter.update(readMotion(e,{alpha:elapsed*90,beta:0,gamma:0},angle,t,true),'right')
    if(pose && i%17!==0) timeline.push(JSON.parse(JSON.stringify(pose)),t+8)
  }
  return timeline.sample(1520,false)!
}
for(const hz of [30,60,120])for(const axis of [0,90])it('normalizes opposite acceleration conventions at '+hz+' Hz / '+axis,()=>{
  const ref=replay(1,60,0)
  for(const sample of [replay(-1,hz,axis),replay(-1,hz,axis,true),replay(1/9.81,hz,axis)]){
    expect(new Quaternion().copy(sample.q).angleTo(new Quaternion().copy(ref.q))).toBeLessThan(.002)
    for(const k of ['x','y','z'] as const){
      expect(Math.abs(sample.acceleration[k]-ref.acceleration[k])).toBeLessThan(.2)
      expect(sample.omega[k]).toBeCloseTo(ref.omega[k],3)
    }
  }
})

import {BowlingSwing} from '../src/motion/bowlingSwing'
it('releases after braking on pointer-up without wrist rotation or lift',()=>{
  function roll(sign:number) {
    const fusion=new GripFusion(true), swing=new BowlingSwing()
    for(let i=0;i<100;i++){
      const a={x:0,y:sign*(i<60?0:i<76?-6:i<96?9:-5),z:0}
      const event={acceleration:a,accelerationIncludingGravity:{...a,z:sign*9.81},
        rotationRate:{alpha:0,beta:0,gamma:0}} as unknown as DeviceMotionEvent
      const pose=fusion.update(readMotion(event,{alpha:0,beta:0,gamma:0},0,i*1000/60,true),'right')
      if(pose && i>=60)swing.update(pose)
    }
    return swing.release(1660,1)
  }
  expect(roll(1)?.kind).toBe('roll')
  expect(roll(-1)).toEqual(roll(1))
})
