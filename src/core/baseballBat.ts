export const baseballRadius = .062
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
  [0, 0], [.029, 0], [.042, .008], [.044, .017], [.040, .031],
  [.023, .042], [.020, .055], [.021, .16], [.023, .271], [.025, .308],
] as const

export const baseballBatBarrel = [
  [.025, .308], [.027, .38], [.033, .48], [.046, .60], [.055, .72],
  [.058, .82], [.058, .98], [.055, 1.017], [.045, 1.044], [.032, 1.055], [0, baseballBat.tip],
] as const
