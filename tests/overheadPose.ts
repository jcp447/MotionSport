import { Quaternion, Vector3 } from 'three'
export function overheadPose(t: number, mirror = 1) {
  // High backswing, then rotate the shaft forward through the toss.
  const forward = -.65 + Math.min(1.65, Math.max(0, t - .87)*6)
  return new Quaternion().setFromAxisAngle(new Vector3(1,0,0), forward)
    .multiply(new Quaternion().setFromAxisAngle(new Vector3(0,0,1), -mirror*.91))
}
