import { Quaternion } from 'three/src/math/Quaternion.js'
import { Vector3 } from 'three/src/math/Vector3.js'
import { stringsToPhone } from './grip'
import type { MotionPose } from './types'

// GripFusion has already removed gravity and projected acceleration into
// athlete space. Undo only the racket mount, then acquire the leading edge
// in guard. Lock its sign through hooks, including past a quarter turn.
export class BoxingGrip {
  private epoch = -1
  private hand?: MotionPose['hand']
  private edge = 0
  read(p: MotionPose): MotionPose {
    if (p.epoch !== this.epoch || p.hand !== this.hand) {
      this.epoch = p.epoch
      this.hand = p.hand
      this.edge = 0
    }
    const mount = stringsToPhone(p.hand)
    const device = new Quaternion().copy(p.q).multiply(mount.clone().invert())
    const right = new Vector3(1, 0, 0).applyQuaternion(device)
    if (!this.edge && Math.abs(right.z) > 0.72) this.edge = Math.sign(right.z)
    const axis = this.edge ? right.multiplyScalar(this.edge) : new Vector3(0, 1, 0).applyQuaternion(device)
    const q = new Quaternion().setFromUnitVectors(new Vector3(0, 0, 1), axis)
    const omega = new Vector3()
      .copy(p.omega)
      .applyQuaternion(mount)
      .applyQuaternion(device)
      .applyQuaternion(q.clone().invert())
    return { ...p, q: { x: q.x, y: q.y, z: q.z, w: q.w }, omega: { x: omega.x, y: omega.y, z: omega.z } }
  }
}
