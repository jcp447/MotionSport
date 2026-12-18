export const baseballRadius = .062
// Distances run from the bottom of the knob to the crown of the barrel.
export const batScale = 1.10
export const baseballBat = {
  lowerHand: .104 * batScale,
  upperHand: .104 * batScale + .120,
  contactStart: .263 * batScale,
  sweetSpot: .864 * batScale,
  tip: 1.058 * batScale,
  contactRadius: .048 * batScale,
} as const

export const baseballBatHandle = [
  [0, 0], [.029, 0], [.042, .008], [.044, .017], [.040, .031],
  [.023, .042], [.020, .055], [.021, .16], [.023, .271], [.025, .308],
].map(([r,l]) => [r * batScale,l * batScale] as const)

export const baseballBatBarrel = [
  [.025, .308], [.027, .38], [.033, .48], [.046, .60], [.055, .72],
  [.058, .82], [.058, .98], [.055, 1.017], [.045, 1.044], [.032, 1.055], [0, 1.058],
].map(([r,l]) => [r * batScale,l * batScale] as const)
