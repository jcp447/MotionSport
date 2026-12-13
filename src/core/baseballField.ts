export const baseballPlateZ = 6
export const baseballMoundZ = -2.5
export const baseballFenceHalfWidth = 12
export const baseballFenceHeight = 1.86
const centerFenceZ = -11
const foulPoleZ = baseballPlateZ - baseballFenceHalfWidth
const fenceCurve = (foulPoleZ - centerFenceZ) / baseballFenceHalfWidth ** 2
export const baseballFenceZ = (x: number) => centerFenceZ + fenceCurve * x * x
export const baseballFenceSlope = (x: number) => 2 * fenceCurve * x
export const baseballBaseRoute = [[0, baseballPlateZ], [4, 2], [0, -2], [-4, 2], [0, baseballPlateZ]] as const
export const baseballBoard = { x: 0, y: 5.38, z: -20.39 } as const
export const isFairBaseballPosition = (x: number, z: number) => Math.abs(x) <= baseballPlateZ - z
