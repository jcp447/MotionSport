/** Advance by the distance to contact divided by a bound on relative travel. */
export function sweepContact(bound: number, clearance: (fraction: number) => number) {
  let fraction = 0
  for (let i = 0; i < 32 && fraction <= 1; i++) {
    const gap = clearance(fraction)
    if (gap <= .0004) return fraction
    if (bound < .00001) break
    fraction += gap / bound
  }
}
