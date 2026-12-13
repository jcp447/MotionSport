import { bowlingLane } from '../core/bowling'
import { bowlingDashes } from './bowlingLaneView'
import { beachCourt,beachStands,isPoseSport,volleyballTuning } from '../core/volleyball'
import { drawVolleyballContactOverlay, volleyballContactColors } from './volleyballContactOverlay'
import { beachNetLines } from './arenas'
import type { Entity, GameFrame, SportId } from '../core/types'
import { arenas } from './arenas'
import { PerspectiveCamera, Quaternion, Vector3 } from 'three'
import { cameraShot } from './camera'
import { stadiumRing } from '../games/tennisCourt'
import { netEnd, netTop, tennisHandleTail, tennisSeatPitch, projectTennisShadow, tennisBallRadius, tennisColors, tennisBallPanel, tennisFrame, tennisNetShadow, tennisNetOffset, tennisCallPosition, tennisSun, type SunDirection } from './tennisAppearance'
import type { TennisNetRipple } from '../core/tennisEvents'
import type { TennisExpression } from '../core/tennisEvents'
import { faceHeight, paintTennisFace, tennisFaceCanvas, tennisFaceProfile } from './tennisFace'
import { TennisLocomotion, solveTennisLegs, tennisCourtYaw, tennisStrokeStance } from './tennisLocomotion'
import { ankleHeight, footSections } from './tennisFoot'
import type { CourtViewport } from './courtViewports'
import { TENNIS_RACKET } from '../motion/arm'
import { contactColors, drawContactOverlay } from './tennisContactOverlay'
import type { ArmPose, Vec3 } from '../motion/types'

type V = [number, number, number]
const ink = '#294f49'
const white = '#fff9df'
const vec = (p: Vec3): V => [p.x, p.y, p.z]
const ballRGB = {lime:parseInt(tennisColors.lime.slice(1),16),red:parseInt(tennisColors.red.slice(1),16),
  seam:parseInt(tennisColors.seam.slice(1),16)}
type Portrait = { profile: ReturnType<typeof tennisFaceProfile>; canvas: ReturnType<typeof tennisFaceCanvas>; mood?: TennisExpression }

/** Perspective canvas renderer used on devices without WebGL2 and during context loss. */
export class FlatView {
  private ctx: CanvasRenderingContext2D
  private width = 0
  private height = 0
  private depth: number
  private fieldWidth: number
  private tennisCamera?: PerspectiveCamera
  private target = new Vector3()
  private sample = new Vector3()
  private eyeDirection = new Vector3()
  private viewForward = new Vector3()
  private cameraTime?: number
  private second?: FlatView

  constructor(private canvas: HTMLCanvasElement, private sport: SportId, private focus = 'p0',
    private sun: SunDirection = tennisSun, private footsteps = new Map<string,TennisLocomotion>(),
    private portraits = new Map<string,Portrait>(), private secondary = 'p1') {
    const ctx = canvas.getContext('2d')
    if (!ctx) throw new Error('Canvas 2D unavailable')
    this.ctx = ctx
    this.depth = arenas[sport].depth
    this.fieldWidth = arenas[sport].width
    if (isPoseSport(sport) || sport==='bowling') this.tennisCamera = new PerspectiveCamera(47,1,.1,180)
  }
  private project(x: number, y: number, z: number) {
    if (this.tennisCamera) {
      const cam = this.tennisCamera
      const axis = this.eyeDirection.set(x,y,z).sub(cam.position)
      const depth = Math.max(.25,axis.dot(this.viewForward))
      const scale = this.height / (2 * depth * Math.tan(cam.fov*Math.PI/360))
      const p = this.sample.set(x,y,z).project(cam)
      return { x:(p.x+1)*this.width/2, y:(1-p.y)*this.height/2, scale }
    }
    const t = (z / (this.depth + 1.8) + 1) / 2
    const scale = Math.min(this.width / Math.max(8, this.fieldWidth * 2.85), this.height / Math.max(8, this.depth * 1.7))
    const perspective = .65 + t * .46
    return { x: this.width / 2 + x * scale * perspective, y: this.height * (.19 + t * .66) - y * scale * perspective, scale: scale * perspective }
  }
  bowlingListener():Vec3 { return this.tennisCamera?.position??{x:0,y:1.43,z:13}; }

  tennisPoint(at: Vec3, pane = 0): {x:number;y:number} | undefined {
    if (pane === 1) return this.second?.tennisPoint(at)
    if (!this.tennisCamera || !this.width) return
    const p = this.sample.copy(at).project(this.tennisCamera)
    return tennisCallPosition(p.x,p.y)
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
      const {deckEnd,pitEnd,foulLine,apronEnd,spacing,gutterWidth}=bowlingLane
      this.quad(-3.5*spacing,foulLine,3.5*spacing,apronEnd,'#d7ad78')
      for(let lane=-3;lane<=3;lane++) {
        const x=lane*spacing
        this.quad(x-w-gutterWidth,pitEnd,x+w+gutterWidth,foulLine,'#263b3d',-.15)
        this.quad(x-w,deckEnd,x+w,foulLine,color)
        for(let i=1;i<12;i++) this.line([x-w+2*w*i/12,.003,deckEnd],[x-w+2*w*i/12,.003,foulLine],'#ba895c',.85)
        this.polygon([[x-w,.78,pitEnd],[x+w,.78,pitEnd],[x+w,1.53,pitEnd],[x-w,1.53,pitEnd]],'#476f66')
        this.line([x-w,.005,foulLine],[x+w,.005,foulLine],ink,2)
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
      if (this.sport === 'tennis') this.quad(-w-3.1,-d-3.1,w+3.1,d+3.1,tennisFrame)
      this.quad(-w-(y ? .08 : this.tennisCamera ? 0 : 1),-d-(y ? .08 : this.tennisCamera ? 0 : 1),w+(y ? .08 : this.tennisCamera ? 0 : 1),d+(y ? .08 : this.tennisCamera ? 0 : 1),color,y)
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
      else if (this.sport!=='volleyball') for (const sign of [-1,1]) this.line([-w,0,sign*3],[w,0,sign*3],white)
      if (this.tennisCamera) return
      for (const side of [-1,1]) this.line([side*w,0,0],[side*w,y+net,0],ink,3)
      this.polygon([[-w,y+net*.36,0],[w,y+net*.36,0],[w,y+net,0],[-w,y+net,0]],'rgba(36,74,68,.32)')
      this.line([-w,y+net,0],[w,y+net,0],white,2)
    }
  }

  private drawTrackedArm(e: Entity, arm: ArmPose, scale: number) {
    const yaw = tennisCourtYaw(e)
    const sin = Math.sin(yaw), cos = Math.cos(yaw)
    const world = (p: Vec3): V => [e.x + cos*p.x + sin*p.z, e.y + p.y, e.z - sin*p.x + cos*p.z]
    const wrist = world(arm.wrist)
    const offset = new Vector3()
    const facePoint = (x: number, y: number): V => world(offset.set(x, y, 0).applyQuaternion(arm.rotation).add(arm.center))
    const faceEdge = facePoint(-TENNIS_RACKET.radiusX, 0)
    this.line(facePoint(-TENNIS_RACKET.gripToCenter-tennisHandleTail,0),faceEdge,ink,Math.max(1.5,scale*.06))
    const hand = this.project(...wrist)
    this.oval(hand.x,hand.y,hand.scale*.105,hand.scale*.093,'#c38d68')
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

  private drawTennisTerraces() {
    const cam = this.tennisCamera!
    const aisles=this.sport==='volleyball' ? beachStands.flatMap(([[x,z],[,nz]])=>
      Array.from({length:6},(_,i)=>[[x,z+(nz-z)*i/6],[x,z+(nz-z)*(i+1)/6]]))
      : stadiumRing.map((end,i)=>[end,stadiumRing[(i+1)%stadiumRing.length]])
    const sides = aisles.map(([[x,z],[nx,nz]]) => {
      const dx = nx-x, dz = nz-z, wide = Math.hypot(dx,dz)
      return {x,z,dx,dz,wide,depth:this.viewForward.dot(new Vector3((x+nx)/2,0,(z+nz)/2).sub(cam.position))}
    }).sort((a,b)=>b.depth-a.depth)
    for (const {x,z,dx,dz,wide,depth} of sides) {
      // Near grandstands may be behind the camera. Skip them before projection.
      if (depth < 5 || this.viewForward.dot(new Vector3(x,0,z).sub(cam.position)) < 1 ||
          this.viewForward.dot(new Vector3(x+dx,0,z+dz).sub(cam.position)) < 1) continue
      const point = (t: number,y: number,offset: number): V => [x+dx*t+dz/wide*offset,y,z+dz*t-dx/wide*offset]
      this.polygon([point(0,5.6,7.5),point(1,5.6,7.5),point(1,12,7.5),point(0,12,7.5)],'#3e5b55')
      for (let row=7; row>=0; row--) {
        const seat = .80+row*.86, height = 1.20+row*.62
        this.polygon([point(0,height-.31,seat),point(1,height-.31,seat),
          point(1,height,seat),point(0,height,seat)],'#aab49b')
        const count = Math.floor(wide/tennisSeatPitch)
        for (let i=0;i<count;i++) {
          const t = (i+.5)/count
          const p = this.project(...point(t,height+.21,seat))
          if (p.x < -4 || p.x > this.width+4 || p.y < -4 || p.y > this.height+4) continue
          this.oval(p.x,p.y,.17*p.scale,.23*p.scale,['#527785','#ba9b69','#b36757','#83a675'][(i*3+row)%4])
          this.oval(p.x,p.y-.25*p.scale,.123*p.scale,.128*p.scale,'#c79878')
        }
      }
      this.polygon([point(0,0,0),point(1,0,0),point(1,1.08,0),point(0,1.08,0)],'#254e46')
      this.line(point(0,1.09,0),point(1,1.09,0),'#d2d7a4',2)
    }
  }

  private drawTennisNet(ripple?: TennisNetRipple) {
    const vertex = (x:number,y:number): V => [x,y,ripple ? tennisNetOffset(x,y,ripple) : 0]
    this.line(vertex(0,.045),vertex(0,netTop(0)),white,1.9)
    for (let x = -netEnd+.085; x < netEnd; x += .17)
      this.line(vertex(x,.07),vertex(x,netTop(x)),'rgba(37,63,59,.86)',.9)
    for (const x of [-netEnd,netEnd]) {
      this.line([x,0,0],[x,netTop(x),0],ink,3)
      const segments = ripple ? 8 : 1
      for (let i=0;i<segments;i++) {
        const from = x*i/segments, to = x*(i+1)/segments
        this.line(vertex(from,netTop(from)),vertex(to,netTop(to)),white,3.8)
        for (const fraction of [.125,.25,.375,.5,.625,.75,.875])
          this.line(vertex(from,netTop(from)*fraction),vertex(to,netTop(to)*fraction),'rgba(37,63,59,.7)',.8)
      }
    }
  }

  private shadow(p: Vec3, width: number, along: number, alpha: number) {
    const {x,z} = projectTennisShadow(p,this.sun)
    const center = this.project(x,0,z)
    const top = this.project(x,0,z+along), bottom = this.project(x,0,z-along)
    const ry = Math.abs(top.y-bottom.y)/2
    for (const [scale,opacity] of [[1,.28],[.72,.38],[.49,.62]])
      this.oval(center.x,center.y,center.scale*width*scale,ry*scale,`rgba(47,36,32,${alpha*opacity})`)
  }

  private ballSprite?: { canvas: HTMLCanvasElement; ctx: CanvasRenderingContext2D; image: ImageData }
  private drawTennisBall(e: Entity, x: number, y: number, radius: number) {
    const size = 40
    if (!this.ballSprite) {
      const canvas = document.createElement('canvas')
      canvas.width = canvas.height = size
      const ctx = canvas.getContext('2d')
      if (!ctx) return
      this.ballSprite = {canvas,ctx,image:ctx.createImageData(size,size)}
    }
    const {canvas,ctx,image} = this.ballSprite
    const toBall = this.tennisCamera!.quaternion.clone()
    if (e.rotation) toBall.premultiply(new Quaternion().copy(e.rotation).invert())
    const point = new Vector3()
    for (let row=0; row<size; row++) for (let col=0; col<size; col++) {
      const u = (col+.5)*2/size-1, v = 1-(row+.5)*2/size, d = u*u+v*v
      if (d>=1) continue
      point.set(u,v,Math.sqrt(1-d)).applyQuaternion(toBall)
      const panel = tennisBallPanel(point.x,point.y,point.z)
      const color = ballRGB[panel]
      const index = (row*size+col)*4
      const light = panel === 'seam' ? 1 : .81 + .19*Math.sqrt(1-d)
      image.data[index] = (color >> 16)*light
      image.data[index+1] = ((color >> 8)&255)*light
      image.data[index+2] = (color&255)*light
      image.data[index+3] = 255
    }
    ctx.putImageData(image,0,0)
    this.oval(x,y,radius+.65,radius+.65,'#774732')
    this.ctx.drawImage(canvas,x-radius,y-radius,radius*2,radius*2)
  }

  private drawEntity(e: Entity, time: number) {
    const p = this.project(e.x,e.y,e.z), floor = this.project(e.x,0,e.z), scale = p.scale
    const shadow = e.kind === 'player' ? .37 : e.kind === 'ball' ? .17 : .14
    if (!this.tennisCamera) this.oval(floor.x, floor.y + 1, scale*shadow, scale*shadow*.32, 'rgba(24,56,47,.23)')
    switch (e.kind) {
      case 'player': {
        const color = e.color || '#c5f25a'
        const arm = this.sport === 'tennis' ? e.arm : undefined
        if (this.tennisCamera) {
          const gait = this.footsteps.get(e.id)!
          const yaw = e.volleyballDive?.yaw??gait.yaw, cos = Math.cos(yaw), sin = Math.sin(yaw)
          const local = (v: Vec3): V => [e.x+cos*v.x+sin*v.z,e.y+v.y,e.z-sin*v.x+cos*v.z]
          const {offset,legs} = solveTennisLegs(e,gait)
          for (const {hip,knee,ankle,pitch,yaw:footYaw} of legs) {
            this.line(local(hip),local(knee),ink,scale*.19)
            this.line(local(knee),local(ankle),ink,scale*.16)
            const c = Math.cos(pitch), s = Math.sin(pitch)
            const fc = Math.cos(footYaw), fs = Math.sin(footYaw)
            const footPoint = (x: number,y: number,z: number) => {
              const along = y*s+z*c
              return local({x:ankle.x+fc*x+fs*along,y:ankle.y+y*c-z*s,z:ankle.z-fs*x+fc*along})
            }
            const edges = (side: number,sole: boolean) => footSections.map(([z,width,top])=>
              footPoint(side*width,sole ? -ankleHeight : top,z))
            const left = edges(-1,false), right = edges(1,false)
            this.polygon([...edges(-1,true),...left.slice().reverse()],ink)
            this.polygon([...edges(1,true),...right.slice().reverse()],ink)
            this.polygon([...left,...right.reverse()],ink)
          }
          const lean = e.bowlingLean??e.volleyballDive?.lean??e.volleyballFollowThrough
          const trunkPoint = (height:number) => {
            const point = {x:offset.x,y:height+offset.y,z:offset.z}
            if (lean) {
              point.y += (height-.763)*(Math.cos(lean)-1)
              point.z += (height-.763)*Math.sin(lean)
            }
            return local(point)
          }
          const torso = this.project(...trunkPoint(1.11))
          const face = this.project(...trunkPoint(faceHeight))
          let portrait = this.portraits.get(e.id)
          if (!portrait) {
            portrait = {profile:tennisFaceProfile(e),canvas:tennisFaceCanvas()}
            this.portraits.set(e.id,portrait)
          }
          const {profile,canvas} = portrait
          const shift = e.avatar === 'woman'
          const top = .30*scale, bottom = .36*scale
          this.ctx.beginPath()
          this.ctx.moveTo(torso.x-(shift ? .89 : 1.08)*top,torso.y-top)
          this.ctx.lineTo(torso.x+(shift ? .89 : 1.08)*top,torso.y-top)
          this.ctx.lineTo(torso.x+(shift ? 1.08 : .83)*top,torso.y+bottom)
          this.ctx.lineTo(torso.x-(shift ? 1.08 : .83)*top,torso.y+bottom)
          this.ctx.closePath()
          this.ctx.fillStyle = color
          this.ctx.fill()
          this.oval(face.x,face.y,profile.width*scale,profile.height*scale,profile.skin)
          const dx = this.tennisCamera.position.x-e.x, dz = this.tennisCamera.position.z-e.z
          const facing = (cos*dz + sin*dx)/Math.max(1,Math.hypot(dx,dz))
          if (facing<0) this.oval(face.x,face.y+(shift ? .084 : -.027)*scale,profile.width*scale,
            (shift ? .32 : .234)*scale,profile.hair)
          this.oval(face.x+(profile.fringe%2 ? .028 : -.028)*scale,face.y-(.144+profile.variant*.012)*scale,
            profile.width*scale,.109*scale,profile.hair)
          if (facing>.15 && canvas) {
            const mood = e.expression ?? 'ready'
            if (mood !== portrait.mood) {
              paintTennisFace(canvas.ctx,profile,mood)
              portrait.mood = mood
            }
            const width = .403*scale*facing
            const side = (sin*dz-cos*dx)/Math.max(1,Math.hypot(dx,dz))
            this.ctx.drawImage(canvas.surface,face.x+.08*side*scale-width/2,face.y-.164*scale,width,.37*scale)
          }
        } else {
          const bob = Math.sin(time*3+e.x)*scale*.023
          for (const sign of [-1,1]) {
            this.line([e.x+sign*.16,e.y+.72,e.z],[e.x+sign*.22,e.y+.13,e.z],ink,scale*.19)
            this.oval(p.x+sign*.22*scale,p.y-.12*scale,scale*.15,scale*.08,white)
          }
          this.oval(p.x,p.y-1.10*scale+bob,.33*scale,.38*scale,color)
          this.oval(p.x,p.y-1.61*scale+bob,.235*scale,.26*scale,'#c38d68')
          this.oval(p.x,p.y-1.77*scale+bob,.235*scale,.128*scale,ink)
        }
        if(this.sport==='bowling' && e.arm) {
          const yaw=tennisCourtYaw(e), c=Math.cos(yaw), s=Math.sin(yaw)
          const p=e.arm.wrist
          const hand=this.project(e.x+c*p.x+s*p.z,e.y+p.y,e.z-s*p.x+c*p.z)
          const other=this.project(e.x+(p.x<=0?-.41:.41),e.y+.89,e.z+.12)
          const skin=tennisFaceProfile(e).skin
          this.oval(hand.x,hand.y,hand.scale*.092,hand.scale*.078,skin)
          this.oval(other.x,other.y,other.scale*.085,other.scale*.075,skin)
        }
        if (e.hands) {
          const yaw=e.volleyballDive?.yaw??tennisCourtYaw(e), c=Math.cos(yaw), s=Math.sin(yaw)
          for(const {center,rotation} of e.hands) {
            const place=(p:Vec3)=>this.project(e.x+c*p.x+s*p.z,e.y+p.y,e.z-s*p.x+c*p.z)
            const palm=new Quaternion().copy(rotation)
            const hand=place(center)
            const finger=place(new Vector3(0,.098,0).multiplyScalar(volleyballTuning.handScale).applyQuaternion(palm).add(new Vector3().copy(center)))
            const highlight=place(new Vector3(0,.019,.052).multiplyScalar(volleyballTuning.handScale).applyQuaternion(palm).add(new Vector3().copy(center)))
            const skin=tennisFaceProfile(e).skin
            const scale=hand.scale*volleyballTuning.handScale
            this.oval(hand.x,hand.y,scale*.10,scale*.095,skin)
            this.oval(finger.x,finger.y,scale*.078,scale*.069,skin)
            this.oval(highlight.x,highlight.y,scale*.048,scale*.043,'#ffecbe48')
          }
          break
        }
        if (arm) {
          this.drawTrackedArm(e, arm, scale)
          break
        }
        if (!this.tennisCamera) this.line([e.x+.24,e.y+1.28,e.z],[e.x+.53,e.y+(e.action?1.5:.90),e.z], '#c38d68',scale*.14)
        if (['tennis','badminton','pingpong'].includes(this.sport)) {
          if (this.tennisCamera) {
            const yaw = this.footsteps.get(e.id)!.yaw
            const place = (x: number,y: number,z: number): V =>
              [e.x+Math.cos(yaw)*x+Math.sin(yaw)*z,e.y+y,e.z-Math.sin(yaw)*x+Math.cos(yaw)*z]
            const handY = e.action ? 1.5 : .9
            const grip = place(.50,handY,.18), tip = place(.91,handY+.14,.20)
            const hand = this.project(...grip), head = this.project(...tip)
            this.line(place(.50-tennisHandleTail,handY,.18),tip,ink,2)
            this.oval(hand.x,hand.y,.10*scale,.09*scale,'#c38d68')
            this.oval(head.x,head.y,.22*scale,.17*scale,ink)
            this.oval(head.x,head.y,.17*scale,.12*scale,'#e7ebae')
            break
          }
          const handY = e.y + (e.action?1.5:.9)
          this.line([e.x+.50,handY,e.z],[e.x+.85,handY+.14,e.z],ink,2)
          const r = this.project(e.x+.91,handY+.14,e.z)
          this.oval(r.x,r.y,.22*scale,.17*scale,ink)
          this.oval(r.x,r.y,.17*scale,.12*scale,'#e7ebae')
        }
        break
      }
      case 'pin': {
        const axis=new Vector3(0,1,0)
        if(e.rotation) axis.applyQuaternion(new Quaternion().copy(e.rotation))
        const at=(d:number):V=>[e.x+axis.x*d,e.y+axis.y*d,e.z+axis.z*d]
        this.line(at(.025),at(.345),white,scale*.081)
        this.line(at(.252),at(.291),'#bb2637',scale*.055)
        this.line(at(.025),at(.143),'#fff9ec',scale*.112)
        break
      }
      case 'flag': {
        this.line([e.x,0,e.z],[e.x,2,e.z],white,2)
        this.polygon([[e.x,1.98,e.z],[e.x+.65,1.81,e.z],[e.x,1.63,e.z]],'#ee7a5e'); break
      }
      case 'target': this.oval(p.x,p.y,.3*scale,.1*scale,white); break
      default: {
        if (this.sport === 'volleyball' && e.kind==='ball') {
          const r=Math.max(2.4,scale*beachCourt.radius)
          this.oval(p.x,p.y,r,r,'#fff5ce')
          const q=e.rotation
          const a=q ? Math.atan2(q.z+.55*q.x,q.w)*2 : 0
          this.ctx.save(); this.ctx.translate(p.x,p.y); this.ctx.rotate(a)
          this.oval(0,0,r*.45,r,'#259b98'); this.oval(0,0,r*.18,r,'#efb748')
          this.ctx.restore()
          break
        }
        if (this.tennisCamera && e.kind === 'ball') {
          this.drawTennisBall(e,p.x,p.y,Math.max(3,scale*tennisBallRadius))
          break
        }
        const ball = this.sport==='bowling'?bowlingLane.ballRadius:this.sport==='volleyball'?.22:.14
        const color = this.sport === 'tennis' ? '#e2ff67' : this.sport === 'bowling' ? e.color??'#345c69' : this.sport === 'pingpong' ? '#ffad64' : white
        this.oval(p.x,p.y,Math.max(3,scale*ball),Math.max(3,scale*ball),color)
      }
    }
  }

  render(frame: GameFrame, time: number, diagnostics = false, panes?: CourtViewport[], splitRatio = 1.5) {
    const { canvas, ctx: c } = this
    const w = Math.max(1, canvas.clientWidth || canvas.width), h = Math.max(1, canvas.clientHeight || canvas.height)
    const ratio = Math.min(window.devicePixelRatio || 1,splitRatio)
    if (canvas.width !== Math.round(w*ratio) || canvas.height !== Math.round(h*ratio)) {
      canvas.width = Math.round(w*ratio); canvas.height = Math.round(h*ratio)
    }
    if (this.tennisCamera) {
      const dt = this.cameraTime === undefined ? 0 : Math.min(.05,Math.max(0,time-this.cameraTime))
      for (const entity of frame.entities) {
        if (entity.kind !== 'player') continue
        let gait = this.footsteps.get(entity.id)
        if (!gait) { gait = new TennisLocomotion(); this.footsteps.set(entity.id,gait) }
        gait.update(entity,dt,this.sport === 'tennis' ? tennisStrokeStance(frame,entity) : !!entity.airborne || (entity.crouch??0)>.09)
      }
    }
    const primary = panes?.[0] ?? {x:0,y:0,width:w,height:h}
    const other = panes?.[1]
    this.draw(frame,time,diagnostics,primary,ratio,!!other)
    if (other) {
      this.second ??= new FlatView(canvas,this.sport,this.secondary,this.sun,this.footsteps,this.portraits)
      this.second.draw(frame,time,diagnostics,other,ratio,true)
    } else if (this.second) this.second.cameraTime = undefined
    c.setTransform(ratio,0,0,ratio,0,0)
  }

  private draw(frame: GameFrame, time: number, diagnostics: boolean, pane: CourtViewport, ratio: number, clip: boolean) {
    const c = this.ctx, {width:w,height:h} = pane
    this.width = w
    this.height = h
    if (clip) c.save()
    c.setTransform(ratio,0,0,ratio,pane.x*ratio,pane.y*ratio)
    if (clip) {
      c.beginPath()
      c.rect(0,0,w,h)
      c.clip()
    }
    const dt = this.cameraTime === undefined ? 0 : Math.min(.05,Math.max(0,time-this.cameraTime))
    if (this.tennisCamera) {
      const cam = this.tennisCamera
      const shot = cameraShot(this.sport,frame,w/h,this.depth,this.focus,time)
      const blend = this.cameraTime === undefined ? 1 : 1-Math.exp(-4.7*dt)
      cam.position.lerp(this.sample.set(...shot.eye),blend)
      this.target.lerp(this.sample.set(...shot.target),blend)
      cam.lookAt(this.target)
      cam.fov += (shot.fov-cam.fov)*blend
      cam.aspect = w/h
      cam.updateProjectionMatrix()
      cam.updateMatrixWorld()
      cam.getWorldDirection(this.viewForward)
    }
    this.cameraTime = time
    const horizon = this.tennisCamera ? Math.max(0,this.project(0,0,-140*Math.sign(this.tennisCamera.position.z)).y) : h*.145
    c.fillStyle = arenas[this.sport].sky; c.fillRect(0,0,w,h)
    c.fillStyle = arenas[this.sport].under; c.fillRect(0,horizon,w,h-horizon)
    if (this.tennisCamera && isPoseSport(this.sport)) this.drawTennisTerraces()
    this.court()
    const side = Math.sign(this.tennisCamera?.position.z ?? 1)
    const ordered = [...frame.entities].sort((a,b) => side*(a.z-b.z))
    if (frame.bowling) {
      if(frame.bowling.guide) bowlingDashes(frame.bowling.guide,(a,b)=>this.line(vec(a),vec(b),'#36784c',3))
      for(const entity of ordered) {
        if(entity.y>=0) this.shadow(entity,entity.kind==='player'?.35:.10,.082,.30)
        c.save()
        if(entity.kind==='player') c.globalAlpha=1-frame.bowling.aim.ghost*.73
        this.drawEntity(entity,time)
        c.restore()
      }
      if(frame.bowling.setter>0) this.line([-.65,.785-frame.bowling.setter*.71,bowlingLane.headPin+.34],[.65,.785-frame.bowling.setter*.71,bowlingLane.headPin+.34],'#aabebb',5)
      const trail=frame.bowling.debug?.trail??[]
      for(let i=1;i<trail.length;i++) this.line(vec(trail[i-1]),vec(trail[i]),'#ffb85f',1.5)
    } else if (this.tennisCamera) {
      if (this.sport==='tennis') tennisNetShadow((a,b) => this.line(vec(a),vec(b),'rgba(47,36,32,.25)',.75),this.sun)
      for (const e of ordered) {
        const ballShadow=this.sport==='volleyball'?beachCourt.radius:.19
        if (e.kind === 'ball') this.shadow(e,ballShadow+Math.min(e.y,7)*.026,
          (this.sport==='volleyball'?ballShadow*.84:.17)+Math.min(e.y,7)*.021,.64-Math.min(e.y,7)*.035)
        if (e.kind !== 'player') continue
        this.shadow({x:e.x,y:.62,z:e.z},.58,.48,.42)
        if (this.sport==='volleyball') continue
        const pose = e.arm?.center, yaw = pose ? tennisCourtYaw(e) : this.footsteps.get(e.id)!.yaw
        this.shadow(pose ? {x:e.x+pose.x*Math.cos(yaw)+pose.z*Math.sin(yaw), y:e.y+pose.y,
          z:e.z-pose.x*Math.sin(yaw)+pose.z*Math.cos(yaw)} : {x:e.x+.91*Math.cos(yaw),y:e.y+(e.action?1.64:1.04),z:e.z},.30,.14,.29)
      }
      for (const entity of ordered) if (entity.z*side < 0) this.drawEntity(entity,time)
      if (this.sport==='volleyball') {
        const ripple=frame.volleyball?.netRipple
        const vertex=([x,y,z]:V):V=>[x,y,z+(ripple?tennisNetOffset(x,y,ripple,beachCourt.width,beachCourt.meshBottom):0)]
        beachNetLines((a,b)=>this.line(vertex(a),vertex(b),a[1]===beachCourt.net&&b[1]===a[1]?'#fff9e0':'rgba(24,62,54,.7)',a[1]===beachCourt.net&&b[1]===a[1]?3:.8))
        for(const x of [-beachCourt.post,beachCourt.post]) this.line([x,0,0],[x,beachCourt.net,0],'#278880',5)
        for(const x of [-beachCourt.width,beachCourt.width])
          for(let i=0;i<8;i++) this.line([x,beachCourt.net+i*beachCourt.antenna/8,0],
            [x,beachCourt.net+(i+1)*beachCourt.antenna/8,0],i%2?'#fff9e0':'#e87556',2)
      } else this.drawTennisNet(frame.tennis?.netRipple)
      for (const entity of ordered) if (entity.z*side >= 0) this.drawEntity(entity,time)
    } else for (const entity of ordered) this.drawEntity(entity,time)
    if (diagnostics && frame.tennis) this.drawTennisTrace(frame.tennis, frame.entities.find(e => e.id === 'ball'))
    if (diagnostics && frame.volleyball) drawVolleyballContactOverlay(frame.volleyball,
      (a,b,color)=>this.line(vec(a),vec(b),volleyballContactColors[color],1))
    if (clip) c.restore()
  }
}
