export const baseballPlateZ = 6
export const baseballBaseOffset = 14
export const baseballBaseDistance = Math.SQRT2 * baseballBaseOffset
export const baseballPitchDistance = 14.45
export const baseballMoundZ = baseballPlateZ - baseballPitchDistance
export const baseballFenceHalfWidth = 41
export const baseballFenceHeight = 2.65
export const baseballCenterFieldDepth = 60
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
export const baseballBoard = { x: 0, y: 10.1, z: centerFenceZ - 6, width: 16, height: 4.3 } as const
export const baseballInfieldDirt = { z: baseballFirstThirdZ, radiusX: 16.9, radiusZ: 16.9, innerX: 12.2, innerZ: 12.2 }
export const isFairBaseballPosition = (x: number, z: number) => Math.abs(x) <= baseballPlateZ - z
