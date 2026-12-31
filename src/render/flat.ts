import {bladeFade} from '../core/swordFeedback'
import {paintStar,particle,trailFade} from './boxingEffects'
import {cornerColors} from './ringEffects'
import {table} from '../core/table'
import {grove} from '../core/linksCourse'
import { baseballRadius } from '../core/baseballBat'
import { baseballBat, baseballBatHandle, baseballBatBarrel } from '../core/baseballBat'
import { bowlingLane,bowlingPinBands,bowlingPinProfile } from '../core/bowling'
import { baseballBaseRoute, baseballBoard, baseballInfieldDirt, baseballFenceHalfWidth, baseballFenceHeight, baseballFenceZ, baseballMoundZ, baseballPlateZ } from '../core/baseballField'
import { bowlingFingerHoles } from './bowlingEquipment'
import { bowlingDashes } from './bowlingLaneView'
import { beachCourt,beachStands,isPoseSport,volleyballTuning } from '../core/volleyball'
import { drawVolleyballContactOverlay, volleyballContactColors } from './volleyballContactOverlay'
import { drawBaseballContactOverlay } from './baseballContactOverlay'
import { beachNetLines } from './arenas'
import type { Entity, GameFrame, SportId } from '../core/types'
import { arenas } from './arenas'
import { PerspectiveCamera, Quaternion, Vector3 } from 'three'
import { baseballShowsCatcher, cameraShot } from './camera'
import { stadiumRing } from '../games/tennisCourt'
import { netEnd, netTop, tennisHandleTail, tennisSeatPitch, projectTennisShadow, tennisBallRadius, tennisColors, tennisBallPanel, tennisFrame, tennisNetShadow, tennisNetOffset, tennisCallPosition, tennisSun, type SunDirection } from './tennisAppearance'
import type { TennisNetRipple } from '../core/tennisEvents'
import type { TennisExpression } from '../core/tennisEvents'
import { paintFace } from '../characters/face'
import { fallbackAppearance } from '../characters/catalog'
import { hairColors, kitColors, readTraits, skinColors, type Appearance, type Traits } from '../characters/profile'
import { avatarHeadHeight } from './characterModel'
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
type Portrait = { identity: string; appearance?:Appearance; profile:Traits; canvas?:HTMLCanvasElement; mood?:TennisExpression }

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
  private bowlingTurn?: number
  private second?: FlatView

  constructor(private canvas: HTMLCanvasElement, private sport: SportId, private focus = 'p0',
    private sun: SunDirection = tennisSun, private footsteps = new Map<string,TennisLocomotion>(),
    private portraits = new Map<string,Portrait>(), private secondary = 'p1') {
    const ctx = canvas.getContext('2d')
    if (!ctx) throw new Error('Canvas 2D unavailable')
    this.ctx = ctx
    this.depth = arenas[sport].depth
    this.fieldWidth = arenas[sport].width
    if (isPoseSport(sport) || sport==='bowling' || sport==='baseball' || sport==='boxing' || sport==='sword') this.tennisCamera = new PerspectiveCamera(47,1,.1,180)
  }
  private cameraDepth(x: number, y: number, z: number) {
    const camera = this.tennisCamera
    return camera ? this.eyeDirection.set(x,y,z).sub(camera.position).dot(this.viewForward) : 1
  }
  private project(x: number, y: number, z: number) {
    if (this.tennisCamera) {
      const cam = this.tennisCamera
      const depth = Math.max(.25,this.cameraDepth(x,y,z))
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
  private court(frame:GameFrame) {
    const c = this.ctx, { width: w, depth: d, court: color, net } = arenas[this.sport]
    const y = this.sport === 'pingpong' ? table.top : 0
    const bounds = (width: number, depth: number) => {
      for (const sign of [-1,1]) {
        this.line([-width,y,sign*depth],[width,y,sign*depth],white)
        this.line([sign*width,y,-depth],[sign*width,y,depth],white)
      }
    }
    if (this.sport === 'boxing' || this.sport === 'sword') {
      // In the shoulder view the camera is inside the ropes. Clip before projection.
      const clip = (points: V[], closed: boolean) => {
        const visible: V[] = []
        let a = closed ? points[points.length-1] : points[0]
        for (const b of points) {
          const start = this.cameraDepth(...a)-.15, end = this.cameraDepth(...b)-.15
          if ((start >= 0) !== (end >= 0)) {
            const t = start/(start-end)
            visible.push([a[0]+t*(b[0]-a[0]),a[1]+t*(b[1]-a[1]),a[2]+t*(b[2]-a[2])])
          }
          if (end >= 0) visible.push(b)
          a = b
        }
        return visible
      }
      if(this.sport==='sword'){
        const radius=frame.fight?.duel?.radius??4.12
        for(const r of [radius,radius-.20,radius-.28]){
          const circle=Array.from({length:72},(_,k):V=>[r*Math.sin(k*Math.PI/36),0,r*Math.cos(k*Math.PI/36)])
          this.polygon(clip(circle,true),r===radius?'#ffcd56':r===radius-.20?'#1e4555':color)
        }
        return
      }
      const corners = (h:number):V[] => [[-w,h,-d],[w,h,-d],[w,h,d],[-w,h,d]]
      this.polygon(clip(corners(0),true),color)
      const edge = (a:V,b:V,tint:string,width:number) => {
        const [p,q] = clip([a,b],false)
        if(p&&q)this.line(p,q,tint,width)
      }
      for(const [x,,z] of corners(0)) edge([x,0,z],[x,1.43,z],x*z>0?'#ea4453':'#3368c7',10)
      for(const [i,tint] of ['#366ddb',white,white,'#e73549'].entries()){
        const pts = corners(.38+i*.29)
        pts.forEach((p,j)=>edge(p,pts[(j+1)%4],tint,3))
      }
    } else if (this.sport === 'bowling') {
      const {deckEnd,pitEnd,foulLine,apronEnd,spacing,gutterWidth,gutterDepth,pitDepth}=bowlingLane
      this.quad(-3.5*spacing,foulLine,3.5*spacing,apronEnd,'#d7ad78')
      for(let lane=-3;lane<=3;lane++) {
        const x=lane*spacing
        this.quad(x-w-gutterWidth,pitEnd,x+w+gutterWidth,foulLine,'#263b3d',-gutterDepth)
        this.quad(x-w-gutterWidth,pitEnd,x+w+gutterWidth,deckEnd,'#17272a',-pitDepth)
        this.quad(x-w,deckEnd,x+w,foulLine,color)
        for(const side of [-1,1]) {
          const rail=x+side*(w+gutterWidth)
          this.line([rail,.13,deckEnd],[rail,.13,foulLine],'#63897b',3)
        }
        for(let i=1;i<12;i++) this.line([x-w+2*w*i/12,.003,deckEnd],[x-w+2*w*i/12,.003,foulLine],'#ba895c',.85)
        this.polygon([[x-w,.78,pitEnd],[x+w,.78,pitEnd],[x+w,1.53,pitEnd],[x-w,1.53,pitEnd]],'#476f66')
        this.line([x-w,.005,foulLine],[x+w,.005,foulLine],ink,2)
      }

    } else if (this.sport === 'golf') {
      this.quad(-4.5,-14,4.5,12,'#83ba73')
      this.quad(2,-2,5,2,'#e6cb99')
      for (let i=0;i<5;i++) this.quad(-4.5,-13+i*5,4.5,-10.7+i*5,i%2 ? '#80b56c' : '#89bc75')
      this.quad(2,-2,5,2,'#e6cb99')
      this.polygon(Array.from({length:36},(_,i):V=>[-2.85+1.94*Math.cos(i*Math.PI/18),.295,.4+1.62*Math.sin(i*Math.PI/18)]),'#41b6ce')
      for(const [x,z] of grove) {
        this.line([x,0,z],[x,2.1,z],'#895532',5)
        const tree=this.project(x,2.15,z)
        this.oval(tree.x,tree.y,tree.scale*.75,tree.scale*1.35,'#38674d')
      }
    } else if (this.sport === 'baseball') {
      const { z: center, radiusX, radiusZ, innerX, innerZ } = baseballInfieldDirt
      const oval = (centerZ: number, rx: number, rz: number, color: string) => {
        const points = Array.from({length:44}, (_,i): V => {
          const angle = i * Math.PI / 22
          return [rx * Math.cos(angle), .005, centerZ + rz * Math.sin(angle)]
        }).filter(([x,y,z]) => this.cameraDepth(x,y,z) > .3)
        if (points.length > 2) this.polygon(points,color)
      }
      for (let r = 0; r < 12; r++) {
        for (let col = 0; col < 18; col++) {
          const x = (col - 9) * 5, z = 5 - r * 5
          if ((r + col) % 2 && this.cameraDepth(x, 0, z) > .4 && this.cameraDepth(x + 5, 0, z) > .4)
            this.quad(x,z-5,x+5,z,'#79ab6c')
        }
      }
      oval(center,radiusX,radiusZ,'#cb966a')
      oval(center,innerX,innerZ,'#81ad70')
      oval(baseballMoundZ,1.35,1.12,'#bc895e')
      oval(baseballPlateZ-.18,2.2,1.94,'#cb966a')
      for (const sign of [-1,1]) {
        const x = sign * baseballFenceHalfWidth, z = baseballFenceZ(x)
        if (this.cameraDepth(x,0,z) > .3 && this.cameraDepth(0,0,baseballPlateZ) > .3)
          this.line([0,.01,baseballPlateZ],[x,.01,z],white,2)
        const bx = sign * .69
        if (this.cameraDepth(bx,0,baseballPlateZ+.65) > .3) {
          for (const edge of [-1,1]) {
            this.line([bx+edge*.36,.02,5.38],[bx+edge*.36,.02,6.65],white,2)
            this.line([bx-.36,.02,6.015+edge*.635],[bx+.36,.02,6.015+edge*.635],white,2)
          }
        }
      }
      for (let i = 0; i < 24; i++) {
        const x = baseballFenceHalfWidth * (i / 12 - 1), next = baseballFenceHalfWidth * ((i + 1) / 12 - 1)
        const z = baseballFenceZ(x), end=baseballFenceZ(next), top=baseballFenceHeight
        if (Math.min(this.cameraDepth(x,0,z),this.cameraDepth(next,0,end)) <= .3) continue
        for (const [front, base] of [[16.9,11.04], [10.5,6.84], [4.1,2.64]]) {
          this.polygon([[x,base,z-front],[next,base,end-front],[next,base+2.6,end-front-4.9],[x,base+2.6,z-front-4.9]],'#5a7880')
          for(let row=1; row<=5;row++)
            this.line([x,base+row*.43,z-front-row*.82],[next,base+row*.43,end-front-row*.82], row % 2 ? '#a7bbb0' : '#829b96', 2)
        }
        this.polygon([[x,0,z],[next,0,end],[next,top,end],[x,top,z]],'#426953')
        this.line([x,top,z],[next,top,end],'#c3c981',2)
      }
      const boardLeft = -baseballBoard.width * .53, boardRight = baseballBoard.width * .53
      const boardBottom = baseballBoard.y - baseballBoard.height * .6, boardTop = baseballBoard.y + baseballBoard.height * .6
      const boardZ = baseballBoard.z
      if (this.cameraDepth(0,boardBottom,boardZ) > .3) {
        this.polygon([[boardLeft,boardBottom,boardZ],[boardRight,boardBottom,boardZ],
          [boardRight,boardTop,boardZ],[boardLeft,boardTop,boardZ]],'#324c55')
        this.line([boardLeft,boardTop,boardZ],[boardRight,boardTop,boardZ],'#b4cf83',2)
      }
      for(const x of [-baseballFenceHalfWidth, baseballFenceHalfWidth]) {
        const z = baseballFenceZ(x)
        if(this.cameraDepth(x,0,z) > .3) this.line([x,0,z],[x,6.4,z],'#f4d786',3)
      }
      for (const [x,z] of baseballBaseRoute.slice(0,4)) {
        if(this.cameraDepth(x,0,z) > .3) this.polygon([[x-.21,.015,z],[x,.015,z+.21],[x+.21,.015,z],[x,.015,z-.21]],white)
      }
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

  private drawTrackedArm(e: Entity, arm: ArmPose, scale: number, skin:string) {
    const yaw = tennisCourtYaw(e)
    const sin = Math.sin(yaw), cos = Math.cos(yaw)
    const world = (p: Vec3): V => [e.x + cos*p.x + sin*p.z, e.y + p.y, e.z - sin*p.x + cos*p.z]
    const wrist = world(arm.wrist)
    const offset = new Vector3()
    const facePoint = (x: number, y: number): V => world(offset.set(x, y, 0).applyQuaternion(arm.rotation).add(arm.center))
    if(this.sport==='pingpong'){
      const hand=this.project(...wrist)
      this.line(facePoint(-.28,0),facePoint(0,0),'#ac6c36',Math.max(1,scale*.05))
      this.oval(hand.x,hand.y,scale*.08,scale*.08,skin)
      this.polygon(Array.from({length:20},(_,i)=>facePoint(table.rubber*Math.cos(i*Math.PI/10),table.rubber*.94*Math.sin(i*Math.PI/10))),e.z>0?ink:'#db4136')
      return
    }
    const faceEdge = facePoint(-TENNIS_RACKET.radiusX, 0)
    this.line(facePoint(-TENNIS_RACKET.gripToCenter-tennisHandleTail,0),faceEdge,ink,Math.max(1.5,scale*.06))
    const hand = this.project(...wrist)
    this.oval(hand.x,hand.y,hand.scale*.082,hand.scale*.078,skin)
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

  private characterPortrait(e:Entity) {
    const identity=(e.faceKey??e.id)+(e.avatar??'')
    let portrait=this.portraits.get(e.id)
    if(!portrait||portrait.identity!==identity||portrait.appearance!==e.character) {
      portrait={identity,appearance:e.character,profile:readTraits(e.character??fallbackAppearance(identity,e.avatar))}
      if(typeof document!=='undefined') {
        portrait.canvas=document.createElement('canvas')
        portrait.canvas.width=portrait.canvas.height=128
      }
      this.portraits.set(e.id,portrait)
    }
    return portrait
  }

  private drawHead(face:{x:number;y:number}, scale:number, portrait:Portrait, facing:number, side:number, mood:TennisExpression) {
    const p=portrait.profile,w=[.249,.275,.224,.250,.269,.252,.249,.252,.265][p.head],
      h=[.308,.285,.331,.317,.288,.314,.303,.316,.292][p.head]
    const skin=skinColors[p.skin], hair=hairColors[p.hairColor]
    const long=[6,7,8,12].includes(p.hair)
    if(long) this.oval(face.x,face.y+.07*scale,(w+.024)*scale,(h+.05)*scale,hair)
    if(p.ears) for(const side of [-1,1]) this.oval(face.x+side*w*scale,face.y,.039*scale,.06*scale,skin)
    this.oval(face.x,face.y,w*scale,h*scale,skin)
    if(p.hair) {
      const back=facing<-.1
      this.oval(face.x,face.y-(back?.066:.166)*scale,(w+.018)*scale,(back?h*.84:.147)*scale,hair)
      if(p.hair===9&&facing<.34) this.oval(face.x+side*.11*scale,face.y+.094*scale,.112*scale,.17*scale,hair)
    }
    if(facing<=.15||!portrait.canvas) return
    const c=portrait.canvas.getContext('2d')
    if(!c) return
    if(portrait.mood!==mood) {c.clearRect(0,0,128,128);paintFace(c,p,mood);portrait.mood=mood}
    const width=.46*scale*facing
    this.ctx.drawImage(portrait.canvas,face.x+.08*side*scale-width/2,face.y-.18*scale,width,.43*scale)
  }

  private drawEntity(e: Entity, time: number) {
    const p = this.project(e.x,e.y,e.z), floor = this.project(e.x,0,e.z), scale = p.scale
    const shadow = e.kind === 'player' ? .37 : e.kind === 'ball' ? .17 : .14
    if (!this.tennisCamera) this.oval(floor.x, floor.y + 1, scale*shadow, scale*shadow*.32, 'rgba(24,56,47,.23)')
    switch (e.kind) {
      case 'player': {
        const portrait=this.characterPortrait(e)
        const profile=portrait.profile
        const color=e.color??kitColors[profile.shirt], skin=skinColors[profile.skin], lower=kitColors[profile.lower]
        const width=1+profile.build*.043, height=profile.height*.019
        const faceMood=e.expression??(e.action==='bowl-celebrate'?'celebrate':'ready')
        const arm = this.sport === 'tennis' || this.sport === 'pingpong' ? e.arm : undefined
        if(e.boxing&&e.gloves&&this.tennisCamera){
          const rig=e.boxing,fall=e.fall??0
          const rotation=new Quaternion().setFromAxisAngle(new Vector3(0,1,0),e.yaw??0)
            .multiply(new Quaternion().setFromAxisAngle(new Vector3(1,0,0),-1.54*fall))
          const local=(v:Vec3):V=>{
            const point=new Vector3().copy(v).applyQuaternion(rotation)
            return [point.x+e.x,point.y+e.y+.235*fall,point.z+e.z]
          }
          const torso=(y:number)=>local(new Vector3(0,y,0).applyQuaternion(rig.rotation).add(rig.pivot))
          const ctx=this.ctx
          ctx.save()
          if(e.id===this.focus&&!rig.champion&&e.action!=="boxing-defeat")ctx.globalAlpha=.43+.57*fall
          const {legs}=solveTennisLegs(e,this.footsteps.get(e.id)!)
          for(const {hip,knee,ankle} of legs){
            this.line(local(hip),local(knee),lower,scale*.16)
            this.line(local(knee),local(ankle),lower,scale*.13)
          }
          this.line(torso(.81),torso(1.31),color,.42*scale)
          const face=this.project(...torso(avatarHeadHeight+height))
          this.drawHead(face,face.scale,portrait,e.id==='p0'?-1:1,0,faceMood)
          ctx.restore()
          e.gloves.forEach((g,i)=>{
            const x=i?1:-1
            const pt=this.project(...local(rig.champion?{x:x*.41,y:2,z:.14}:fall?{x:x*.64,y:1,z:.13}:g))
            if(e.sword){
              if(e.sword.hand===i){
                const tip=new Vector3(0,0,1.23).applyQuaternion(e.sword.rotation).add(g)
                this.line(local(g),local(tip),e.id==='p0'?'#ff2848':'#167eff',scale*.092)
              }
              this.oval(pt.x,pt.y,.084*pt.scale,.084*pt.scale,skin)
              return
            }
            this.oval(pt.x,pt.y,.165*pt.scale,.165*pt.scale,e.id==='p0'?'#eb3746':'#3463ec')
          })
          break
        }
        if (this.tennisCamera) {
          const gait = this.footsteps.get(e.id)!
          const yaw = e.volleyballDive?.yaw??gait.yaw, cos = Math.cos(yaw), sin = Math.sin(yaw)
          const local = (v: Vec3): V => [e.x+cos*v.x+sin*v.z,e.y+v.y,e.z-sin*v.x+cos*v.z]
          const {offset,legs} = solveTennisLegs(e,gait)
          for (const {hip,knee,ankle,pitch,yaw:footYaw} of legs) {
            this.line(local(hip),local(knee),lower,scale*.16)
            this.line(local(knee),local(ankle),lower,scale*.132)
            const c = Math.cos(pitch), s = Math.sin(pitch)
            const fc = Math.cos(footYaw), fs = Math.sin(footYaw)
            const footPoint = (x: number,y: number,z: number) => {
              const along = y*s+z*c
              return local({x:ankle.x+fc*x+fs*along,y:ankle.y+y*c-z*s,z:ankle.z-fs*x+fc*along})
            }
            const edges = (side: number,sole: boolean) => footSections.map(([z,width,top])=>
              footPoint(side*width,sole ? -ankleHeight : top,z))
            const left = edges(-1,false), right = edges(1,false)
            this.polygon([...edges(-1,true),...left.slice().reverse()],lower)
            this.polygon([...edges(1,true),...right.slice().reverse()],lower)
            this.polygon([...left,...right.reverse()],lower)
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
          const torso = this.project(...trunkPoint(1.05+height*.5))
          const face = this.project(...trunkPoint(avatarHeadHeight+height))
          const top = .193*scale*width, bottom = .245*scale*width
          this.ctx.beginPath()
          this.ctx.moveTo(torso.x-top,torso.y-(.304+height*.5)*scale)
          this.ctx.lineTo(torso.x+top,torso.y-(.304+height*.5)*scale)
          this.ctx.lineTo(torso.x+bottom,torso.y+.30*scale)
          this.ctx.lineTo(torso.x-bottom,torso.y+.30*scale)
          this.ctx.closePath()
          this.ctx.fillStyle=color
          this.ctx.fill()
          const dx=this.tennisCamera.position.x-e.x, dz=this.tennisCamera.position.z-e.z
          const length=Math.max(1,Math.hypot(dx,dz))
          this.drawHead(face,face.scale,portrait,(cos*dz+sin*dx)/length,(sin*dz-cos*dx)/length,faceMood)
        } else {
          const bob=Math.sin(time*3+e.x)*scale*.023
          for (const sign of [-1,1]) {
            this.line([e.x+sign*.14,e.y+.77,e.z],[e.x+sign*.19,e.y+.122,e.z],lower,scale*.142)
            this.oval(p.x+sign*.19*scale,p.y-.10*scale,scale*.10,scale*.052,lower)
          }
          this.oval(p.x,p.y-(1.062+height*.5)*scale+bob,.24*width*scale,.335*scale,color)
          const face={x:p.x,y:p.y-(avatarHeadHeight+height)*scale+bob}
          this.drawHead(face,scale,portrait,Math.cos(e.yaw??0),0,faceMood)
        }
        if(e.gloves || e.clubAngle!==undefined){
          const c=Math.cos(e.yaw??0),s=Math.sin(e.yaw??0)
          const local=(x:number,y:number,z:number):V=>[e.x+c*x+s*z,e.y+y,e.z-s*x+c*z]
          if(e.gloves) for(const g of e.gloves){
            const glove=this.project(...local(g.x,g.y,g.z))
            this.oval(glove.x,glove.y,scale*.14,scale*.14,e.id==='p0'?'#da4140':'#305fd0')
          }else{
            const a=e.clubAngle!,x=Math.sin(a),y=Math.cos(a)
            const grip=local(.33*x,1.17-.33*y,.27),tip=local(1.16*x,1.17-1.16*y,.59)
            const hand=this.project(...grip),club=this.project(...tip)
            this.line(grip,tip,'#345053',2)
            this.oval(hand.x,hand.y,.09*scale,.1*scale,skin)
            this.oval(club.x,club.y,.095*scale,.045*scale,ink)
          }
          break
        }
        if(this.sport==='bowling' && e.arm) {
          const yaw=tennisCourtYaw(e), c=Math.cos(yaw), s=Math.sin(yaw)
          const p=e.arm.wrist
          const hand=this.project(e.x+c*p.x+s*p.z,e.y+p.y,e.z-s*p.x+c*p.z)
          const other=this.project(e.x+(p.x<=0?-.41:.41),e.y+.89,e.z+.12)
          this.oval(hand.x,hand.y,hand.scale*.092,hand.scale*.078,skin)
          this.oval(other.x,other.y,other.scale*.085,other.scale*.075,skin)
        }
        if (e.hands) {
          const yaw=e.baseballBat?Math.PI:e.volleyballDive?.yaw??tennisCourtYaw(e), c=Math.cos(yaw), s=Math.sin(yaw)
          if (e.baseballBat) {
            const rotation = new Quaternion().copy(e.baseballBat.rotation)
            const at = (distance: number): V => {
              const v = new Vector3(0,0,distance).applyQuaternion(rotation).add(e.baseballBat!.position)
              return [e.x+c*v.x+s*v.z,e.y+v.y,e.z-s*v.x+c*v.z]
            }
            for (const [profile, paint] of [[baseballBatHandle,'#57404a'],[baseballBatBarrel,'#d5a576']] as const) {
              for (let i=1;i<profile.length;i++) {
                const [r0,l0] = profile[i-1], [r1,l1] = profile[i]
                this.line(at(l0-baseballBat.lowerHand),at(l1-baseballBat.lowerHand),paint,Math.max(1.1,scale*(r0+r1)))
              }
            }
          }
          for(const {wrist,rotation} of e.hands) {
            const palm=new Vector3(0,.045,0).applyQuaternion(new Quaternion().copy(rotation)).add(wrist)
            const hand=this.project(e.x+c*palm.x+s*palm.z,e.y+palm.y,e.z-s*palm.x+c*palm.z)
            const size=hand.scale*(this.sport==='baseball' ? .78 : volleyballTuning.handScale)
            this.oval(hand.x,hand.y,size*.102,size*.124,skin)
          }
          break
        }
        if (arm) {
          this.drawTrackedArm(e, arm, scale, skin)
          break
        }
        if (!this.tennisCamera || this.sport==='baseball') for(const side of [-1,1]) {
          if (side<0 && e.baseballGlove) {
            const g=e.baseballGlove, mitt=this.project(g.x,g.y,g.z)
            this.oval(mitt.x,mitt.y,mitt.scale*.135,mitt.scale*.14,'#804126')
            continue
          }
          const hand=this.project(e.x+side*.45,e.y+(e.action?1.41:.90)-(e.crouch??0),e.z)
          this.oval(hand.x,hand.y,scale*.081,scale*.080,this.sport==='boxing'?color:skin)
        }
        if (['tennis','badminton','pingpong'].includes(this.sport)) {
          if (this.tennisCamera) {
            const yaw = this.footsteps.get(e.id)!.yaw
            const place = (x: number,y: number,z: number): V =>
              [e.x+Math.cos(yaw)*x+Math.sin(yaw)*z,e.y+y,e.z-Math.sin(yaw)*x+Math.cos(yaw)*z]
            const handY = e.action ? 1.5 : .9
            const grip = place(.50,handY,.18), tip = place(.91,handY+.14,.20)
            const hand = this.project(...grip), head = this.project(...tip)
            this.line(place(.50-tennisHandleTail,handY,.18),tip,ink,2)
            this.oval(hand.x,hand.y,.082*scale,.079*scale,skin)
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
        const at=(d:number)=>this.project(e.x+axis.x*d,e.y+axis.y*d,e.z+axis.z*d)
        const base=at(0), tip=at(.423)
        const length=Math.max(.001,Math.hypot(tip.x-base.x,tip.y-base.y))
        const nx=(base.y-tip.y)/length, ny=(tip.x-base.x)/length
        const contour=(rows:readonly (readonly [number,number])[],color:string)=>{
          const c=this.ctx
          c.beginPath()
          for(const [side,profile] of [[1,rows],[-1,[...rows].reverse()]] as const) {
            for(const [y,r] of profile) {
              const p=at(y)
              c.lineTo(p.x+side*nx*r*p.scale,p.y+side*ny*r*p.scale)
            }
          }
          c.closePath()
          c.fillStyle=color
          c.fill()
        }
        contour(bowlingPinProfile,'#fbf8ef')
        for(const [a,b] of bowlingPinBands) contour([[a,.0229],[b,.0220]],'#c92539')
        break
      }
      case 'flag': {
        this.line([e.x,0,e.z],[e.x,2,e.z],white,2)
        this.polygon([[e.x,1.98,e.z],[e.x+.65,1.81,e.z],[e.x,1.63,e.z]],'#ee7a5e'); break
      }
      case 'target':
        if(this.sport==='pingpong'){
          this.oval(p.x,p.y,.055*scale,.03*scale,ink)
          break
        }
        if(this.sport==='golf'){
          const tee=e.id.startsWith('tee')
          this.oval(p.x,p.y,(tee?.10:.04)*scale,.04*scale,tee?ink:white)
          break
        }
        this.oval(p.x,p.y,.3*scale,.1*scale,white); break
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
        if(this.sport==='bowling') {
          const r=p.scale*bowlingLane.ballRadius
          const c=this.ctx, gradient=c.createRadialGradient(p.x-r*.33,p.y-r*.42,r*.04,p.x,p.y,r)
          gradient.addColorStop(0,'#fff5d9')
          gradient.addColorStop(.31,e.color??'#326c86')
          gradient.addColorStop(1,'#122832')
          c.beginPath();c.arc(p.x,p.y,r,0,Math.PI*2);c.fillStyle=gradient;c.fill()
          const q=e.rotation?new Quaternion().copy(e.rotation):new Quaternion()
          const camera=this.tennisCamera!.position
          for(const hole of bowlingFingerHoles) {
            const normal=new Vector3(hole.x,Math.sqrt(bowlingLane.ballRadius**2-hole.x**2-hole.z**2),hole.z).applyQuaternion(q)
            const visible=normal.clone().normalize().dot(this.sample.set(camera.x-e.x,camera.y-e.y,camera.z-e.z).normalize())
            if(visible<.16) continue
            const mark=this.project(e.x+normal.x,e.y+normal.y,e.z+normal.z)
            const size=mark.scale*hole.r
            c.beginPath();c.ellipse(mark.x,mark.y,size,size*visible,Math.atan2(mark.y-p.y,mark.x-p.x)+Math.PI/2,0,Math.PI*2)
            c.fillStyle='#18232a';c.fill()
          }
          break
        }
        const ball = this.sport==='pingpong'?table.ball:this.sport==='golf'?.09:this.sport==='volleyball'?.22:this.sport==='baseball'?baseballRadius:.14
        const color = this.sport === 'tennis' ? '#e2ff67' : this.sport === 'pingpong' ? '#ffad64' : white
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
        gait.update(entity,dt,this.sport === 'tennis' ? tennisStrokeStance(frame,entity) : !!entity.boxing || !!entity.airborne || (entity.crouch??0)>.09)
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
      const bowlingCut=frame.bowling?.phase==='reset'&&frame.bowling.turn!==this.bowlingTurn
      this.bowlingTurn=frame.bowling?.turn
      const blend = this.cameraTime === undefined || bowlingCut || (frame.baseball?.resetFade??0)>.75 ? 1 : 1-Math.exp(-4.7*dt)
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
    const baseballHorizon = this.sport === 'baseball' && this.tennisCamera?.position
    const horizon = baseballHorizon ? Math.max(0,this.project(baseballHorizon.x+140*this.viewForward.x,0,
      baseballHorizon.z+140*this.viewForward.z).y) : this.tennisCamera
      ? Math.max(0,this.project(0,0,-140*Math.sign(this.tennisCamera.position.z)).y) : h*.145
    c.fillStyle = arenas[this.sport].sky; c.fillRect(0,0,w,h)
    c.fillStyle = arenas[this.sport].under; c.fillRect(0,horizon,w,h-horizon)
    if (this.tennisCamera && isPoseSport(this.sport)) this.drawTennisTerraces()
    this.court(frame)
    const side = Math.sign(this.tennisCamera?.position.z ?? 1)
    const ordered = [...frame.entities].sort((a,b) => this.sport === 'baseball' || this.sport === 'boxing' || this.sport === 'sword'
      ? this.cameraDepth(b.x,b.y,b.z)-this.cameraDepth(a.x,a.y,a.z) : side*(a.z-b.z))
    if (frame.bowling) {
      if(frame.bowling.guide) bowlingDashes(frame.bowling.guide,(a,b)=>this.line(vec(a),vec(b),'#36784c',3))
      for(const entity of ordered) {
        if(entity.y>=0) this.shadow(entity,entity.kind==='player'?.35:.10,.082,.30)
        c.save()
        if(entity.kind==='player') c.globalAlpha=1-frame.bowling.aim.ghost*.73
        this.drawEntity(entity,time)
        c.restore()
      }
      if(frame.bowling.setter>0) this.line([-bowlingLane.halfWidth,.785-frame.bowling.setter*.71,bowlingLane.headPin+.34],[bowlingLane.halfWidth,.785-frame.bowling.setter*.71,bowlingLane.headPin+.34],'#aabebb',5)
      const trail=frame.bowling.debug?.trail??[]
      for(let i=1;i<trail.length;i++) this.line(vec(trail[i-1]),vec(trail[i]),'#ffb85f',1.5)
    } else if(frame.fight) {
      if(this.sport!=='boxing')frame.fight.trails.forEach((trail,j)=>{
        c.save()
        c.lineCap='round'
        c.strokeStyle=cornerColors[j>>1]
        for(let i=1;i<trail.length;i++){
          const {position,strength,age}=trail[i]
          const pt=this.project(...vec(position)), prev=this.project(...vec(trail[i-1].position))
          c.globalAlpha=(j%2?.34:.86)*bladeFade(age,strength)*Math.min(1,i/3)
          c.lineWidth=Math.max(1,pt.scale*(.045+.076*strength))
          c.beginPath()
          c.moveTo(prev.x,prev.y)
          c.lineTo(pt.x,pt.y)
          c.stroke()
        }
        c.restore()
      })
      for(const fighter of ordered){
        if(fighter.sword&&fighter.y< -3.76)continue
        if(!fighter.sword||!fighter.fall)this.shadow({x:fighter.x,y:.52,z:fighter.z},.52,.46,.37)
        this.drawEntity(fighter,time)
      }
      if(this.sport==='boxing')frame.fight.trails.forEach((trail,j)=>{
        c.save()
        c.lineCap='round'
        c.strokeStyle=cornerColors[j>>1]
        for(let i=1;i<trail.length;i++){
          const {position,strength,age}=trail[i]
          const a=this.project(...vec(trail[i-1].position)),b=this.project(...vec(position))
          const fade=trailFade(age,strength)
          c.globalAlpha=fade*(.32+.36*strength)
          c.lineWidth=b.scale*(.08+.11*strength)*Math.sqrt(fade)
          c.beginPath();c.moveTo(a.x,a.y);c.lineTo(b.x,b.y);c.stroke()
        }
        c.restore()
      })
      for(const {x,z,age} of frame.fight.duel?.splashes??[]){
        const p=this.project(x,-3.22,z),r=(.2+age*1.5)*p.scale
        c.save()
        c.globalAlpha=Math.max(0,1-age/1.3)
        c.lineWidth=3;c.strokeStyle=white
        c.beginPath();c.ellipse(p.x,p.y,r,r*.44,0,0,2*Math.PI);c.stroke()
        for(let i=0;i<18;i++){
          const h=age*(3+i%6*.55-7*age)
          if(h>0)this.oval(p.x+Math.sin(i*2.4)*r,p.y-h*p.scale,3,5,white)
        }
        c.restore()
      }
      for(const hit of frame.fight.sparks??(frame.fight.impact?[frame.fight.impact]:[])){
        const p=this.project(...vec(hit.position)),t=Math.min(1,hit.age/.18)
        if(this.sport==='boxing')for(let i=0;i<3+Math.round(5*hit.strength);i++){
          const star=particle(hit,i)
          c.save()
          c.globalAlpha=star.opacity
          c.translate(p.x+star.x*p.scale,p.y-star.y*p.scale)
          c.rotate(star.rotation)
          c.scale(star.size*p.scale/128,star.size*p.scale/128)
          paintStar(c,hit.blocked)
          c.restore()
        }
        const r=p.scale*(.09+.18*hit.strength)*(1+t*.48)
        c.save()
        c.globalAlpha=1-t
        c.strokeStyle=cornerColors[hit.attacker]
        c.lineWidth=Math.max(2,r*.16)
        c.beginPath()
        if(hit.blocked)c.arc(p.x,p.y,r*.78,0,2*Math.PI)
        else for(let j=0;j<12;j++){
          const x=r*Math.cos(j*Math.PI/6),y=r*Math.sin(j*Math.PI/6)
          c.moveTo(p.x+x*.34,p.y+y*.34);c.lineTo(p.x+x,p.y+y)
        }
        c.stroke();c.restore()
      }
    } else if (this.sport === 'baseball') {
      const tail = frame.baseball?.trail ?? []
      for (let i=1;i<tail.length;i++)
        this.line(vec(tail[i-1]),vec(tail[i]),'rgba(255,255,255,'+i*.065+')',i*.36)
      for (const entity of ordered) {
        if (entity.id === 'catcher' && !baseballShowsCatcher(frame)) continue
        if (this.cameraDepth(entity.x,entity.y+ (entity.kind==='player'?.9:0),entity.z) <= .34) continue
        if (entity.kind === 'player') this.shadow({x:entity.x,y:.62+entity.y,z:entity.z},.52,.40,.34)
        else if (entity.kind === 'ball') this.shadow(entity,.105,.08,.51)
        this.drawEntity(entity,time)
      }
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
    if (diagnostics && frame.baseball) drawBaseballContactOverlay(frame.baseball,
      (a,b,color)=>this.line(vec(a),vec(b),color,1))
    if (clip) c.restore()
  }
}
