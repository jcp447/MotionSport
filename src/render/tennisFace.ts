import { CanvasTexture, Mesh, MeshBasicMaterial, PlaneGeometry, SRGBColorSpace } from 'three'
import type { Entity } from '../core/types'
import type { TennisExpression } from '../core/tennisEvents'

const skinTones = ['#eac3a1','#c78f6c','#a77052','#edb594','#8d583f','#d69e78','#bb805d']
const hairTones = ['#30262e','#654037','#2c2833','#8d5039','#433234','#927049','#402e29']
const irisTones = ['#754828','#3a726a','#47779a','#564050','#827241','#456450']
export const faceHeight = 1.616
export const faceDepth = .022
const graphicWidth = .402, graphicHeight = .37, graphicLift = -.018

export function tennisFaceProfile(entity: Entity) {
  let hash = 2166136261
  for (const char of (entity.faceKey ?? entity.id).normalize('NFC'))
    hash = Math.imul(hash ^ char.charCodeAt(0),16777619)
  const seed = hash >>> 0
  const variant = seed % 4
  return {skin:skinTones[seed%skinTones.length],hair:hairTones[(seed>>>5)%hairTones.length],
    iris:irisTones[(seed>>>11)%irisTones.length], variant, fringe:(seed>>>18)%4,
    width:[.236,.221,.245,.229][variant], height:[.252,.263,.242,.257][variant], depth:.225}
}
export type TennisFaceProfile = ReturnType<typeof tennisFaceProfile>

export function paintTennisFace(ctx: CanvasRenderingContext2D, profile: TennisFaceProfile, mood: TennisExpression) {
  const joy = mood === 'happy' || mood === 'celebrate'
  const tense = mood === 'focus' || mood === 'frustrated'
  const surprised = mood === 'surprised', tired = mood === 'defeat'
  const eyeHeight = surprised ? 17 : joy ? 10 : tired ? 7 : tense ? 10 : 13
  const spread = 29 + profile.variant
  const ink = '#342737'
  ctx.clearRect(0,0,128,128)
  ctx.lineCap = 'round'
  ctx.lineJoin = 'round'
  function ellipse(x:number,y:number,rx:number,ry:number,color:string) {
    ctx.beginPath(); ctx.ellipse(x,y,rx,ry,0,0,Math.PI*2); ctx.fillStyle = color; ctx.fill()
  }
  for (const side of [-1,1]) {
    const x = 64+side*spread, y = 55
    const eyeWidth = profile.variant===2 ? 19 : 17
    ctx.save(); ctx.translate(x,y)
    ctx.rotate(side*(tense ? -.11 : tired ? .11 : profile.variant*.038))
    ctx.beginPath(); ctx.moveTo(-eyeWidth,1)
    ctx.quadraticCurveTo(-eyeWidth*.53,-eyeHeight-3,0,-eyeHeight)
    ctx.quadraticCurveTo(eyeWidth*.60,-eyeHeight,eyeWidth,1)
    ctx.quadraticCurveTo(0,eyeHeight+10,-eyeWidth,1)
    ctx.fillStyle = '#fff6e8'; ctx.fill()
    ctx.save(); ctx.clip()
    ellipse(-side*1.6,1,7.8,Math.min(11,eyeHeight*.9),profile.iris)
    ellipse(-side*1.6,.6,4.0,Math.min(7.5,eyeHeight*.63),ink)
    ellipse(-side*1.6-2.2,-2.8,2.4,2.4,'#ffffff')
    ellipse(-side*1.6+2.7,3.8,1.3,1.2,'#dfe5ff')
    ctx.restore()
    ctx.strokeStyle = ink; ctx.lineWidth = profile.variant === 1 ? 2.8 : 3.6
    ctx.stroke()
    ctx.restore()
    const level = surprised ? 30 : tense ? 34 : 34-profile.variant
    ctx.beginPath(); ctx.moveTo(x-side*14,level+(tense ? 7 : tired ? -1 : 0))
    ctx.quadraticCurveTo(x-side*1,level-(joy ? 5 : 6),x+side*14,level+(tired ? 6 : profile.variant-2))
    ctx.strokeStyle = profile.hair; ctx.lineWidth = 3.8+profile.variant*.48; ctx.stroke()
    if (joy || tired) ellipse(x+side*5,78,8,2.2,'#cb686c77')
  }
  // The shallow highlight and shadow read as a nose on the curved face shell.
  ctx.beginPath();ctx.moveTo(65,64);ctx.quadraticCurveTo(59,76,61,79)
  ctx.quadraticCurveTo(64,82,69,77);ctx.strokeStyle='#7d4a5355';ctx.lineWidth=2.2;ctx.stroke()
  const y = 94, width = joy ? 19 : tired ? 13 : 11
  ctx.strokeStyle = '#683644'; ctx.lineWidth = 3.4
  if (surprised) {
    ellipse(64,y,8.5,9.5,'#683644'); ellipse(64,y+4,4.8,2.2,'#dd8286')
  } else if (joy) {
    ctx.beginPath();ctx.moveTo(64-width,y-4);ctx.quadraticCurveTo(64,y+3,64+width,y-4)
    ctx.quadraticCurveTo(64,y+(mood === 'celebrate' ? 26 : 20),64-width,y-4)
    ctx.fillStyle='#6b3649';ctx.fill();ctx.save();ctx.clip()
    ctx.fillStyle='#fff4e5';ctx.fillRect(45,y-5,38,7);ellipse(64,y+11,8,4,'#dc7a86');ctx.restore()
  } else {
    ctx.beginPath();ctx.moveTo(64-width,y+2)
    ctx.quadraticCurveTo(65,y+(tired || mood === 'frustrated' ? -9 : tense ? 0 : 7),64+width,y+1)
    ctx.stroke()
  }
}

export function tennisFaceCanvas() {
  if (typeof document === 'undefined') return
  const surface = document.createElement('canvas')
  surface.width = surface.height = 128
  const ctx = surface.getContext('2d')
  if (ctx) return {surface,ctx}
}

/** A single curved decal follows the head. Uploads happen only on expression changes. */
export class TennisFace extends Mesh<PlaneGeometry,MeshBasicMaterial> {
  private expression?: TennisExpression
  private texture: CanvasTexture
  constructor(private canvas: NonNullable<ReturnType<typeof tennisFaceCanvas>>,private profile: TennisFaceProfile) {
    const texture = new CanvasTexture(canvas.surface)
    texture.colorSpace = SRGBColorSpace
    const geometry = new PlaneGeometry(graphicWidth,graphicHeight,12,10)
    const points = geometry.getAttribute('position')
    for (let i=0;i<points.count;i++) {
      const x = points.getX(i), y = points.getY(i)+graphicLift
      const depth = Math.sqrt(Math.max(.04,1-(x/profile.width)**2-(y/profile.height)**2))
      points.setXYZ(i,x,y+faceHeight,faceDepth+profile.depth*depth+.008)
    }
    geometry.computeVertexNormals()
    super(geometry,new MeshBasicMaterial({map:texture,alphaTest:.22}))
    this.texture = texture
    this.show('ready')
  }

  show(expression: TennisExpression) {
    if (this.expression === expression) return
    this.expression = expression
    paintTennisFace(this.canvas.ctx,this.profile,expression)
    this.texture.needsUpdate = true
  }

  release() {
    this.texture.dispose()
    this.material.dispose()
  }
}
