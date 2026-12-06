import { describe, expect, it } from 'vitest'
import { Quaternion, Vector3 } from 'three'
import { readMotion } from '../src/controller/sensors'
import { solveArm } from '../src/motion/arm'
import { GripFusion } from '../src/motion/fusion'
import type { MotionPose } from '../src/motion/types'

const zero = { x: 0, y: 0, z: 0 }

function turnPhone(hand: MotionPose['hand'], axis: Vector3, degrees: number) {
  const sensor = new GripFusion()
  const t0 = 1000
  const side = hand === 'right' ? -1 : 1
  // At the prescribed grip (screen facing player, top 30° above horizontal),
  // vertical proper acceleration has these raw phone coordinates.
  const neutralGravity = new Vector3(side * 9.81 * Math.cos(Math.PI / 6), 9.81 * .5, 0)
  let neutral: MotionPose | null = null, after: MotionPose | null = null
  for (let i = 0; i <= 120; i++) {
    const moving = i > 60, t = t0 + i * 1000 / 60
    const reversed = new Quaternion().setFromAxisAngle(axis, -degrees * Math.PI / 180 * Math.max(0, i - 60) / 60)
    const gravity = neutralGravity.clone().applyQuaternion(reversed)
    const rates = moving ? axis.clone().multiplyScalar(degrees) : zero
    const physical = readMotion({
      acceleration: zero, accelerationIncludingGravity: gravity,
      rotationRate: { alpha: rates.x, beta: rates.y, gamma: rates.z },
    } as unknown as DeviceMotionEvent, null, 0, t, true)
    const pose = sensor.update(physical, hand)
    if (i === 60) neutral = pose
    if (i === 120) after = pose
  }
  expect(neutral).not.toBeNull()
  expect(after).not.toBeNull()
  return [solveArm(neutral!), solveArm(after!)]
}

describe.each(['right', 'left'] as const)('real phone axis conventions in the %s hand', hand => {
  it('turns the string plane 60° for a 60° twist around the phone length, keeping the shaft in place', () => {
    const [before, after] = turnPhone(hand, new Vector3(0, 1, 0), 60)
    const racketNormal = new Vector3(0, 0, 1).applyQuaternion(after.rotation)
    expect(racketNormal.angleTo(new Vector3(0, 0, 1))).toBeCloseTo(Math.PI / 3, 5)
    expect(new Vector3().copy(before.center).distanceTo(after.center)).toBeLessThan(1e-5)
    expect(new Vector3().copy(before.wrist).distanceTo(after.wrist)).toBeLessThan(1e-5)
  })
  it('swings the racket into the court and away on opposite horizontal sweeps', () => {
    const side = hand === 'right' ? -1 : 1
    const physicalVertical = new Vector3(side * Math.cos(Math.PI / 6), .5, 0)
    const [before, outward] = turnPhone(hand, physicalVertical, -side * 60)
    const [, inward] = turnPhone(hand, physicalVertical, side * 60)
    expect(outward.center.z - before.center.z).toBeGreaterThan(.5)
    expect(inward.center.z - before.center.z).toBeLessThan(-.5)
    expect(new Vector3(0, 0, 1).applyQuaternion(outward.rotation).x * side).toBeCloseTo(-Math.sin(Math.PI / 3), 5)
  })
})
