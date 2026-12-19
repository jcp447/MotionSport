import type { Vec3 } from '../motion/types'

export const netEnd = 6.395
export const netCenter = .914
export const netTop = (x: number) => netCenter + .156 * Math.abs(x) / netEnd
export const tennisServiceLine = 6.4

export function firstServeBounce(x: number, receivingDepth: number, serverBoxSign: number, touchedNet: boolean) {
  if (receivingDepth<=0 || receivingDepth>tennisServiceLine+.033 || Math.abs(x)>4.148 || x*serverBoxSign>.033) return 'fault'
  return touchedNet ? 'let' : 'good'
}

/** Inside face of the stadium barrier in metres. The corners follow the seating bowl. */
export const stadiumRing = [
  [-9, -23.8], [9,-23.8], [12.4,-20.4], [12.4,20.4],
  [9,23.8], [-9,23.8], [-12.4,20.4], [-12.4,-20.4],
] as const
export const tennisCallSeconds = 2

export const resetFadeSeconds = .18

const walls = stadiumRing.map(([x,z],i) => {
  const [nx,nz] = stadiumRing[(i+1)%stadiumRing.length]
  const length = Math.hypot(nx-x,nz-z)
  const normalX = (nz-z)/length, normalZ = (x-nx)/length
  return {x,z,normalX,normalZ}
})

/** The barrier and the rows behind it absorb speed on dead balls. */
export function reboundInStadium(pos: {x:number;y:number;z:number}, v: {x:number;z:number}, radius: number,
  impact?: (kind: 'wall'|'stands', speed: number) => void) {
  let hit = false
  const rows = Math.min(4,Math.max(0,Math.ceil((pos.y-1.15)/.48)))
  const limit = rows*.9-radius
  for (const {x,z,normalX,normalZ} of walls) {
    const beyond = (pos.x-x)*normalX+(pos.z-z)*normalZ-limit
    if (beyond <= 0) continue
    pos.x -= beyond*normalX
    pos.z -= beyond*normalZ
    const through = v.x*normalX+v.z*normalZ
    if (through <= 0) continue
    impact?.(rows ? 'stands' : 'wall',through)
    hit = true
    v.x -= 1.48*through*normalX
    v.z -= 1.48*through*normalZ
  }
  return hit
}

export type NetContact = {
  surface: 'mesh' | 'tape'; fraction: number; x: number; y: number; z: number; ny: number; nz: number
}

/** Sweep the sphere against the mesh and the rounded cross-section of the headband. */
export function sweepTennisNet(from: Vec3, to: Vec3, radius: number): NetContact | undefined {
  return sweepNetSurface(from,to,radius,netEnd,netTop)
}

export function sweepNetSurface(from: Vec3, to: Vec3, radius:number, halfWidth:number,
  top:(x:number)=>number, bottom=-Infinity, headband=.026): NetContact | undefined {
  const dz = to.z-from.z
  if (Math.min(Math.abs(from.z),Math.abs(to.z))>radius+.04 && from.z*to.z>0) return
  const dx = to.x-from.x, dy = to.y-from.y
  const offset = from.y-top(from.x), rise = dy-top(to.x)+top(from.x)
  const r = radius+headband
  const a = dz*dz+rise*rise, b = from.z*dz+offset*rise, c = from.z*from.z+offset*offset-r*r
  const discriminant = b*b-a*c
  if (a>1e-12 && discriminant>=0 && b<0) {
    const fraction = (-b-Math.sqrt(discriminant))/a
    const x = from.x+dx*fraction, y = from.y+dy*fraction, z = from.z+dz*fraction
    const height = y-top(x)
    if (fraction>=0 && fraction<=1 && Math.abs(x)<=halfWidth && height>=-.04) {
      const length = Math.hypot(height,z)
      return {surface:'tape',fraction,x,y,z,ny:height/length,nz:z/length}
    }
  }
  const side = Math.sign(from.z)
  if (!side || side*dz>=0) return
  const fraction = (side*radius-from.z)/dz
  if (fraction<0 || fraction>1) return
  const x = from.x+dx*fraction, y = from.y+dy*fraction
  if (Math.abs(x)<=halfWidth && y>=bottom-radius && y<=top(x)) return {surface:'mesh',fraction,x,y,z:side*radius,ny:0,nz:side}
}

/** Restitution along the contact normal and friction along the strings or tape. */
export function reboundFromNet(velocity: Vec3, spin: Vec3, hit: NetContact) {
  const {ny,nz,surface} = hit
  const approach = Math.max(0,-(velocity.y*ny+velocity.z*nz))
  const tape = surface==='tape'
  const speed = Math.hypot(velocity.x,velocity.y,velocity.z)
  const grip = tape ? .89/(1+.036*approach) : .33
  const restitution = tape ? .365/(1+.016*approach) : Math.min(.14,.035+approach*.006)
  const tangent = (velocity.y*nz-velocity.z*ny)*grip
    - Math.max(-1.2,Math.min(1.2,spin.x*.009))*(tape ? 1 : .35)
  velocity.x = velocity.x*grip+Math.max(-.85,Math.min(.85,spin.y*.006))*nz
  velocity.y = approach*restitution*ny+tangent*nz
  velocity.z = approach*restitution*nz-tangent*ny
  // The flexible cord dissipates the vertical kick instead of acting as
  // a rigid cylinder. A spinning ball cannot gain translational energy.
  if (tape && velocity.y>0) velocity.y=3.45*Math.tanh(velocity.y/3.45)
  const after=Math.hypot(velocity.x,velocity.y,velocity.z)
  if (after>speed) {
    const scale=speed/after
    velocity.x*=scale
    velocity.y*=scale
    velocity.z*=scale
  }
  spin.x *= tape ? .73 : .39
  spin.y *= grip
  spin.z *= grip
  return approach
}
