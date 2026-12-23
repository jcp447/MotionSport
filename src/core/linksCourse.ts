// Compact par 3–4 routes. Distances and elevations are in simulation metres.
export const holes = [
  { teeX: 0, x: -2, z: -6, par: 3, wind: 0.26 },
  { teeX: -2.25, x: 3, z: -9, par: 3, wind: -0.5 },
  { teeX: 2.75, x: -1, z: -11, par: 4, wind: 0.72 },
]
export const grove = [
  [-4.7, 3],
  [4.9, 5],
  [-5.2, -4],
  [5, -5.7],
  [0.55, -4.6],
]
export function elevation(x: number, z: number) {
  const rise = Math.max(0, Math.min(1, (6 - z) / 6))
  return rise * rise * (0.14 + 0.09 * Math.sin(x * 0.71 + z * 0.38) + 0.075 * Math.cos(z * 0.76))
}
export function pond(x: number, z: number) {
  return ((x + 2.85) / 1.94) ** 2 + ((z - 0.4) / 1.62) ** 2 < 1
}
