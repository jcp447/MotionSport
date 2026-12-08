import { BufferGeometry, Float32BufferAttribute } from 'three'

export const ankleHeight = .115
export const heelPivot = -.102
export const toePivot = .267

// Cross-sections in metres along the heel, arch, ball of the foot and toes.
export const footSections = [
  [heelPivot,.044,-.035],[-.078,.077,.016],[-.023,.085,.035],
  [.073,.069,-.021],[.152,.096,-.051],[.220,.086,-.060],[toePivot,.049,-.077],
] as const

export function tennisFootGeometry() {
  const positions: number[] = [], uv: number[] = [], indices: number[] = []
  for (const [section,[z,width,top]] of footSections.entries()) {
    const floor = -ankleHeight
    const ring = [
      [-width*.72,floor],[width*.72,floor],[width,floor+.021],[width*.82,top-.009],
      [width*.49,top],[-width*.49,top],[-width*.82,top-.009],[-width,floor+.021],
    ]
    for (const [index,[x,y]] of ring.entries()) {
      positions.push(x,y,z)
      uv.push(section/(footSections.length-1),index/ring.length)
      if (section) {
        const a = (section-1)*ring.length+index, b = (section-1)*ring.length+(index+1)%ring.length
        indices.push(a,b,b+ring.length,a,b+ring.length,a+ring.length)
      }
    }
  }
  const last = (footSections.length-1)*8
  for (let side=1;side<7;side++) indices.push(0,side+1,side,last,last+side,last+side+1)
  const geometry = new BufferGeometry().setIndex(indices)
  geometry.setAttribute('position',new Float32BufferAttribute(positions,3))
  geometry.setAttribute('uv',new Float32BufferAttribute(uv,2))
  geometry.computeVertexNormals()
  return geometry
}
