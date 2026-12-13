import { bowlingLane, bowlingPinProfile } from '../core/bowling'
import { beachCourt, volleyballTuning } from '../core/volleyball'
import * as THREE from 'three'
import type { Entity, SportId } from '../core/types'
import { Shapes } from './shapes'
import type { ArmPose } from '../motion/types'
import { TennisLocomotion, solveTennisLegs, thighLength, calfLength, tennisCourtYaw } from './tennisLocomotion'
import { tennisFootGeometry } from './tennisFoot'
import { TennisFace, faceDepth, faceHeight, tennisFaceCanvas, tennisFaceProfile } from './tennisFace'
import { tennisBall, tennisColors, tennisBallRadius, tennisHandleTail } from './tennisAppearance'
import { TENNIS_RACKET } from '../motion/arm'

const cream = '#fff4d8'
const dark = '#28433f'
const red = '#ee6753'
const kit = ['#d3f765', '#fd957c', '#78ccc1', '#eaae6b']
const skin = ['#ac7252', '#e6b692', '#855e47', '#d39a71']
const hair = ['#3b3d33', '#764e34', '#362f2b', '#64553e']

function identity(id: string) {
  const numeric = /\d+$/.exec(id)
  return numeric ? Number(numeric[0]) % 4 : id.charCodeAt(0) % 4
}

function racket(s: Shapes, sport: SportId) {
  const table = sport === 'pingpong'
  const centerX = table ? .53 : .74
  const radius = table ? .19 : sport === 'badminton' ? .24 : .30
  const y = -.49
  s.segment([.19, -.43, .23], [centerX - radius * .7, y, .27], .032, dark, .024)
  s.segment([sport === 'tennis' ? .19-tennisHandleTail : .20, -.43, .23], [.32, -.445, .25], .041, cream)
  if (table) {
    s.orb([centerX, y, .27], [.21, .16, .025], red, 14)
  } else {
    racketFace(s, centerX, y, .27, radius)
  }
}

function racketFace(s: Shapes, x: number, y: number, z: number, radius: number) {
  s.loop([x, y, z], radius, .022, dark, [1.13, .86, 1])
  s.loop([x, y, z + .006], radius * .948, .013, '#eaf989', [1.13, .86, 1])
  for (let i = -3; i <= 3; i++) {
    const t = i / 4
    const chord = Math.sqrt(1 - t * t)
    s.segment([x + t * radius * 1.10, y - chord * radius * .84, z], [x + t * radius * 1.10, y + chord * radius * .84, z], .005, cream, .005, 4)
    s.segment([x - chord * radius * 1.10, y + t * radius * .84, z], [x + chord * radius * 1.10, y + t * radius * .84, z], .005, cream, .005, 4)
  }
}

const down = new THREE.Vector3(0, -1, 0)
const up = new THREE.Vector3(0, 1, 0)
const alongCourt = new THREE.Vector3(0,0,1)
const direction = new THREE.Vector3(), shoulderAnchor = new THREE.Vector3()

/** The IK and collision plane are in actor space, independent of decorative torso motion. */
class TrackedRacket extends THREE.Group {
  private hand: THREE.Mesh
  private racket: THREE.Mesh

  constructor(skinColor: string, material: THREE.Material) {
    super()
    const hand = new Shapes(true)
    hand.finish = 'skin'
    hand.orb([0, 0, 0], [.088, .09, .095], skinColor, 8)
    const face = new Shapes(true)
    face.finish = 'hard'
    const grip = -TENNIS_RACKET.gripToCenter
    face.segment([grip, 0, 0], [-TENNIS_RACKET.radiusX * .96, 0, 0], .032, dark, .024)
    face.finish = 'fabric'
    face.segment([grip - tennisHandleTail, 0, 0], [grip + .15, 0, 0], .041, cream)
    face.finish = 'hard'
    racketFace(face, 0, 0, 0, TENNIS_RACKET.radiusX / 1.13)
    this.hand = hand.mesh(material)
    this.racket = face.mesh(material)
    this.racket.name = 'tracked-racket'
    this.hand.name = 'tracked-hand'
    this.add(this.hand, this.racket)
  }

  pose(arm: ArmPose) {
    this.hand.position.copy(arm.wrist)
    this.hand.quaternion.copy(arm.rotation)
    this.racket.position.copy(arm.center)
    this.racket.quaternion.copy(arm.rotation)
  }
}

export class Athlete extends THREE.Group {
  private trunk = new THREE.Group()
  private arms: THREE.Object3D[] = []
  private tracked?: TrackedRacket
  private fallbackRacket?: THREE.Mesh
  private bowlingHand?: THREE.Mesh
  private bowlingGhost?: THREE.MeshStandardMaterial
  private volleyballHands: THREE.Mesh[] = []
  private legs: THREE.Object3D[] = []
  private tennisPelvis = new THREE.Vector3()
  private calves: THREE.Mesh[] = []
  private tennisFeet: THREE.Mesh[] = []
  private footwork?: TennisLocomotion
  private face?: TennisFace
  private action = ''
  private actionTime = 0
  private lastX = NaN
  private lastZ = NaN
  private gait = 0
  private pace = 0
  private seed: number

  constructor(private sport: SportId, entity: Entity, material: THREE.Material) {
    super()
    const articulated = sport === 'tennis' || sport === 'volleyball' || sport === 'bowling'
    if (articulated) this.footwork = new TennisLocomotion()
    this.seed = identity(entity.id)
    const n = this.seed
    const face = articulated ? tennisFaceProfile(entity) : undefined
    const jersey = entity.color ?? kit[n]
    const body = new Shapes(articulated)
    if (face) {
      const longHair = entity.avatar === 'woman'
      body.finish = 'fabric'
      body.cylinder([0,.825,0],.262,.224,.22,dark,12)
      body.cylinder([0,1.142,0],longHair ? .282 : .329,longHair ? .302 : .248,.48,jersey,12)
      body.finish = 'skin'
      body.cylinder([0,1.405,0],.105,.12,.15,face.skin)
      body.orb([0,faceHeight,faceDepth],[face.width,face.height,face.depth],face.skin,18)
      body.orb([0,faceHeight-.012,.245],[.027+face.variant*.002,.033,.027],face.skin,9)
      body.finish = 'hard'
      body.orb([0,1.751+face.variant*.014,-.039],[face.width*1.062,.148,.217],face.hair,14)
      body.orb([0,longHair ? 1.462 : 1.600,-.103],
        [face.width,longHair ? .307 : .196+face.variant*.009,longHair ? .169 : .146],face.hair,12)
      const style = face.fringe
      const side = style%2 ? 1 : -1
      body.rock([side*.117,1.756+style*.013,.137],[.126,.065+style*.008,.082],face.hair,1)
      if (style>1) body.orb([-side*.149,1.746,.078],[.09,.098,.099],face.hair,9)
      if (style===2 && longHair) body.orb([0,1.422,-.234],[.13,.205,.112],face.hair,10)
    } else {
      body.cylinder([0, .85, 0], .283, .24, .24, dark)
      body.cylinder([0, 1.145, 0], .33, .244, .49, jersey, 11)
      body.box([0, .94, 0], [.45, .05, .29], cream)
      // An angled team stripe is visible from both ends of the court.
      for (const z of [-.244, .244]) {
        body.box([-.05, 1.20, z], [.062, .27, .034], cream, -.40)
        body.box([.046, 1.22, z], [.035, .20, .036], dark, -.40)
      }
      body.cylinder([0, 1.405, 0], .125, .13, .17, skin[n])
      body.orb([0, 1.60, .017], [.235, .265, .225], skin[n], 12)
      body.orb([0, 1.74, -.024], [.243, .17, .219], hair[n], 11)
      body.orb([-.165, 1.69, .102], [.079, .123, .088], hair[n], 9)
      body.orb([0, 1.65, .219], [.047, .049, .036], skin[n], 7)
      for (const side of [-1, 1]) {
        body.orb([side * .087, 1.67, .206], [.019, .025, .013], dark, 6)
        body.orb([side * .234, 1.60, .003], [.043, .063, .04], skin[n], 7)
      }
      if (sport === 'baseball' || sport === 'golf') {
        body.orb([0, 1.79, 0], [.255, .135, .23], jersey, 12)
        body.orb([0, 1.76, .178], [.236, .036, .165], jersey, 11)
      } else {
        body.cylinder([0, 1.74, -.004], .242, .245, .058, n % 2 ? jersey : cream, 12)
      }
    }
    this.trunk.add(body.mesh(material))
    if (face) {
      const decal = tennisFaceCanvas()
      if (decal) {
        this.face = new TennisFace(decal,face)
        this.trunk.add(this.face)
      }
    }
    this.add(this.trunk)
    for (const side of [-1, 1]) {
      const arm = new Shapes(articulated)
      if (!articulated) {
        arm.orb([side * .02, -.035, 0], [.145, .15, .137], jersey)
        arm.segment([0, -.048, 0], [side * .14, -.28, .04], .106, skin[n], .088)
        arm.segment([side * .14, -.28, .04], [side * .19, -.40, .22], .09, skin[n], .074)
      }
      if (articulated) arm.finish = 'skin'
      arm.orb([side * .19, -.41, .231], [.088, .09, .095], face?.skin ?? skin[n], 8)
      if (sport === 'boxing') {
        arm.orb([side * .19, -.41, .25], [.154, .143, .166], jersey, 11)
        arm.cylinder([side * .165, -.34, .17], .092, .089, .07, cream)
      }
      if (side > 0) {
        if (sport === 'badminton' || sport === 'pingpong') racket(arm, sport)
        if (sport === 'baseball' && entity.id === 'batter') {
          arm.segment([.18, -.43, .24], [.62, .32, .19], .044, '#c78d54', .085)
          arm.orb([.63, .33, .19], [.084, .073, .082], '#d6a86a', 8)
        }
        if (sport === 'golf') {
          arm.segment([.19, -.4, .235], [.51, -1.14, .44], .027, '#869c92', .016)
          arm.box([.55, -1.15, .48], [.19, .115, .165], dark)
        }
      }
      const node = arm.mesh(material)
      node.position.set(side * .272, 1.29, .005)
      this.trunk.add(node)
      this.arms.push(node)
      if (sport === 'tennis' && side > 0) {
        const prop = new Shapes(sport === 'tennis')
        prop.finish = 'hard'
        racket(prop, sport)
        this.fallbackRacket = prop.mesh(material)
        this.fallbackRacket.geometry.translate(-.74,.49,-.27)
        this.fallbackRacket.position.set(.74,-.49,.27)
        this.fallbackRacket.name = 'action-racket'
        node.add(this.fallbackRacket)
        this.tracked = new TrackedRacket(face!.skin, material)
        this.tracked.visible = false
        this.add(this.tracked)
      }

      if (sport === 'volleyball') {
        const hand = new Shapes(true)
        hand.finish = 'skin'
        hand.orb([0,.049,0],[.100,.128,.057],face!.skin,10)
        hand.orb([side*.075,.018,.024],[.041,.059,.044],face!.skin,8)
        const palm = hand.mesh(material)
        palm.scale.setScalar(volleyballTuning.handScale)
        this.add(palm)
        this.volleyballHands.push(palm)
        node.visible = false
      }
      const leg = new Shapes(articulated)
      const shoe = articulated ? new Shapes(true) : leg
      if (articulated) {
        leg.finish = shoe.finish = 'fabric'
        leg.segment([0,.014,0],[0,-thighLength,0],.115,dark,.096,9)
        const calf = new Shapes(true)
        calf.finish = 'fabric'
        calf.orb([0,0,0],[.096,.096,.096],dark,8)
        calf.segment([0,0,0],[0,-calfLength,0],.094,dark,.062,9)
        const shin = calf.mesh(material)
        this.calves.push(shin)
        this.add(shin)
        shoe.geometry(tennisFootGeometry(),dark)
      } else {
        leg.segment([0, 0, 0], [side * .05, -.29, .052], .136, dark, .115)
        leg.segment([side * .05, -.25, .051], [side * .08, -.57, -.06], .103, skin[n], .075)
        shoe.cylinder([side * .08, -.57, -.05], .084, .083, .17, cream)
        shoe.orb([side * .08, -.69, .008], [.115, .101, .183], jersey, 10)
        shoe.orb([side * .08, -.732, .015], [.117, .057, .184], cream, 10)
      }
      if (shoe !== leg) {
        const node = shoe.mesh(material)
        node.name = 'tennis-foot'
        this.add(node)
        this.tennisFeet.push(node)
      }
      const foot = leg.mesh(material)
      foot.position.set(side * .147, .79, 0)
      this.add(foot)
      this.legs.push(foot)
    }
    if (sport === 'boxing') this.scale.setScalar(1.11)
    if (sport === 'bowling') {
      const palm = new Shapes(true)
      palm.finish = 'skin'
      palm.orb([0,0,0],[.095,.079,.107],face!.skin,11)
      palm.orb([-.066,.036,.044],[.040,.038,.045],face!.skin,8)
      this.bowlingHand = palm.mesh(material)
      this.add(this.bowlingHand)
      const base=material as THREE.MeshStandardMaterial
      const ghost=this.bowlingGhost=base.clone()
      ghost.onBeforeCompile=base.onBeforeCompile
      ghost.customProgramCacheKey=base.customProgramCacheKey
      this.traverse(node=>{if(node instanceof THREE.Mesh&&node.material===base) node.material=ghost})

    }
  }

  update(e: Entity, dt: number, time: number, won: boolean, braced = !!e.action) {
    this.face?.show(e.expression ?? 'ready')
    const speed = Number.isFinite(this.lastX) ? Math.hypot(e.x - this.lastX, e.z - this.lastZ) / Math.max(dt, .002) : 0
    this.pace = THREE.MathUtils.damp(this.pace, Math.min(1, speed / 3), 9, dt)
    this.gait += dt * (5 + 9 * this.pace)
    this.lastX = e.x
    this.lastZ = e.z
    const run = this.footwork ? 0 : Math.sin(this.gait) * this.pace
    const bounce = .023 * Math.sin(time * 3.2 + this.seed) + this.pace * Math.abs(run) * .07
    const arm = this.sport === 'tennis' ? e.arm : undefined
    const bodyBounce = this.footwork ? 0 : bounce + (won ? .16 * Math.abs(Math.sin(time * 7)) : 0)
    this.position.set(e.x, e.y + bodyBounce, e.z)
    const courtYaw = tennisCourtYaw(e)
    this.rotation.y = courtYaw
    const action = e.action ?? ''
    if (action !== this.action) { this.action = action; this.actionTime = 0 }
    this.actionTime += dt
    const swing = action ? Math.sin(Math.min(1, this.actionTime / .35) * Math.PI) : 0
    const isBox = this.sport === 'boxing'
    this.trunk.rotation.set(.035 + this.pace * .07, swing * (action === 'backhand' ? .9 : -.85), action === 'dodge' ? -.32 : 0)
    this.legs[0].rotation.x = .055 + run * .5
    this.legs[1].rotation.x = .055 - run * .5
    this.arms[0].rotation.set(isBox ? -.86 : -.08 + run * .3, -.06, -.06)
    this.arms[1].rotation.set(isBox ? -.9 : -.19 - run * .3, .11, .13)
    if (this.footwork) {
      this.footwork.update(e,dt,braced)
      this.rotation.y = e.volleyballDive?.yaw??this.footwork.yaw
      const { lateral, forward } = this.footwork
      const { offset, legs } = solveTennisLegs(e,this.footwork)
      for (let i=0;i<2;i++) {
        const {hip,knee,ankle,pitch,yaw} = legs[i]
        this.legs[i].position.copy(hip)
        this.legs[i].quaternion.setFromUnitVectors(down,direction.subVectors(knee,hip).normalize())
        this.calves[i].position.copy(knee)
        this.calves[i].quaternion.setFromUnitVectors(down,direction.subVectors(ankle,knee).normalize())
        this.tennisFeet[i].position.copy(ankle)
        this.tennisFeet[i].rotation.set(pitch,yaw,0,'YXZ')
      }
      this.tennisPelvis.copy(offset)
      this.trunk.rotation.x += forward*.021
      this.trunk.rotation.z -= lateral*.025
    }
    if (this.sport === 'volleyball') {
      this.trunk.position.copy(this.tennisPelvis)
      this.trunk.rotation.y *= .28
      const lean = e.volleyballDive?.lean??e.volleyballFollowThrough
      if (lean) {
        if (e.volleyballDive) this.trunk.rotation.set(lean,0,0)
        else this.trunk.rotation.x += lean
        this.trunk.position.y += .763*(1-Math.cos(lean))
        this.trunk.position.z -= .763*Math.sin(lean)
      }
      if (action==='volleyball-defeat') this.trunk.rotation.x += .26
      const handYaw=(e.volleyballDive?.yaw??courtYaw)-this.rotation.y
      for (const [i,hand] of (e.hands ?? []).entries()) {
        this.volleyballHands[i].position.copy(hand.wrist).applyAxisAngle(up,handYaw)
        this.volleyballHands[i].quaternion.copy(hand.rotation).premultiply(new THREE.Quaternion().setFromAxisAngle(up,handYaw))
      }
      return
    }
    if (this.sport==='bowling' && this.bowlingHand && e.arm) {
      this.trunk.position.copy(this.tennisPelvis)
      this.trunk.rotation.set(.035+(e.bowlingLean??0),0,(this.footwork?.lateral??0)*-.027)
      const active=e.arm.hand==='right'?0:1
      const yaw=courtYaw-this.rotation.y
      this.arms[active].visible=false
      this.arms[1-active].visible=true
      this.arms[1-active].rotation.z+=(active===0?1:-1)*.34
      const { shoulder, elbow, wrist, rotation } = e.arm
      const joints=[shoulder,new THREE.Vector3().copy(elbow),new THREE.Vector3().copy(wrist)]
      if(action==='bowl-celebrate'||action==='tennis-victory') {
        const tempo=this.seed%2===0?7:4.7
        const rise=Math.sin(Math.min(1,this.actionTime/.25)*Math.PI/2)
        this.trunk.rotation.z+=(this.seed%2===0?.12:-.15)*Math.sin(time*tempo)
        this.arms[1-active].rotation.z+=(active===0?1:-1)*rise*(1.44+.37*Math.sin(time*tempo))
        for(const joint of [joints[1],joints[2]] as THREE.Vector3[]) {
          joint.sub(shoulder).applyAxisAngle(up,(active===0?-1:1)*.52*rise)
            .applyAxisAngle(alongCourt,(active===0?-1:1)*rise*(2.05+.19*Math.sin(time*tempo))).add(shoulder)
        }
      } else if(action==='bowl-reset'||action==='tennis-defeat') {
        this.trunk.rotation.x+=.22
        this.trunk.rotation.y=(this.seed%2===0?.23:-.23)*Math.sin(this.actionTime*2)
      }
      this.bowlingHand.position.copy(joints[2]).applyAxisAngle(up,yaw)
      this.bowlingHand.quaternion.copy(rotation).premultiply(new THREE.Quaternion().setFromAxisAngle(up,yaw))
      return
    }
    if (this.tracked && this.fallbackRacket) {
      this.tracked.visible = !!arm
      this.fallbackRacket.visible = !arm
      const primary = arm?.hand === 'right' ? 0 : 1
      this.arms[0].visible = !arm || primary !== 0
      this.arms[1].visible = !arm || primary !== 1
      if (arm) {
        const racketYaw = courtYaw - this.rotation.y
        this.tracked.rotation.y = racketYaw
        this.tracked.pose(arm)
        // Turn the torso about the solved shoulder independently of the measured grip.
        const side = primary === 0 ? -1 : 1
        const reach = arm.wrist.z - arm.shoulder.z
        this.trunk.rotation.set(.035 + reach * .12 + this.footwork!.forward*.021, side * reach * -.33,
          (arm.wrist.x - arm.shoulder.x) * -.12 - this.footwork!.lateral*.025)
        direction.set(side * .272, 1.29, .005).applyQuaternion(this.trunk.quaternion)
        const shoulder = shoulderAnchor.copy(arm.shoulder).applyAxisAngle(up,racketYaw)
        // Blend the torso back over the running hips while leaving the tracked hand in court space.
        const stance = Math.max(0,Math.cos(racketYaw))**2
        this.trunk.position.copy(shoulder).sub(direction).multiplyScalar(stance)
        this.trunk.position.add(this.tennisPelvis)
        if (action === 'tennis-defeat') {
          this.trunk.rotation.x += .30 + Math.sin(time*1.6+this.seed)*.055
          this.trunk.position.y -= .065
        }
        if (action === 'tennis-victory') {
          this.trunk.rotation.z += Math.sin(time*4+this.seed)*.11
          this.arms[1-primary].rotation.z += (primary===0 ? 1 : -1)*(1.2+.49*Math.sin(time*5))
        }
        this.arms[1 - primary].rotation.z += side * reach * .32
        return
      }
      this.trunk.position.copy(this.tennisPelvis)
    }
    if (won) {
      this.arms[0].rotation.z = -2.35
      this.arms[1].rotation.z = 2.35
    } else if (isBox) {
      if (action === 'block') { this.arms[0].rotation.x = -1.78; this.arms[1].rotation.x = -1.78 }
      if (action === 'recoil') this.trunk.rotation.x = -.35 * swing
      if (action === 'dodge') this.trunk.rotation.z = e.x < 0 ? .33 : -.33
      if (action === 'jab' || action === 'hook' || action === 'uppercut') {
        const hand = action === 'jab' ? this.arms[0] : this.arms[1]
        hand.rotation.x -= swing * (action === 'uppercut' ? 1.65 : .98)
        if (action === 'hook') hand.rotation.z += .82 * swing
      }
    } else if (action === 'grip' || action === 'roll') {
      const follow = Math.sin(Math.min(1, this.actionTime / .62) * Math.PI)
      this.arms[1].rotation.x = action === 'grip' ? -1.0 : -1.7 * follow
      this.arms[0].rotation.z = -.35 * follow
      if (action === 'roll') {
        this.trunk.rotation.x = .33 * follow
        this.legs[0].rotation.x = -.48 * follow
        this.legs[1].rotation.x = .75 * follow
      }
    } else if (this.sport === 'baseball' && (action === 'stance' || action === 'swing')) {
      this.trunk.rotation.y = .79 - 1.75 * swing
      this.arms[1].rotation.set(-1.3, .24, .93 - .89 * swing)
      this.arms[0].rotation.set(-1.16, -.18, -.2)
    } else if (action === 'pitch') {
      const pitch = Math.sin(Math.min(1, this.actionTime / .48) * Math.PI)
      this.trunk.rotation.x = .45 * pitch
      this.arms[1].rotation.x = -2.45 * pitch
      this.legs[0].rotation.x = -.56 * pitch
    } else if (this.sport === 'golf' && (action === 'swing' || action === 'putt')) {
      const putt = action === 'putt'
      this.trunk.rotation.x = putt ? .21 : .17
      this.trunk.rotation.y = (putt ? -.19 : -1.13) * swing
      this.arms[1].rotation.x = -.18 - swing * (putt ? .44 : 2.19)
      this.arms[0].rotation.x = -.18 - swing * (putt ? .38 : 1.7)
    } else if (swing) {
      const overhand = action === 'serve' || action === 'smash'
      this.arms[1].rotation.x -= (overhand ? 2.55 : action === 'volley' ? .74 : 1.25) * swing
      this.arms[1].rotation.z += (action === 'backhand' ? -1.4 : 1.04) * swing
      this.arms[0].rotation.x += (overhand ? 1.48 : .58) * swing
      if (action === 'serve' && !this.footwork) this.position.y += .10 * swing
    }
  }

  bowlingOpacity(ghost:number) {
    const material=this.bowlingGhost
    if(!material) return
    const translucent=ghost>.01
    if(translucent!==material.transparent) {
      material.transparent=translucent
      material.depthWrite=!translucent
      material.needsUpdate=true
    }
    material.opacity=1-ghost*.73
    if(this.face) this.face.material.opacity=material.opacity
  }

  releaseFace() { this.face?.release(); this.bowlingGhost?.dispose() }
}

export function sportsProp(sport: SportId, e: Entity, material: THREE.Material) {
  if (sport === 'tennis' && e.kind === 'ball') return tennisBall(material)
  if (sport === 'volleyball' && e.kind === 'ball') {
    const geometry = new THREE.SphereGeometry(beachCourt.radius,40,28).toNonIndexed()
    const vertices = geometry.getAttribute('position'), colors = new Float32Array(vertices.count*3)
    const point = new THREE.Vector3()
    const palette = ['#fff8df','#259b98','#efb748'].map(c=>new THREE.Color(c))
    for (let i=0;i<vertices.count;i+=3) {
      point.set(0,0,0)
      for (let j=i;j<i+3;j++) point.add(direction.fromBufferAttribute(vertices,j))
      point.normalize()
      const band = (Math.atan2(point.z,point.x)+Math.PI)*3/Math.PI + .48*Math.sin(Math.asin(point.y)*2.5)
      const sector = ((Math.floor(band)%6)+6)%6
      const color = palette[sector%3]
      for (let j=i;j<i+3;j++) color.toArray(colors,j*3)
    }
    geometry.setAttribute('color',new THREE.BufferAttribute(colors,3))
    // The paint is already baked per panel. Use a standard material with the shared match lighting.
    const mesh=new THREE.Mesh(geometry,new THREE.MeshStandardMaterial({vertexColors:true,roughness:.80}))
    mesh.name='volleyball-ball'
    return mesh
  }
  if (e.kind==='pin') {
    const points=bowlingPinProfile.map(([y,r])=>new THREE.Vector2(r,y))
    const geometry=new THREE.LatheGeometry([new THREE.Vector2(0,0),...points,new THREE.Vector2(0,.380)],16)
    const coords=geometry.getAttribute('position'), colors=[]
    const bodyColor=new THREE.Color('#fdf4df'), stripeColor=new THREE.Color('#b82837')
    for(let i=0;i<coords.count;i++) {
      const y=coords.getY(i)
      const redBand=(y>.244&&y<.281) || (y>.286&&y<.301)
      const color=redBand?stripeColor:bodyColor
      colors.push(color.r,color.g,color.b)
    }
    geometry.setAttribute('color',new THREE.Float32BufferAttribute(colors,3))
    geometry.setAttribute('grain',new THREE.Float32BufferAttribute(new Float32Array(coords.count*4),4))
    return new THREE.Mesh(geometry,material)
  }
  const s = new Shapes(sport==='bowling')
  if (e.kind === 'flag') {
    s.cylinder([0, .022, 0], .21, .21, .025, dark, 18)
    s.segment([0, .03, 0], [0, 2.05, 0], .028, cream)
    s.box([.27, 1.84, 0], [.55, .29, .034], red)
    s.box([.095, 1.84, .019], [.055, .29, .013], cream)
  } else if (e.kind === 'target') {
    s.loop([0, .015, 0], .34, .032, limeColor, [1, 1, 1], [-Math.PI / 2, 0, 0])
  } else if (e.kind === 'shuttle') {
    s.orb([0, -.052, 0], [.075, .085, .075], '#edd49b')
    s.cylinder([0, .085, 0], .13, .052, .20, cream, 10)
    s.loop([0, .18, 0], .122, .017, cream, [1, 1, 1], [-Math.PI / 2, 0, 0])
  } else {
    const radius = ({ bowling: bowlingLane.ballRadius, tennis: tennisBallRadius, golf: .108, baseball: .136, pingpong: .108, volleyball: .245, badminton: .1, boxing: .1 })[sport]
    const color = ({ bowling: '#325e6c', tennis: tennisColors.lime, golf: '#fffce9', baseball: '#fff5db', volleyball: '#ffcb68', pingpong: '#ffb558', badminton: cream, boxing: red })[sport]
    s.orb([0, 0, 0], [radius, radius, radius], e.color ?? color, sport==='bowling'?24:16)
    if (sport === 'bowling') {
      for (const [x, y] of [[-.024,.037],[.022,.042],[-.006,.002]]) s.orb([x,y,.097],[.014,.014,.010], '#152f35')
      s.loop([0, 0, 0], radius * .987, .006, '#c2ead0', [1, 1, 1], [.4, .8, 0])
    }
    if (sport === 'volleyball' || sport === 'baseball') {
      const seam = sport === 'baseball' ? red : cream
      s.loop([0, 0, 0], radius * .99, radius * .047, seam, [1, 1, 1], [.63, .32, .48])
      s.loop([0, 0, 0], radius * .99, radius * .04, seam, [1, 1, 1], [.43, 1.75, .48])
    }
  }
  return s.mesh(material)
}

const limeColor = '#e5fa8b'
