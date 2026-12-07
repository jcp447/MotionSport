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
export function reboundInStadium(pos: {x:number;y:number;z:number}, v: {x:number;z:number}, radius: number) {
  const rows = Math.min(4,Math.max(0,Math.ceil((pos.y-1.15)/.48)))
  const limit = rows*.9-radius
  for (const {x,z,normalX,normalZ} of walls) {
    const beyond = (pos.x-x)*normalX+(pos.z-z)*normalZ-limit
    if (beyond <= 0) continue
    pos.x -= beyond*normalX
    pos.z -= beyond*normalZ
    const through = v.x*normalX+v.z*normalZ
    if (through <= 0) continue
    v.x -= 1.48*through*normalX
    v.z -= 1.48*through*normalZ
  }
}
