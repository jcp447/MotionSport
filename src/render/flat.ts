import type { Entity, GameFrame, SportId } from '../core/types'
import { arenas } from './arenas'
import { Vector3 } from 'three'
import { TENNIS_RACKET } from '../motion/arm'
import { contactColors, drawContactOverlay } from './tennisContactOverlay'
import type { ArmPose, Vec3 } from '../motion/types'

type V = [number, number, number]
const ink = '#294f49'
const white = '#fff9df'
const vec = (p: Vec3): V => [p.x, p.y, p.z]

/** Perspective canvas renderer used on devices without WebGL2 and during context loss. */
export class FlatView {
  private ctx: CanvasRenderingContext2D
  private width = 0
  private height = 0
  private depth: number
  private fieldWidth: number
  constructor(private canvas: HTMLCanvasElement, private sport: SportId) {
    const ctx = canvas.getContext('2d')
    if (!ctx) throw new Error('Canvas 2D unavailable')
    this.ctx = ctx
    this.depth = arenas[sport].depth
    this.fieldWidth = arenas[sport].width
  }
  private project(x: number, y: number, z: number) {
    const t = (z / (this.depth + 1.8) + 1) / 2
    const scale = Math.min(this.width / Math.max(8, this.fieldWidth * 2.85), this.height / Math.max(8, this.depth * 1.7))
    const perspective = .65 + t * .46
    return { x: this.width / 2 + x * scale * perspective, y: this.height * (.19 + t * .66) - y * scale * perspective, scale: scale * perspective }
  }
  private line(a: V, b: V, color: string, width = 1.5) {
    const c = this.ctx, p = this.project(...a), q = this.project(...b)
    c.beginPath(); c.moveTo(p.x, p.y); c.lineTo(q.x, q.y)
    c.lineWidth = width; c.strokeStyle = color; c.stroke()
  }
  private quad(x1: number, z1: number, x2: number, z2: number, color: string, y = 0) {
    this.polygon([[x1,y,z1],[x2,y,z1],[x2,y,z2],[x1,y,z2]], color)
  }
  private polygon(coords: V[], color: string) {
    const c = this.ctx
    c.beginPath()
    coords.forEach(([x,y,z], i) => { const p = this.project(x,y,z); if (i) c.lineTo(p.x,p.y); else c.moveTo(p.x,p.y) })
    c.closePath(); c.fillStyle = color; c.fill()
  }
  private oval(x: number,y: number,rx: number,ry: number,color: string) {
    const c = this.ctx
    c.beginPath(); c.ellipse(x,y,Math.max(.5,rx),Math.max(.5,ry),0,0,Math.PI*2); c.fillStyle = color; c.fill()
  }
  private court() {
    const c = this.ctx, { width: w, depth: d, court: color, net } = arenas[this.sport]
    const y = this.sport === 'pingpong' ? 1 : 0
    const bounds = (width: number, depth: number) => {
      for (const sign of [-1,1]) {
        this.line([-width,y,sign*depth],[width,y,sign*depth],white)
        this.line([sign*width,y,-depth],[sign*width,y,depth],white)
      }
    }
    if (this.sport === 'boxing') {
      this.quad(-w-.35,-d-.35,w+.35,d+.35,ink)
      this.quad(-w,-d,w,d,color)
      for (const x of [-w,w]) for (const z of [-d,d]) this.line([x,0,z],[x,1.4,z],ink,5)
      for (const h of [.4,.8,1.2]) for (const sign of [-1,1]) {
        this.line([-w,h,sign*d],[w,h,sign*d],white)
        this.line([sign*w,h,-d],[sign*w,h,d],white)
      }
    } else if (this.sport === 'bowling') {
      for (const lane of [-1,0,1]) {
        const x = lane * 4.08
        this.quad(x-w-.15,-d-.6,x+w+.15,d+2,ink)
        this.quad(x-w,-d-.6,x+w,d+2,color)
        for (let i=1;i<12;i++) this.line([x-w+2*w*i/12,0,-d-.6],[x-w+2*w*i/12,0,d+2],'#ba895c',.8)
        this.line([x-w,0,9],[x+w,0,9],ink,2)
      }
    } else if (this.sport === 'golf') {
      this.quad(-4.5,-14,4.5,12,'#83ba73')
      this.quad(2,-2,5,2,'#e6cb99')
      for (let i=0;i<5;i++) this.quad(-4.5,-13+i*5,4.5,-10.7+i*5,i%2 ? '#80b56c' : '#89bc75')
      this.quad(2,-2,5,2,'#e6cb99')
    } else if (this.sport === 'baseball') {
      const corners: V[] = [[0,0,6],[4,0,2],[0,0,-2],[-4,0,2]]
      this.polygon([[0,0,6.6],[5,0,2],[0,0,-3.3],[-5,0,2]], '#c99570')
      corners.forEach((v,i) => { this.line(v,corners[(i+1)%4],white); const p = this.project(...v); c.fillStyle = white; c.fillRect(p.x-3,p.y-2,6,4) })
    } else {
      this.quad(-w-(y ? .08 : 1),-d-(y ? .08 : 1),w+(y ? .08 : 1),d+(y ? .08 : 1),color,y)
      bounds(w,d)
      if (this.sport === 'tennis' || this.sport === 'badminton') {
        const service = this.sport === 'tennis' ? 6.4 : 1.98
        const inner = this.sport === 'tennis' ? 4.115 : 2.59
        for (const sign of [-1,1]) {
          this.line([sign*inner,0,-d],[sign*inner,0,d],white)
          this.line([-inner,0,sign*service],[inner,0,sign*service],white)
        }
        this.line([0,0,-service],[0,0,service],white)
      } else if (this.sport === 'pingpong') this.line([0,y,-d],[0,y,d],white)
      else for (const sign of [-1,1]) this.line([-w,0,sign*3],[w,0,sign*3],white)
      for (const side of [-1,1]) this.line([side*w,0,0],[side*w,y+net,0],ink,3)
      this.polygon([[-w,y+net*.36,0],[w,y+net*.36,0],[w,y+net,0],[-w,y+net,0]],'rgba(36,74,68,.32)')
      this.line([-w,y+net,0],[w,y+net,0],white,2)
    }
  }

  private drawTrackedArm(e: Entity, arm: ArmPose, scale: number) {
    const yaw = e.yaw ?? (e.z >= 0 ? Math.PI : 0)
    const sin = Math.sin(yaw), cos = Math.cos(yaw)
    const world = (p: Vec3): V => [e.x + cos*p.x + sin*p.z, e.y + p.y, e.z - sin*p.x + cos*p.z]
    const shoulder = world(arm.shoulder), elbow = world(arm.elbow), wrist = world(arm.wrist)
    this.line(shoulder, elbow, '#c38d68', Math.max(2, scale * .18))
    this.line(elbow, wrist, '#c38d68', Math.max(2, scale * .15))
    const offset = new Vector3()
    const facePoint = (x: number, y: number): V => world(offset.set(x, y, 0).applyQuaternion(arm.rotation).add(arm.center))
    const faceEdge = facePoint(-TENNIS_RACKET.radiusX, 0)
    this.line(wrist, faceEdge, ink, Math.max(1.5, scale * .06))
    const rim: V[] = []
    for (let i = 0; i < 20; i++) {
      const angle = i * Math.PI / 10
      rim.push(facePoint(TENNIS_RACKET.radiusX * Math.cos(angle), TENNIS_RACKET.radiusY * Math.sin(angle)))
    }
    this.polygon(rim, '#e7ebae')
    this.ctx.lineWidth = Math.max(1, scale * .043)
    this.ctx.strokeStyle = ink
    this.ctx.stroke()
    for (const fraction of [-.5, 0, .5]) {
      const chord = Math.sqrt(1 - fraction * fraction)
      const { radiusX, radiusY } = TENNIS_RACKET
      this.line(facePoint(radiusX*fraction, radiusY*chord), facePoint(radiusX*fraction, -radiusY*chord), white, .7)
      this.line(facePoint(radiusX*chord, radiusY*fraction), facePoint(-radiusX*chord, radiusY*fraction), white, .7)
    }
  }

  private drawTennisTrace(tennis: NonNullable<GameFrame['tennis']>, ball?: Vec3) {
    drawContactOverlay(tennis, ball, (layer, a, b) => {
      this.line(vec(a), vec(b), contactColors[layer], layer === 'margin' ? 1 : 1.8)
    })
    const trail = tennis.trail
    for (let i = 1; i < trail.length; i++) this.line(vec(trail[i-1]), vec(trail[i]), '#fff2a1', 1.8)
    if (tennis.impact) {
      const p = this.project(...vec(tennis.impact.position))
      const c = this.ctx
      c.beginPath()
      c.arc(p.x, p.y, Math.max(4, .18 * p.scale), 0, 2 * Math.PI)
      c.lineWidth = 2
      c.strokeStyle = '#ff714f'
      c.stroke()
    }
  }

  private drawEntity(e: Entity, time: number) {
    const p = this.project(e.x,e.y,e.z), floor = this.project(e.x,0,e.z), scale = p.scale
    const shadow = e.kind === 'player' ? .37 : e.kind === 'ball' ? .17 : .14
    this.oval(floor.x, floor.y + 1, scale*shadow, scale*shadow*.32, 'rgba(24,56,47,.23)')
    switch (e.kind) {
      case 'player': {
        const color = e.color || '#c5f25a'
        const arm = this.sport === 'tennis' ? e.arm : undefined
        const bob = arm ? 0 : Math.sin(time*3+e.x)*scale*.023
        for (const sign of [-1,1]) {
          this.line([e.x+sign*.16,e.y+.72,e.z],[e.x+sign*.22,e.y+.13,e.z],ink,scale*.19)
          this.oval(p.x+sign*.22*scale,p.y-.12*scale,scale*.15,scale*.08,white)
        }
        this.oval(p.x,p.y-1.10*scale+bob,.33*scale,.38*scale,color)
        this.oval(p.x,p.y-1.61*scale+bob,.235*scale,.26*scale,'#c38d68')
        this.oval(p.x,p.y-1.77*scale+bob,.235*scale,.128*scale,ink)
        if (arm) {
          this.drawTrackedArm(e, arm, scale)
          break
        }
        this.line([e.x+.24,e.y+1.28,e.z],[e.x+.53,e.y+(e.action?1.5:.90),e.z], '#c38d68',scale*.14)
        if (['tennis','badminton','pingpong'].includes(this.sport)) {
          const handY = e.y + (e.action?1.5:.9)
          this.line([e.x+.50,handY,e.z],[e.x+.85,handY+.14,e.z],ink,2)
          const r = this.project(e.x+.91,handY+.14,e.z)
          this.oval(r.x,r.y,.22*scale,.17*scale,ink)
          this.oval(r.x,r.y,.17*scale,.12*scale,'#e7ebae')
        }
        break
      }
      case 'pin': {
        const lean = Math.sin(e.tilt ?? 0)
        this.line([e.x,.02,e.z],[e.x+lean*.57,.62*Math.cos(e.tilt??0),e.z],white,scale*.19)
        this.oval(p.x+lean*scale*.43,p.y-scale*.48*Math.cos(e.tilt??0),scale*.073,scale*.06,'#db674c')
        break
      }
      case 'flag': {
        this.line([e.x,0,e.z],[e.x,2,e.z],white,2)
        this.polygon([[e.x,1.98,e.z],[e.x+.65,1.81,e.z],[e.x,1.63,e.z]],'#ee7a5e'); break
      }
      case 'target': this.oval(p.x,p.y,.3*scale,.1*scale,white); break
      default: {
        const ball = this.sport === 'volleyball' || this.sport === 'bowling' ? .22 : .14
        const color = this.sport === 'tennis' ? '#e2ff67' : this.sport === 'bowling' ? '#345c69' : this.sport === 'pingpong' ? '#ffad64' : white
        this.oval(p.x,p.y,Math.max(3,scale*ball),Math.max(3,scale*ball),color)
      }
    }
  }

  render(frame: GameFrame, time: number, diagnostics = false) {
    const { canvas, ctx: c } = this
    const w = Math.max(1, canvas.clientWidth || canvas.width), h = Math.max(1, canvas.clientHeight || canvas.height)
    const ratio = Math.min(window.devicePixelRatio || 1,1.5)
    if (w !== this.width || h !== this.height || canvas.width !== Math.round(w*ratio)) {
      this.width = w; this.height = h; canvas.width = Math.round(w*ratio); canvas.height = Math.round(h*ratio)
      c.setTransform(ratio,0,0,ratio,0,0)
    }
    c.fillStyle = arenas[this.sport].sky; c.fillRect(0,0,w,h)
    c.fillStyle = arenas[this.sport].under; c.fillRect(0,h*.145,w,h*.855)
    this.court()
    for (const entity of [...frame.entities].sort((a,b) => a.z-b.z)) this.drawEntity(entity,time)
    if (diagnostics && frame.tennis) this.drawTennisTrace(frame.tennis, frame.entities.find(e => e.id === 'ball'))
  }
}
