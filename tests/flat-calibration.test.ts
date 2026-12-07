import { Euler, Quaternion, Vector3 } from 'three'
import { expect, it } from 'vitest'
import { GripFusion } from '../src/motion/fusion'
import { solveArm } from '../src/motion/arm'
import { flatPhone } from '../src/motion/grip'

const up = new Vector3(0,1,0), top = new Vector3(0,0,1)
for (const hand of ['right','left'] as const) {
  it.each([0, 1.37])('maps the physical screen and shaft through flat calibration at heading %s (' + hand + ')', heading => {
    const sensor = new GripFusion(true)
    let time = 0
    const yaw = new Quaternion().setFromAxisAngle(top,heading)
    const sample = (rotation: Quaternion) => {
      const e = new Euler().setFromQuaternion(yaw.clone().multiply(rotation), 'ZXY')
      const d = 180/Math.PI
      return sensor.update({t:time+=1000/60, rotation:null,gravity:null,linear:null,
        orientation:{alpha:e.z*d,beta:e.x*d,gamma:e.y*d}},hand)
    }
    const vertical = new Quaternion().setFromAxisAngle(new Vector3(1,0,0), Math.PI/2)
    for (let i=0;i<60;i++) expect(sample(vertical)).toBeNull()
    for (let i=0;i<60;i++) sample(new Quaternion())
    expect(sensor.ready).toBe(true)
    const side = hand==='left' ? -1 : 1
    for (const normal of [up, new Vector3(side,0,0), top, new Vector3(0,-.2,1),
      new Vector3(0,.2,1), new Vector3(0,0,-1),new Vector3(0,.2,-1),new Vector3(0,-.2,-1)]) {
      const turn = new Quaternion().setFromUnitVectors(up,normal.clone().normalize())
      const raw = flatPhone.clone().invert().multiply(turn).multiply(flatPhone)
      const arm = solveArm(sample(raw)!)
      expect(top.clone().applyQuaternion(arm.rotation).angleTo(normal)).toBeLessThan(1e-6)
      expect(new Vector3(1,0,0).applyQuaternion(arm.rotation).angleTo(top.clone().applyQuaternion(turn))).toBeLessThan(1e-6)
    }
  })
}
