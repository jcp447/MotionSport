export const baseballPlateZ = 6
export const baseballMoundZ = -2.5
export const baseballFenceHalfWidth = 12
export const baseballFenceHeight = 1.86
export const baseballFenceZ = (x: number) => -11 - .03 * x * x
export const isFairBaseballPosition = (x: number, z: number) => Math.abs(x) <= baseballPlateZ - z
