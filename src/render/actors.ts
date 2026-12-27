import {solveArmReach} from '../motion/arm'
import {table} from '../core/table'
import {elevation} from '../core/linksCourse'
import { baseballRadius } from '../core/baseballBat'
import { batScale, baseballBat, baseballBatBarrel, baseballBatHandle } from '../core/baseballBat'
import { bowlingLane } from "../core/bowling"
import { beachCourt, volleyballTuning } from '../core/volleyball'
import * as THREE from 'three'
import type { Entity, SportId } from '../core/types'
import { Shapes } from './shapes'
import type { ArmPose } from '../motion/types'
import { TennisLocomotion, solveTennisLegs, thighLength, calfLength, tennisCourtYaw } from './tennisLocomotion'
import { tennisFootGeometry } from './tennisFoot'
import { CharacterHead, characterTorso } from './characterModel'
import { fallbackAppearance } from '../characters/catalog'
import { kitColors, readTraits, skinColors, type Appearance } from '../characters/profile'
import type { TennisExpression } from '../core/tennisEvents'
import { tennisBall, tennisColors, tennisBallRadius, tennisHandleTail } from './tennisAppearance'
import { TENNIS_RACKET } from '../motion/arm'

const cream = '#fff4d8'
const dark = '#28433f'
const red = '#ee6753'
const kit = ['#d3f765', '#fd957c', '#78ccc1', '#eaae6b']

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

  constructor(skinColor: string, material: THREE.Material, skinMaterial: THREE.Material, paddle=false) {
    super()
    const hand = new Shapes()
    hand.orb([0, 0, 0], [.077, .081, .085], skinColor, 14)
    const face = new Shapes(true)
    face.finish = 'hard'
    if(paddle){
      face.segment([-.28,0,0],[-.086,0,0],.026,'#ba8144',.021)
      face.orb([0,0,0],[table.rubber,table.rubber*.94,.016],'#f6c575',24)
      for(const d of [-1,1])face.orb([0,0,.014*d],[table.rubber*.987,table.rubber*.92,.012],d===1?'#de3034':'#181f2a',24)
      face.box([-.206,0,0],[.112,.03,.046],'#315c78')
    }else{
    const grip = -TENNIS_RACKET.gripToCenter
    face.segment([grip, 0, 0], [-TENNIS_RACKET.radiusX * .96, 0, 0], .032, dark, .024)
    face.finish = 'fabric'
    face.segment([grip - tennisHandleTail, 0, 0], [grip + .15, 0, 0], .041, cream)
    face.finish = 'hard'
    racketFace(face, 0, 0, 0, TENNIS_RACKET.radiusX / 1.13)
    }
    this.hand = hand.mesh(skinMaterial)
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
  private matte = new THREE.MeshLambertMaterial({vertexColors:true,emissive:0x15141a})
  private appearance?: Appearance
  private teamColor?: string
  private identityKey?: string
  private volleyballHands: THREE.Mesh[] = []
  private baseballBat?: THREE.Group
  private legs: THREE.Object3D[] = []
  private tennisPelvis = new THREE.Vector3()
  private calves: THREE.Mesh[] = []
  private tennisFeet: THREE.Mesh[] = []
  private footwork?: TennisLocomotion
  private head: CharacterHead
  private blade?: THREE.Mesh
  private action = ''
  private actionTime = 0
  private lastX = NaN
  private lastZ = NaN
  private gait = 0
  private pace = 0
  private seed: number

  constructor(private sport: SportId, entity: Entity, material: THREE.Material, preview = false) {
    super()
    const articulated = sport === 'sword' || sport === 'boxing' || sport === 'tennis' || sport === 'volleyball' || sport === 'bowling' || sport === 'baseball'
    if (articulated) this.footwork = new TennisLocomotion()
    this.seed = identity(entity.id)
    this.appearance = entity.character
    this.teamColor = entity.color
    this.identityKey = entity.faceKey ?? entity.avatar
    const p = readTraits(entity.character ?? fallbackAppearance(entity.faceKey ?? entity.id,entity.avatar))
    const jersey = entity.color ?? (entity.character ? kitColors[p.shirt] : kit[this.seed])
    const skin = skinColors[p.skin], lower = kitColors[p.lower]
    this.trunk.add(characterTorso(p,jersey,this.matte))
    this.head = new CharacterHead(p,this.matte)
    this.trunk.add(this.head)
    this.add(this.trunk)
    if(sport==='sword'){
      const blade=new Shapes(), dye=entity.id==='p0'?'#ff2848':'#167eff'
      blade.segment([0,0,-.17],[0,0,.135],.033,'#162842')
      blade.orb([0,0,-.17],[.051,.051,.035],'#ffbb3c',12)
      blade.segment([0,0,.095],[0,0,.135],.147,'#192d47',.128,20)
      blade.loop([0,0,.122],.13,.014,'#ffcb59')
      blade.segment([0,0,.135],[0,0,1.23],.055,dye,.047,16)
      blade.orb([0,0,1.23],[.047,.047,.048],dye,16)
      blade.segment([.054,0,.25],[.047,0,1.18],.008,cream)
      for(const z of [.16,.212,1.14]) blade.segment([0,0,z],[0,0,z+.022],z>1?.049:.057,cream)
      this.blade=blade.mesh(material)
      this.add(this.blade)
    }
    const build = 1+p.build*.032
    for (const side of [-1, 1]) {
      const arm = new Shapes()
      if(sport==='sword')arm.orb([0,0,0],[.083,.091,.092],skin,16)
      else if(sport!=='boxing')arm.orb([side * .19, -.41, .231], [.075, .080, .083], skin, 14)
      if (sport === 'baseball' && side < 0 && entity.id !== 'batter') {
        arm.orb([-.20, -.39, .258], [.135,.125,.077],'#804126',14)
        arm.orb([-.20, -.39, .307], [.096,.087,.039],'#512e25',12)
        for (let finger = 0; finger < 4; finger++)
          arm.orb([-.29 + finger * .05, -.30, .30], [.034,.082,.041],'#a1572b',10)
        arm.orb([-.09, -.38, .32], [.045,.081,.044],'#bd7039',10)
      }
      if (sport === 'boxing') {
        const red=entity.id==='p0', leather=red?'#ef3045':'#2877f5',seam=red?'#951e3a':'#173e99'
        arm.orb([0,.006,.015],[.142,.142,.144],leather,20)
        arm.orb([0,-.045,-.045],[.132,.093,.092],seam,14)
        arm.orb([-side*.11,-.052,.007],[.055,.065,.096],leather,14)
        arm.segment([0,0,-.052],[0,0,-.197],.114,seam,.093,16)
        arm.segment([0,0,-.106],[0,0,-.178],.113,cream,.103,16)
        arm.segment([0,0,-.122],[0,0,-.138],.114,leather,.11,16)
        arm.orb([0,0,-.188],[.076,.077,.037],skin,12)
      }
      if (side > 0) {
        if (sport === 'badminton') racket(arm, sport)
        if (sport === 'golf') {
          arm.segment([.19,-.46,.232],[.19,-1.23,.54],.017,'#9bafb4',.013)
          arm.segment([.19,-.34,.20],[.19,-.60,.29],.031,dark)
          arm.box([.19,-1.24,.55],[.09,.075,.19],dark)
          arm.box([.19,-1.23,.555],[.098,.041,.17],'#c6d6d3')
        }
      }
      const node = arm.mesh(sport==="boxing"?material:this.matte)
      node.name = side<0?'left-fallback-hand':'right-fallback-hand'
      node.position.set(side * .272, 1.29, .005)
      if(sport==="boxing"||sport==="sword")this.add(node)
      else this.trunk.add(node)
      this.arms.push(node)
      if(sport==='pingpong'&&side>0){
        this.tracked=new TrackedRacket(skin,material,this.matte,true)
        this.add(this.tracked)
      }
      if (sport === 'tennis' && side > 0 && !preview) {
        const prop = new Shapes(true)
        prop.finish = 'hard'
        racket(prop, sport)
        this.fallbackRacket = prop.mesh(material)
        this.fallbackRacket.geometry.translate(-.74,.49,-.27)
        this.fallbackRacket.position.set(.74,-.49,.27)
        this.fallbackRacket.name = 'action-racket'
        node.add(this.fallbackRacket)
        this.tracked = new TrackedRacket(skin, material, this.matte)
        this.tracked.visible = false
        this.add(this.tracked)
      }
      if (sport === 'volleyball' || sport === 'baseball' && (entity.id === 'batter' || entity.id === 'pitcher')) {
        const hand = new Shapes()
        const scale = sport === 'baseball' ? .78 : 1
        hand.orb([0,.045,0],[.102*scale,.124*scale,.054*scale],skin,14)
        const palm = hand.mesh(this.matte)
        palm.name = sport === 'baseball' ? 'baseball-floating-hand' : side<0?'volleyball-left-hand':'volleyball-right-hand'
        palm.scale.setScalar(sport === 'baseball' ? 1 : volleyballTuning.handScale)
        this.add(palm)
        this.volleyballHands.push(palm)
        node.visible = false
      }
      const leg = new Shapes()
      if (articulated) {
        leg.segment([0,.014,0],[0,-thighLength,0],.085*build,lower,.071*build,10)
        const calf = new Shapes()
        calf.orb([0,0,0],[.072*build,.077,.072*build],lower,10)
        calf.segment([0,0,0],[0,-calfLength,0],.071*build,lower,.055*build,10)
        const shin = calf.mesh(this.matte)
        this.calves.push(shin)
        this.add(shin)
        const shoe = new Shapes()
        shoe.geometry(tennisFootGeometry(),lower)
        const foot = shoe.mesh(this.matte)
        foot.name = 'tennis-foot'
        this.add(foot)
        this.tennisFeet.push(foot)
      } else {
        leg.segment([0, 0, 0], [side*.033,-.31,.04], .089*build,lower,.076*build,9)
        leg.orb([side*.033,-.31,.04],[.076*build,.08,.076*build],lower,9)
        leg.segment([side*.033,-.28,.04],[side*.053,-.62,-.01],.074*build,lower,.054*build,9)
        leg.orb([side*.054,-.704,.065],[.094*build,.069,.151],lower,12)
      }
      const upper = leg.mesh(this.matte)
      upper.position.set(side * .147, .79, 0)
      this.add(upper)
      this.legs.push(upper)
    }
    if (sport === 'baseball' && entity.id === 'batter') {
      const bat = new Shapes(true)
      const lathe = (path: readonly (readonly [number, number])[]) => new THREE.LatheGeometry(
        path.map(([radius, length]) => new THREE.Vector2(radius, length - baseballBat.lowerHand)), 28,
      ).rotateX(Math.PI / 2)
      bat.finish = 'hard'
      bat.geometry(lathe(baseballBatHandle), '#57404a')
      bat.finish = 'wood'
      bat.geometry(lathe(baseballBatBarrel), '#edb76b')
      for (let band = 0; band < 8; band++) {
        const at = (.063 + band * .03)*batScale
        const radius = (.021 + band * .00048)*batScale
        bat.geometry(lathe([[radius, at], [radius, at + .005]]), '#976858')
      }
      bat.geometry(lathe([[.056*batScale,.74*batScale],[.057*batScale,.758*batScale]]), '#29535a')
      const model = bat.mesh(material)
      this.baseballBat = new THREE.Group()
      this.baseballBat.name = 'tracked-baseball-bat'
      this.baseballBat.add(model)
      this.add(this.baseballBat)
    }
    if (sport === 'bowling') {
      const palm = new Shapes()
      palm.orb([0,0,0],[.090,.078,.099],skin,14)
      this.bowlingHand = palm.mesh(this.matte)
      this.bowlingHand.name='bowling-grip-hand'
      this.add(this.bowlingHand)
    }
  }

  matches(e:Entity) {
    return this.appearance===e.character && this.teamColor===e.color &&
      this.identityKey===(e.faceKey??e.avatar)
  }

  update(e: Entity, dt: number, time: number, won: boolean, braced = !!e.action) {
    const body=e.volleyballDive||won?undefined:e.body
    if(this.sport==='bowling'||this.sport==='tennis'||this.sport==='pingpong'){
      this.arms[0].position.set(-.272,1.29,.005)
      this.arms[1].position.set(.272,1.29,.005)
    }
    const buckle=!e.sword && e.boxing && !e.boxing.champion ? Math.sin(Math.PI*(e.fall??0))*.265 : 0
    const bend=buckle||(body&&!e.airborne&&this.sport!=='bowling'?body.crouch*body.weight:0)
    this.head.rotation.y=0
    if(this.sport==='pingpong')this.trunk.position.set(0,0,0)
    if(e.clubAngle!==undefined)this.trunk.position.set(0,0,0)

    this.animate(bend>(e.crouch??0)?{...e,crouch:bend}:e,dt,time,e.boxing?.champion??won,e.boxing?true:braced)
    if(this.sport==='pingpong'&&e.arm&&this.tracked){
      this.tracked.pose(e.arm)
      this.arms[0].visible=e.arm.hand!=='right'
      this.arms[1].visible=e.arm.hand!=='left'
      this.trunk.rotation.x=e.action==='defeat'?.38:.14
      this.trunk.rotation.y*=.4
    }
    if(e.clubAngle!==undefined){
      const theta=e.clubAngle+(e.action==="bowl-celebrate"?1.5+.2*Math.sin(time*7):0)
      this.trunk.rotation.set(.16+(body?.lean??0)*.35,theta*.34+((body?.turn??0)*.32+(body?.hipTurn??0)*.14)*(body?.weight??0),0)
      const inv=this.trunk.quaternion.clone().invert()
      const grip=direction.set(Math.sin(theta)*.33,.84+.33*(1-Math.cos(theta)),.27)
      if(body){
        const measured=new THREE.Vector3().addVectors(body.left,body.right).multiplyScalar(.5)
        measured.y+=1.29
        grip.lerp(measured,.38*body.weight*body.confidence.left*body.confidence.right*Math.min(1,Math.abs(theta)*2))
      }
      this.arms.forEach((node,i)=>{
        node.quaternion.copy(inv).multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0,0,1),theta))
        node.position.copy(grip).applyQuaternion(inv).sub(new THREE.Vector3(i?.19:-.19,i?-.41:-.46,.231).applyQuaternion(node.quaternion))
      })
      return
    }
    if(e.gloves && e.boxing){
      const rig=e.boxing,fall=e.fall??0,loss=e.action==='boxing-defeat'
      const celebrate=rig.champion?THREE.MathUtils.smoothstep(this.actionTime,0,.54):0
      this.bowlingOpacity(rig.ghost && !loss && !rig.champion ? .83*(1-fall) : 0)
      // Fall in fighter space, so both corners land on their backs.
      this.rotation.set(-1.54*fall,e.yaw??0,Math.sin(fall*Math.PI)*.17,'YXZ')
      this.position.y=e.y+.235*fall+.042*celebrate*Math.abs(Math.sin(time*6))
      this.trunk.position.copy(rig.pivot)
      this.trunk.quaternion.copy(rig.rotation)
      if(buckle>0){
        this.trunk.position.y-=buckle
        this.trunk.rotation.x+=buckle*1.36
        this.trunk.position.z-=buckle
      }
      this.head.rotation.x+=rig.nod+(loss?.22:0)
      this.head.rotation.y=rig.twist+(body?body.head*body.weight*.46:0)
      this.head.rotation.z+=rig.twist*.5
      this.arms.forEach((node,i)=>{
        const arm=rig.arms[i], side=i?1:-1
        node.scale.setScalar(e.sword?1:1.12)
        node.position.copy(e.gloves![i])
        const elbow=new THREE.Vector3().copy(arm.elbow)
        if(fall||celebrate||loss){
          const desired=celebrate?new THREE.Vector3(side*.43,2.025+.055*Math.sin(time*7+i),.13):
            new THREE.Vector3(side*(.3+.38*fall),.84+.24*fall,.14)
          const shoulder=new THREE.Vector3().copy(arm.shoulder)
          const reach=desired.sub(shoulder)
          const solved=solveArmReach(shoulder,reach.clone(),side,[.37,.352])
          node.position.lerp(solved.wrist.addScaledVector(reach.normalize(),.104),celebrate||fall||.8)
          elbow.lerp(solved.elbow,celebrate||fall||.8)
        }
        if(this.blade&&e.sword?.hand===i){
          this.blade.position.copy(node.position)
          this.blade.quaternion.copy(e.sword.rotation)
          if(celebrate)this.blade.quaternion.slerp(new THREE.Quaternion().setFromEuler(new THREE.Euler(-.48,side*.88,0)),celebrate)
        }
        const axis=direction.subVectors(node.position,elbow).normalize()
        node.quaternion.setFromUnitVectors(new THREE.Vector3(0,0,1),axis)
        node.quaternion.multiply(new THREE.Quaternion().slerp(new THREE.Quaternion().copy(arm.rotation),.48))
      })
      return
    }
    if(!body)return
    const weight=body.weight
    // Keep feet on the locomotion solver. Pivot the torso around the pelvis.
    const pivot=new THREE.Vector3(0,.763,0)
    const before=pivot.clone().applyQuaternion(this.trunk.quaternion)
    const yaw=body.hipTurn+.88*(body.turn-body.hipTurn)
    const delta=yaw+tennisCourtYaw(e)-this.rotation.y-this.trunk.rotation.y
    this.trunk.rotation.y+=weight*Math.atan2(Math.sin(delta),Math.cos(delta))
    this.trunk.rotation.x+=body.lean*weight*(e.bowlingLean?.55:.82)
    this.trunk.rotation.z+=body.tilt*weight
    this.trunk.position.add(before.sub(pivot.applyQuaternion(this.trunk.quaternion)))
    this.head.rotation.y=THREE.MathUtils.lerp(this.head.rotation.y,body.head,weight)
    this.head.rotation.x+=weight*body.pitch
    this.head.rotation.z+=weight*body.roll
    if(this.sport!=='bowling'&&this.sport!=='tennis'&&this.sport!=='pingpong')return
    const free=(e.arm?.hand??body.hand)==='right'?'left':'right'
    const side=free==='left'?1:-1
    const node=this.arms[side===1?1:0]
    // The fallback hand mesh has an offset relative to its shoulder pivot.
    const offset=new THREE.Vector3(side*.19,-.41,.231).applyQuaternion(node.quaternion)
    const reach=new THREE.Vector3().copy(body[free]).clampLength(0,.64)
      .applyAxisAngle(up,tennisCourtYaw(e)-this.rotation.y).applyQuaternion(this.trunk.quaternion.clone().invert())
    node.position.addScaledVector(reach.sub(offset),weight*body.confidence[free])
  }

  private animate(e:Entity,dt:number,time:number,won:boolean,braced:boolean){
    const action = e.action ?? ''
    const mood: TennisExpression = won || action==='bowl-celebrate' || action==='baseball-celebrate' ? 'celebrate' :
      action.includes('defeat') ? 'defeat' : e.expression??(action==='recoil'?'surprised':action?'focus':'ready')
    this.head.show(mood,(time+this.seed*.72)%3.6>3.47)
    if (this.sport==="baseball") this.head.rotation.y=0
    this.head.rotation.x = mood==='defeat' ? .16 : mood==='surprised' ? -.11 : Math.sin(time*1.9+this.seed)*.023
    this.head.rotation.z = Math.sin(time*1.38+this.seed)*(won?.079:.028)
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
    if (this.sport === 'baseball') {
      this.volleyballHands.forEach(hand => { hand.visible = !!e.hands })
      this.arms.forEach(arm => { arm.visible = !e.hands })
      this.arms[0].position.set(-.272,1.29,.005)
      if (this.baseballBat) this.baseballBat.visible = !!e.baseballBat
      this.trunk.position.copy(this.tennisPelvis)
      const dive = e.volleyballDive
      if (dive) {
        this.trunk.rotation.set(dive.lean, 0, 0)
        this.trunk.position.y += .763 * (1 - Math.cos(dive.lean))
        this.trunk.position.z -= .763 * Math.sin(dive.lean)
        this.arms[0].rotation.x = -1.95 * dive.extension
        this.arms[1].rotation.x = -1.85 * dive.extension
        this.placeGlove(e)
        return
      }
    }
    if (this.sport === 'baseball' && this.volleyballHands.length && e.hands) {
      this.trunk.position.copy(this.tennisPelvis)
      this.trunk.rotation.y *= .45
      const gripTurn = new THREE.Quaternion().setFromAxisAngle(up, (e.baseballBat ? Math.PI : courtYaw) - this.rotation.y)
      for (const [i, hand] of e.hands.entries()) {
        this.volleyballHands[i].position.copy(hand.wrist).applyQuaternion(gripTurn)
        this.volleyballHands[i].quaternion.copy(hand.rotation).premultiply(gripTurn)
      }
      if (this.baseballBat && e.baseballBat) {
        this.baseballBat.visible = true
        this.baseballBat.position.copy(e.baseballBat.position).applyQuaternion(gripTurn)
        this.baseballBat.quaternion.copy(e.baseballBat.rotation).premultiply(gripTurn)
        const turn = e.baseballBat.turn ?? 0
        this.trunk.rotation.y = turn
        this.trunk.rotation.x = .018 + .012*Math.abs(turn)
        this.head.rotation.y = THREE.MathUtils.clamp(Math.PI-this.rotation.y-this.trunk.rotation.y,-1.34,1.34)
      }
      this.arms.forEach(arm => { arm.visible = false })
      if (action === 'pitch-windup') {
        this.trunk.rotation.x = -.14
        this.trunk.rotation.y = e.hands[0].wrist.y > e.hands[1].wrist.y ? .24 : -.24
      } else if (action === 'pitch') {
        this.trunk.rotation.x = .30 * Math.sin(Math.min(1, this.actionTime / .66) * Math.PI)
      }
      if (action === 'baseball-celebrate') {
        const rise = Math.sin(Math.min(1, this.actionTime / .24) * Math.PI / 2)
        this.trunk.rotation.x = -.18 * rise
        this.trunk.rotation.z += Math.sin(time * 8 + this.seed) * .14 * rise
        this.position.y += .045 * rise
      }
      if (action === 'baseball-defeat') {
        this.trunk.rotation.x = .27
        this.head.rotation.x += .15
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
    } else if (this.sport === 'baseball' && action === 'field-catch') {
      const rise = Math.sin(Math.min(1, this.actionTime / .45) * Math.PI / 2)
      this.trunk.rotation.x = -.14 * rise
      this.arms[0].rotation.x = -1.85 * rise
      this.arms[1].rotation.x = -1.85 * rise
    } else if (this.sport === 'baseball' && action === 'field-throw') {
      const throwPhase = Math.sin(Math.min(1, this.actionTime / .38) * Math.PI)
      this.trunk.rotation.x = -.24 * throwPhase
      this.trunk.rotation.y = -.18 * throwPhase
      this.arms[0].rotation.set(-1.35 * throwPhase, .22 * throwPhase, .3 * throwPhase)
      this.arms[1].rotation.set(-.7 * throwPhase, -.18 * throwPhase, -.25 * throwPhase)
      this.legs[0].rotation.x = -.24 * throwPhase
      this.legs[1].rotation.x = .18 * throwPhase
    } else if (this.sport === 'baseball' && action === 'baseball-celebrate') {
      const rise = Math.sin(Math.min(1, this.actionTime / .32) * Math.PI / 2)
      const wave = .23 * Math.sin(time * 10 + this.seed)
      this.arms[0].rotation.set(-1.85 * rise, 0, -.34 + wave)
      this.arms[1].rotation.set(-1.75 * rise, 0, .34 - wave)
      this.trunk.rotation.x = -.18 * rise
    } else if (this.sport === 'baseball' && action === 'baseball-defeat') {
      this.trunk.rotation.x = .29
      this.head.rotation.x += .17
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
    this.placeGlove(e)
  }

  private placeGlove(e:Entity) {
    if(!e.baseballGlove) return
    const mitt=this.arms[0]
    const pocket=this.trunk.worldToLocal(new THREE.Vector3().copy(e.baseballGlove))
    mitt.rotation.set(0,0,0)
    mitt.position.copy(pocket).sub(direction.set(-.20,-.39,.35))
  }

  bowlingOpacity(ghost:number) {
    const translucent=ghost>.01
    if(translucent!==this.matte.transparent) {
      this.matte.transparent=translucent
      this.matte.depthWrite=!translucent
      this.matte.needsUpdate=true
    }
    this.matte.opacity=1-ghost*.73
    this.head.setOpacity(this.matte.opacity)
  }

  releaseFace() { this.head.release(); this.matte.dispose() }
  disposeModel() {
    this.releaseFace()
    this.traverse(node=>{ if(node instanceof THREE.Mesh) node.geometry.dispose() })
  }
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
  const s = new Shapes()
  if(e.kind==='target'&&sport==='pingpong'){
    s.orb([0,0,0],[.056,.002,.048],'#174157')
  }else if(e.kind==='target'&&sport==='golf'){
    if(e.id.startsWith('tee'))s.box([0,0,0],[.18,.10,.22],'#176957')
    else s.orb([0,0,0],[.041,.023,.041],cream)
  }else if (e.kind === 'flag') {
    if(sport==='golf'){
      const disk=new THREE.RingGeometry(.001,2.45,64,16).rotateX(-Math.PI/2)
      const v=disk.attributes.position
      for(let i=0;i<v.count;i++)v.setY(i,elevation(e.x+v.getX(i),e.z+v.getZ(i))-e.y+.015)
      s.geometry(disk,'#aadf72')
    }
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
    const radius = ({ bowling: bowlingLane.ballRadius, tennis: tennisBallRadius, golf: .09, baseball: baseballRadius, pingpong: table.ball, volleyball: .245, badminton: .1, boxing: .1, sword: .1 })[sport]
    const color = ({ bowling: '#325e6c', tennis: tennisColors.lime, golf: '#fffce9', baseball: '#fff5db', volleyball: '#ffcb68', pingpong: '#ffb558', badminton: cream, boxing: red, sword: red })[sport]
    s.orb([0, 0, 0], [radius, radius, radius], e.color ?? color, sport === 'baseball' ? 36 : 16)
    if(sport==='pingpong'){
      s.loop([0,0,0],table.ball,.0025,'#c8582f',[1,1,1],[0,.6,.3])
      s.orb([0,table.ball,0],[.011,.003,.011],cream)
    }
    if (sport === 'baseball') {
      const points = Array.from({length: 80}, (_, i) => {
        const angle = i * Math.PI / 40
        const rise = .74 * Math.cos(2 * angle)
        return new THREE.Vector3(Math.cos(angle), rise, Math.sin(angle)).setLength(radius)
      })
      const curve = new THREE.CatmullRomCurve3(points, true)
      s.geometry(new THREE.TubeGeometry(curve, 100, .0011, 5, true), '#b73629')
      for (let i = 0; i < 64; i++) {
        const p = curve.getPoint(i / 64)
        const tangent = curve.getTangent(i / 64)
        const stitch = p.clone().cross(tangent).setLength(.0036).addScaledVector(tangent,.0014)
        s.segment(p.clone().sub(stitch).toArray(), p.add(stitch).toArray(), .0008, red, .0008, 4)
      }
    } else if (sport === 'volleyball') {
      const seam = cream
      s.loop([0, 0, 0], radius * .99, radius * .047, seam, [1, 1, 1], [.63, .32, .48])
      s.loop([0, 0, 0], radius * .99, radius * .04, seam, [1, 1, 1], [.43, 1.75, .48])
    }
  }
  return s.mesh(material)
}

const limeColor = '#e5fa8b'
