import * as THREE from 'three'
import { faceAtlas, expressions } from '../characters/face'
import { hairColors, kitColors, skinColors, type Traits } from '../characters/profile'
import type { TennisExpression } from '../core/tennisEvents'
import { Shapes } from './shapes'

/** Geometry in actor coordinates. Gameplay bones and contact surfaces live outside this group. */
export const avatarHeadHeight = 1.529
const headForms = [
  [.249,.308,.231,.50,.02,0], [.275,.285,.245,.47,.02,.025], [.224,.331,.222,.51,0,0],
  [.250,.317,.231,.32,0,-.015], [.269,.288,.238,.30,.015,0], [.252,.314,.227,.51,-.22,.01],
  [.249,.303,.238,.40,.22,0], [.252,.316,.231,.54,-.27,0], [.265,.292,.239,.52,-.04,.075],
] as const
function dimensions(p:Traits,y:number) {
  const [width,height,depth,round,jaw,cheek]=headForms[p.head]
  const at=y/height, lower=Math.max(0,-at), curve=Math.max(0,1-at*at)
  return [width*curve**round*(1+(jaw+p.jaw*.035)*lower+(cheek+p.cheeks*.026)*Math.exp(-((at+.31)**2)*13)),
    depth*curve**.47, height] as const
}
function front(p:Traits,x:number,y:number) {
  const [wide,deep]=dimensions(p,y)
  return deep*Math.sqrt(Math.max(.001,1-(x/Math.max(.001,wide))**2))
}
function headGeometry(p:Traits) {
  const geometry=new THREE.SphereGeometry(1,24,17)
  const points=geometry.attributes.position
  const height=headForms[p.head][1]
  for(let i=0;i<points.count;i++) {
    const y=points.getY(i)*height, phi=Math.atan2(points.getX(i),points.getZ(i))
    const [wide,deep]=dimensions(p,y)
    points.setXYZ(i,Math.sin(phi)*wide,y,Math.cos(phi)*deep)
  }
  geometry.computeVertexNormals()
  return geometry
}
function hairCap(p:Traits) {
  const style=p.hair>=14?9:p.hair
  const [extra,edge,back,part]=[
    [0,0,0,0],[.010,.42,.71,.05],[.033,.27,.68,.17],[.053,.14,.67,.29],[.052,.23,.76,.14],
    [.075,.22,.75,.19],[.04,.28,1.08,.12],[.039,.26,1.35,.10],[.055,.23,1.34,.14],[.04,.27,.82,.16],
    [.023,.49,.79,.27],[.052,.33,.92,.026],[.041,.24,1.02,.16],[.056,.34,.82,.115],
  ][style]
  const vertices:number[]=[], indices:number[]=[]
  const segments=26,rings=9
  const height=headForms[p.head][1]
  for(let j=0;j<=rings;j++) for(let i=0;i<=segments;i++) {
    const a=2*Math.PI*i/segments
    const facing=Math.cos(a), wave=Math.sin(a)
    const edgeAt=edge-back*(.5-facing*.5)+part*Math.sin(a+(style===3?.65:0))*Math.max(0,facing)
      + (style===11?0:Math.cos(a*4)*.026)
    const minEdge=facing>.78 ? (.78-facing)*-.93+.11 : -.966
    const phi=THREE.MathUtils.lerp(.008,Math.acos(THREE.MathUtils.clamp(edgeAt,minEdge,.88)),j/rings)
    const normalY=Math.cos(phi)
    const [w,d]=dimensions(p,normalY*height)
    const volume=extra*(.95+.10*Math.sin(3*a)*Math.sin(phi))+.004
    const end=Math.max(0,-normalY-.59)
    const long=style===7||style===8
    vertices.push(wave*(w+volume*Math.sin(phi))*(1+end*.36),
      normalY*(height+extra)-end*(long?.30:style===6?.15:0),
      facing*(d+volume*Math.sin(phi))-end*(long?.29:.13))
    if(i===segments||j===rings) continue
    const n=j*(segments+1)+i
    indices.push(n,n+segments+1,n+1,n+1,n+segments+1,n+segments+2)
  }
  const cap=new THREE.BufferGeometry()
  cap.setAttribute('position',new THREE.Float32BufferAttribute(vertices,3))
  cap.setIndex(indices);cap.computeVertexNormals()
  return cap
}

function characterHair(p:Traits,shapes:Shapes) {
  if(!p.hair) return
  const tone=hairColors[p.hairColor]
  const h=headForms[p.head][1],w=headForms[p.head][0]
  shapes.geometry(hairCap(p),tone)
  if(p.hair>=14)for(const x of p.hair===14?[-.194,.194]:[0]){
    shapes.orb([x,.253,-.099],[.108,.06,.114],kitColors[p.trim],14)
    shapes.orb([x,.311,-.118],[.142,.141,.15],tone,16)
  }
  if(p.hair===5) {
    for(let i=0;i<8;i++) {
      const t=i*Math.PI/4
      shapes.orb([Math.sin(t)*w*.73,h*.74,Math.cos(t)*.162],[.104,.094,.1],tone,10)
    }
    shapes.orb([.02,h*.98,-.02],[.162,.094,.149],tone,12)
  }
  if(p.hair===8) for(const side of [-1,1])
    shapes.orb([side*w*.86,-.139,-.132],[.089,.227,.116],tone,11)
  if(p.hair===9) {
    shapes.orb([0,.045,-.248],[.077,.072,.062],'#d2a864',9)
    shapes.orb([.028,-.049,-.292],[.087,.169,.10],tone,12)
    shapes.orb([.052,-.155,-.299],[.066,.084,.093],tone,9)
  }
  if(p.hair===4||p.hair===13) {
    const side=p.hair===4?1:-1
    shapes.orb([side*.077,h*.90,.032],[.161,.072,.167],tone,13)
  }
  if(p.hair===7||p.hair===8||p.hair===6||p.hair===12) {
    for(const side of [-1,1])
      shapes.orb([side*w*.86,-.092,p.hair===12?-.092:-.117],
        [.057,p.hair===7||p.hair===8?.244:.159,.125],tone,10)
  }
}
function decalGeometry(p:Traits) {
  const geo=new THREE.PlaneGeometry(1,1,14,14)
  const positions=geo.attributes.position, uv=geo.attributes.uv
  const [w,h]=headForms[p.head]
  for(let i=0;i<positions.count;i++) {
    const y=THREE.MathUtils.lerp(-.253,.175,uv.getY(i))*h/.308
    const [wide]=dimensions(p,y)
    const x=positions.getX(i)*Math.min(.462*w/.249,wide*1.96)
    positions.setXYZ(i,x,y,front(p,x,y)+.0032)
  }
  return geo
}
export class CharacterHead extends THREE.Group {
  private atlas?:THREE.CanvasTexture
  private makeup?:THREE.MeshBasicMaterial
  private last=-1
  constructor(p:Traits,material:THREE.Material) {
    super()
    this.name='character-head'
    this.position.y=avatarHeadHeight+p.height*.019
    const shapes=new Shapes()
    const skin=skinColors[p.skin]
    const [w,h]=headForms[p.head]
    shapes.geometry(headGeometry(p),skin)
    if(p.ears) for(const side of [-1,1]) {
      shapes.orb([side*w*.97,-.01,-.012],[p.ears===1?.036:.045,.060,.038],skin,10)
    }
    const size=1+p.noseSize*.077
    const ny=-.068-p.noseY*.006
    const width=[.029,.025,.030,.023,.040,.021,.022,.025][p.nose]*size
    const height=[.027,.036,.036,.043,.027,.039,.020,.050][p.nose]*size
    const depth=[.031,.034,.032,.046,.032,.031,.023,.034][p.nose]*size
    if(p.nose===2||p.nose===3) {
      shapes.orb([0,ny+.015,front(p,0,ny)-.013],[width*.67,height,depth],skin,10)
    }
    shapes.orb([0,ny,front(p,0,ny)-.010],[width,height,depth],skin,10)
    characterHair(p,shapes)
    const accent=kitColors[p.trim]
    if(p.accessory===1||p.accessory===2){
      shapes.geometry(new THREE.CylinderGeometry(w+.036,w+.045,.061,30).scale(1,1,.95).translate(0,.116,0),accent)
      if(p.accessory===2) shapes.orb([0,.092,.259],[.272,.023,.174],accent,20)
    }
    if(p.accessory===3)for(const side of [-1,1]){
      shapes.orb([side*w,0,0],[.073,.107,.099],kitColors[p.lower],16)
      shapes.orb([side*(w+.048),0,0],[.042,.081,.075],accent,16)
    }
    this.add(shapes.mesh(material))
    if(typeof document!=='undefined') {
      const canvas=faceAtlas(p)
      this.atlas=new THREE.CanvasTexture(canvas)
      this.atlas.colorSpace=THREE.SRGBColorSpace
      this.atlas.repeat.set(.25,.5)
      this.atlas.anisotropy=2
      this.makeup=new THREE.MeshBasicMaterial({map:this.atlas,transparent:true,alphaTest:.016,depthWrite:false,
        toneMapped:false, polygonOffset:true,polygonOffsetFactor:-1,polygonOffsetUnits:-1})
      const graphics=new THREE.Mesh(decalGeometry(p),this.makeup)
      graphics.name='character-face'
      graphics.renderOrder=2
      this.add(graphics)
      this.show('ready',false)
    }
    this.scale.set(.49,.47,.49-(h-.285)*.1)
  }

  show(mood:TennisExpression,blink:boolean) {
    const tile=blink&&mood==='ready'?7:Math.max(0,expressions.indexOf(mood))
    if(tile===this.last) return
    this.last=tile
    this.atlas?.offset.set(tile%4*.25,1-(Math.floor(tile/4)+1)*.5)
  }
  setOpacity(opacity:number) {
    if(this.makeup) this.makeup.opacity=opacity
  }
  release() {
    this.atlas?.dispose()
    this.makeup?.dispose()
  }
}
