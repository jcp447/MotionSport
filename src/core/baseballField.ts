export const baseballPlateZ = 6
export const baseballBaseOffset = 8
export const baseballBaseDistance = Math.SQRT2 * baseballBaseOffset
export const baseballPitchDistance = 14.45
export const baseballMoundZ = baseballPlateZ - baseballPitchDistance
export const baseballFenceHalfWidth = 31
export const baseballFenceHeight = 2.12
export const baseballCenterFieldDepth = 43
export const baseballPitchScale = baseballPitchDistance / 8.5
export const baseballRunScale = baseballBaseOffset / 4
export const baseballCarryScale = baseballCenterFieldDepth / 17

const centerFenceZ = baseballPlateZ - baseballCenterFieldDepth
const fenceCurve = (baseballCenterFieldDepth - baseballFenceHalfWidth) / baseballFenceHalfWidth ** 2
export const baseballFenceZ = (x: number) => centerFenceZ + fenceCurve * x * x
export const baseballFenceSlope = (x: number) => 2 * fenceCurve * x
export const baseballFirstThirdZ = baseballPlateZ - baseballBaseOffset
export const baseballBaseRoute = [
  [0, baseballPlateZ], [baseballBaseOffset, baseballFirstThirdZ], [0, baseballPlateZ - 2 * baseballBaseOffset],
  [-baseballBaseOffset, baseballFirstThirdZ], [0, baseballPlateZ],
] as const
export const baseballBoard = { x: 0, y: 7.8, z: centerFenceZ - 6, width: 10, height: 2.65 } as const
export const baseballInfieldDirt = { x: 0, z: baseballPlateZ - 9, radiusX: 10.1, radiusZ: 9.0, innerX: 7.8, innerZ: 6.7 }
export const isFairBaseballPosition = (x: number, z: number) => Math.abs(x) <= baseballPlateZ - z
