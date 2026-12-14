// Distances run from the bottom of the knob to the crown of the barrel.
export const baseballBat = {
  lowerHand: .104,
  upperHand: .224,
  contactStart: .263,
  sweetSpot: .864,
  tip: 1.058,
  contactRadius: .048,
} as const

export const baseballBatHandle = [
  [0, 0], [.027, 0], [.036, .008], [.039, .017], [.035, .031],
  [.023, .042], [.020, .055], [.021, .16], [.023, .271], [.025, .308],
] as const

export const baseballBatBarrel = [
  [.025, .308], [.028, .38], [.034, .48], [.043, .60], [.050, .72],
  [.053, .82], [.053, .98], [.052, 1.017], [.045, 1.044], [.032, 1.055], [0, baseballBat.tip],
] as const
