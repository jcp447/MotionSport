// The reliable channel accepts discrete vibration durations, including on
// older controllers. Do not send raw, continuously varying milliseconds.
export function swordPulse(strength: number) {
  return strength < 0.31 ? 10 : strength < 0.56 ? 14 : strength < 0.85 ? 19 : 24
}

// Two rails per blade, sampled at the 120 Hz physics rate.
export const bladeSamples = 17
export function bladeFade(age: number, strength: number) {
  const life = 0.155 + 0.055 * strength
  const t = Math.max(0, 1 - age / life)
  return t * t * (3 - 2 * t) * strength
}
