import { Quaternion, Vector3 as V } from 'three'
import data from './tracks.json'

const cache = new Map<string, Int8Array>()
function clip(name: string) {
  const key = name.replace('-', '')
  if (!cache.has(key))
    cache.set(
      key,
      Int8Array.from(atob(data[key as keyof typeof data]), (c) => c.charCodeAt(0)),
    )
  return cache.get(key)!
}
export const names = ['Lúa', 'Rio', 'Zia', 'Axel']
export const accents = ['#ffac30', '#39faff', '#ff63cb', '#b4ff44']
export function hook(b: number) {
  return b >= 4 && ((b - 4) % 32 >= 24 || b >= 84)
}

// Blend directions on the unit sphere before solving
// the chain, so a change of performer never changes the lengths of limbs.
function sample(token: string, beat: number, role: number) {
  const a = clip(token),
    flip = token.startsWith('-') !== (role % 2 === 1)
  const f = Math.min(136, beat * 16),
    i = Math.floor(f),
    next = Math.min(136, i + 1)
  const axis = (j: number) => {
    const k = flip && j >= 6 ? j + (j < 12 ? 6 : -6) : j
    const get = (d: number) =>
      (a[i * 54 + 3 * k + d] * (1 - f + i) + a[next * 54 + 3 * k + d] * (f - i)) / 126
    const v = new V(get(0), get(1), get(2))
    if (flip) {
      v.x *= -1
      if (j === 2 || j === 3) v.negate()
    }
    return v
  }
  return Array.from({ length: 18 }, (_, j) => axis(j))
}
export function frame(parts: string[], count: number, role: number) {
  // Back line answers on the off-beat in verses, in unison on the chorus.
  const beat = Math.min(parts.length * 8, Math.max(0, count - 3))
  const n = Math.min(parts.length - 1, Math.floor(beat / 8)),
    t = beat - n * 8
  const local = (u: number, k: number) =>
    u - (role >= 2 && !hook(4 + k * 8) ? 0.42 * Math.sin((Math.PI * u) / 8) ** 2 : 0)
  const cut = t < 0.5 ? n : n + 1
  const dirs = sample(parts[n], local(t, n), role)
  if (cut > 0 && cut < parts.length && (t < 0.5 || t > 7.65)) {
    // Interpolate across fixed boundary samples. Normalizing a Cartesian
    // crossfade would flip an almost-opposite limb halfway through the edit.
    const prev = sample(parts[cut - 1], local(7.65, cut - 1), role)
    const next = sample(parts[cut], local(0.5, cut), role)
    const u = (beat - cut * 8 + 0.35) / 0.85,
      w = u * u * (3 - 2 * u)
    dirs[0].lerpVectors(prev[0], next[0], w)
    const rotation = new Quaternion(),
      arc = new Quaternion()
    for (let j = 1; j < dirs.length; j++) {
      arc.setFromUnitVectors(prev[j].normalize(), next[j].normalize())
      dirs[j].copy(prev[j]).applyQuaternion(rotation.identity().slerp(arc, w))
    }
  }
  const [root, up, across, belt, face, crown] = dirs
  dirs.slice(1).forEach((v) => v.normalize())
  const hip = new V(root.x * 0.34, 0, 0),
    shoulder = hip.clone().addScaledVector(up, 0.531)
  const sides = [1, -1].map((s, i) => {
    const [arm, fore, palm, leg, shin, foot] = dirs.slice(6 + i * 6)
    const a = shoulder.clone().addScaledVector(across, 0.188 * s)
    const elbow = a.clone().addScaledVector(arm, 0.332)
    const wrist = elbow.clone().addScaledVector(fore, 0.318)
    const joint = hip.clone().addScaledVector(belt, s * 0.098)
    const knee = joint.clone().addScaledVector(leg, 0.435)
    const ankle = knee.clone().addScaledVector(shin, 0.438)
    const toe = ankle.clone().addScaledVector(foot, 0.145)
    return { a, elbow, wrist, hand: wrist.clone().addScaledVector(palm, 0.15), joint, knee, ankle, toe }
  })
  const y = root.y / 3 - Math.min(...sides.flatMap((s) => [s.ankle.y - 0.08, s.toe.y - 0.045]))
  for (const v of [hip, shoulder, ...sides.flatMap((s) => Object.values(s))]) v.y += y
  const head = shoulder.clone().addScaledVector(up, 0.107).addScaledVector(crown, 0.109)
  return { hip, shoulder, head, up, across, belt, face, crown, sides }
}
export type Frame = ReturnType<typeof frame>
export function features({ hip, up, across, belt, face, sides }: Frame) {
  const [r, l] = sides
  const lift = r.ankle.y - l.ankle.y
  const yaw = (v: V) => Math.atan2(v.z, v.x)
  const bend = sides.map((s) =>
    Math.min(
      0.29,
      (Math.max(0, s.knee.clone().sub(s.joint).angleTo(s.ankle.clone().sub(s.knee)) - 0.16) * 0.29) / 1.35,
    ),
  )
  const elbow = (s: typeof r) => Math.atan2(s.elbow.y - s.a.y, Math.abs(s.elbow.x - s.a.x) + 0.06)
  const turn = yaw(across)
  const head = -Math.atan2(face.x, face.z) - turn
  return [
    r.wrist.x - r.a.x,
    r.wrist.y - r.a.y,
    l.a.x - l.wrist.x,
    l.wrist.y - l.a.y,
    hip.x,
    (bend[0] + bend[1]) / 2,
    turn,
    Math.atan2(up.x * Math.cos(turn) + up.z * Math.sin(turn), up.y),
    Math.max(0, lift),
    Math.max(0, -lift),
    yaw(belt),
    Math.atan2(Math.sin(head), Math.cos(head)),
    elbow(r),
    elbow(l),
    ...bend,
  ]
}
