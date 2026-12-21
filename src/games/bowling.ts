import { fuseArm } from '../motion/body'
import { makeOpponentPicker } from './courtRoster'
import RAPIER from '@dimforge/rapier3d-compat'
import type { Action, Entity, GameConfig, GameEngine, GameFrame, LocalText } from '../core/types'
import { bowlingLane, type BowlingCall, type BowlingFrame, type BowlingPhase, type BowlingSoundEvent, type BowlingImpact } from '../core/bowling'
import { bowlingArm } from '../motion/bowlingArm'
import { bowlingReading, bowlingStrokeDirection, type BowlingReading } from '../motion/bowlingSwing'
import type { MotionPose, Vec3 } from '../motion/types'
import { BowlingCard, bowlingSymbols } from './bowlingScore'
import { bowlingStep as dt, bowlingBallMass, createLane, deadBallCollisionGroups, launchBall, pinBounds, pinColliders, rollOnLane } from './bowlingPhysics'
import { clamp } from './sportTools'

const text = (es: string, en: string): LocalText => ({ es, en })
const smooth = (n: number) => {const t=clamp(n,0,1); return t*t*(3-2*t)}
const { release, foulLine, headPin, halfWidth, deckEnd, maxOffset, maxYaw, guideLength, ballRadius, approachStart, pinSpacing, pinRowDepth } = bowlingLane
const avatarStart = approachStart
const fadeIn=.30, swapAt=.38, revealAt=.46, resetDuration=.91
const zero = {x:0,y:0,z:0}
const pickBowlers=makeOpponentPicker()
type Pin = { id: string; body: RAPIER.RigidBody }
let initialized: Promise<void> | undefined

export async function createGame(config: GameConfig): Promise<GameEngine> {
  initialized ??= RAPIER.init()
  await initialized
  const world = new RAPIER.World({x: 0, y: -9.81, z: 0})
  world.timestep = dt
  world.numSolverIterations = 12
  world.maxCcdSubsteps = 6
  const events = new RAPIER.EventQueue(true)
  const { channels, pit, back } = createLane(world)
  const gutterHandles = new Set(channels.map(c=>c.handle))
  const shapes = pinColliders()
  const pinHandles = new Map<number,Pin>()
  const contactsAt = new Map<string,number>()
  const training = config.mode === 'training'
  const cpuCount = training ? 0 : clamp(Math.trunc(config.bowlingCpu??0),0,Math.min(3,4-config.players.length))
  const players = [...config.players,...pickBowlers(config,config.players.length+cpuCount)
    .map((character,i)=>({...character,id:'bowling-cpu-'+i}))]
  const cards = players.map(() => new BowlingCard())
  const practiceThrows = players.map(() => 0)
  const practicePins = players.map(():number[]=>[])
  const practiceScore = players.map(() => 0)
  const streak = players.map(() => 0)
  const aim = players.map((_,i)=>({offset:0,yaw:0,hand:(i>=config.players.length && i%3===2 ? 'left' : 'right') as MotionPose['hand']}))
  let pins: Pin[] = [], ball: RAPIER.RigidBody | undefined
  let phase: BowlingPhase = 'aim', active = 0, clock = 0, age = 0, accumulator = 0, disposed = false
  let trajectoryClock = 0, deckAge = 0, quiet = 0, contacts = 0, friction = 0, slip = 0, turn = 0
  let lastStep = -1, pinEnergy = 0, peakPinEnergy = 0
  let resetPrepared=false
  let gutter = false, newRack = true, changeTurn = false, isLastDelivery = false
  let knocked = 0, call: BowlingCall | undefined, phone: MotionPose | undefined
  let fallen = new Set<string>()
  let status = text('Pista preparada', 'Lane ready')
  let event: GameFrame['event']
  let position = 0, heading = 0, bodyZ:number = avatarStart, swing = .72, crouch = 0, lean = 0
  let launch: NonNullable<BowlingFrame['debug']>['launch'], releaseAt: number | undefined
  let releaseSwing=0, releaseZ:number=avatarStart, releaseCrouch=0, releaseLean=0, releaseRate=0
  let reading:BowlingReading|undefined, baselineAngle=0, baselineSwing=.72
  let poseTime=-Infinity, visualRate=0, trackedArc=0, approachTime=0
  let backswingArc=0, drive=0, gather=0
  let audit=false, maximumPenetration=0, floorPenetration=0, maximumPinX=0, peakPinSpeed=0
  let inPit=0
  const impacts:BowlingImpact[]=[]
  let cpuShot: Action | undefined
  const trail: Vec3[] = []
  const sounds: BowlingSoundEvent[] = []
  const sound = (kind: BowlingSoundEvent['kind'],strength:number,at?:Vec3) => {
    if (sounds.length<32) sounds.push({kind,strength:clamp(strength,.06,1),at})
  }
  const emit = (kind: NonNullable<GameFrame['event']>['kind']) => { event = {id: (event?.id ?? 0) + 1, kind} }
  const isCpu = () => active >= config.players.length
  const gripping = () => phase==='grip' || phase==='approach' || phase==='backswing' || phase==='forward'
  const ready = () => phase==='aim' || gripping()
  const phaseTo = (next:BowlingPhase) => {phase=next; age=0}

  function removePin(pin:Pin) {
    for(let i=0;i<pin.body.numColliders();i++) pinHandles.delete(pin.body.collider(i).handle)
    world.removeRigidBody(pin.body)
  }

  function rack() {
    for (const p of pins) removePin(p)
    pins = []
    for (let row = 0; row < 4; row++) {
      for (let column = 0; column <= row; column++) {
        const p = world.createRigidBody(RAPIER.RigidBodyDesc.dynamic()
          .setTranslation((column - row / 2) * pinSpacing,.001,headPin-row*pinRowDepth)
          .setLinearDamping(1.35).setAngularDamping(1.60).setCcdEnabled(true).setSoftCcdPrediction(.040).setAdditionalSolverIterations(4))
        const pin={id:'pin'+pins.length,body:p}
        for(const shape of shapes) pinHandles.set(world.createCollider(shape,p).handle,pin)
        pins.push(pin)
      }
    }
  }

  function prepareTurn() {
    if (ball) { world.removeRigidBody(ball); ball = undefined }
    if (changeTurn) active = (active + 1) % cards.length
    if (newRack || changeTurn) rack()
    else pins = pins.filter(pin => {
      if (!fallen.has(pin.id)) {
        const pos=pin.body.translation()
        pin.body.setTranslation({x:clamp(pos.x,-halfWidth+.064,halfWidth-.064),y:.002,z:clamp(pos.z,deckEnd+.078,headPin+.34)},false)
        pin.body.setRotation({x:0,y:0,z:0,w:1},false)
        pin.body.setLinvel(zero,false)
        pin.body.setAngvel(zero,false)
        return true
      }
      removePin(pin)
      return false
    })
    fallen = new Set()
    resetPrepared=true
    turn++
    call = undefined
    phone = undefined
    reading=undefined
    poseTime=-Infinity
    approachTime=visualRate=trackedArc=0
    trail.length = 0
    releaseAt = undefined
    launch = undefined
    position = aim[active].offset
    heading = aim[active].yaw
    bodyZ = avatarStart
    crouch = lean = 0
    swing = .72
    cpuShot = undefined
    status = text('Tu lanzamiento', 'Your delivery')
  }

  function startGrip() {
    phaseTo(isCpu()?'approach':'grip')
    baselineSwing=swing
    baselineAngle=reading?.angle??0
    visualRate=trackedArc=approachTime=0
    backswingArc=drive=gather=0
    trail.length = 0
    status = text('Balancea y suelta el botón', 'Swing and release the button')
  }

  function deliver(action:Action) {
    if (!ready()) return
    const power = clamp(action.power,0,1), turn = clamp(action.aim,-1,1)
    const rotation = clamp(action.spin,-1,1), loft = clamp(action.loft??0,-1,1)
    const yaw=aim[active].yaw+turn*.050
    const wasGripping=gripping()
    const hand=wasGripping?handInWorld():undefined
    const startX=hand?.x??aim[active].offset
    const originZ=hand?.z??release
    const originY=hand?.y
    const delivery=launchBall(world,startX,yaw,power,rotation,loft,originZ,originY)
    ball=delivery.ball
    launch={power,aim:yaw,spin:rotation,loft,speed:delivery.speed}
    releaseAt=clock
    releaseSwing=swing
    releaseZ=bodyZ
    releaseCrouch=crouch
    releaseLean=lean
    releaseRate=clamp(visualRate,1.8,6.4)
    trajectoryClock=deckAge=quiet=contacts=peakPinEnergy=pinEnergy=0
    maximumPenetration=floorPenetration=maximumPinX=peakPinSpeed=inPit=0
    impacts.length=0
    contactsAt.clear()
    gutter=false
    phaseTo('rolling')
    status=text('Bola en pista','Ball in play')
    emit('hit')
  }

  function act(player: number, action: Action) {
    if (disposed || player!==active || !ready() || isCpu()) return
    const lineup = aim[active]
    if (phase==='aim' && action.kind==='bowl-shift')
      lineup.offset=clamp(lineup.offset+action.aim*.027,-maxOffset,maxOffset)
    else if (phase==='aim' && action.kind==='bowl-turn')
      lineup.yaw=clamp(lineup.yaw+action.aim*.0046,-maxYaw,maxYaw)
    else if (phase==='aim' && action.kind==='bowl-grip') {
      lineup.hand=action.aim<0?'left':'right'
      startGrip()
    } else if (gripping() && action.kind==='bowl-cancel') {
      phaseTo('aim')
      status=text('Tu lanzamiento','Your delivery')
    } else if (action.kind==='roll') deliver(action)
  }

  function track(player: number, pose: MotionPose | null) {
    if (disposed || active!==player || !ready()) return
    phone=pose??undefined
    if(!pose) {
      reading=undefined
      poseTime=-Infinity
      if(gripping()) act(player,{kind:'bowl-cancel',power:0,aim:0,spin:0})
      return
    }
    aim[active].hand=pose.hand
    const elapsed=clamp((pose.time-poseTime)*.001,.008,.035)
    poseTime=pose.time
    reading=bowlingReading(pose)
    if(!gripping()) return
    const direction=bowlingStrokeDirection(reading)
    if(direction===-1 && phase!=='backswing' && phase!=='forward') { phaseTo('backswing'); backswingArc=trackedArc }
    if(direction===1 && phase!=='forward') phaseTo('forward')
    // Bounded inertial travel supplements the angle when the player moves
    // the whole arm and the phone attitude changes very little.
    visualRate+=(-Math.expm1(-elapsed*24))*(clamp(reading.swing*.68+reading.forward*.48,-7.2,7.2)-visualRate)
    trackedArc=clamp(trackedArc+visualRate*elapsed,-1.80,1.33)
    if(phase==='backswing') {
      backswingArc=Math.min(backswingArc,trackedArc)
      gather=smooth(-backswingArc/.95)
    }
    if(phase==='forward') {
      const travel=trackedArc-backswingArc
      drive=Math.max(drive,smooth(travel/clamp(.55-backswingArc*.72,.55,1.65)))
    }
  }

  function fallenPins() {
    return pins.filter(({body}) => {
      const q = body.rotation(), pos = body.translation()
      const up = 1 - 2 * (q.x * q.x + q.z * q.z)
      return up<.54 || Math.abs(pos.x)>halfWidth+.034 || pos.z<deckEnd+.035 || pos.y<-.065
    })
  }

  function finishDelivery() {
    fallen = new Set((gutter ? [] : fallenPins()).map(p => p.id))
    knocked = fallen.size
    const card=cards[active], previous=card.standing()
    const result = card.add(knocked)
    const strike = knocked===10
    const spare = knocked>0 && knocked<10 && knocked===previous
    streak[active]=strike ? streak[active]+1 : 0
    call = gutter ? 'gutter' : strike ? streak[active]===3 ? 'turkey' : 'strike' : spare ? 'spare' : undefined
    const word = strike ? text('¡Pleno!', 'Strike!') : spare ? text('¡Semipleno!', 'Spare!') :
      gutter ? text('Canal', 'Gutter ball') :
        text(knocked + (knocked === 1 ? ' bolo' : ' bolos'), knocked + (knocked === 1 ? ' pin' : ' pins'))
    status = text(word.es + ' · ' + players[active].name, word.en + ' · ' + players[active].name)
    emit(knocked>0?'score':'miss')
    if (strike || spare) sound('cheer',strike?.91:.58)
    practiceThrows[active]++
    practiceScore[active] += knocked
    changeTurn = training || result.ended
    newRack = training || result.newRack
    if (training) {
      practicePins[active].push(knocked)
      cards[active] = new BowlingCard()
    }
    isLastDelivery=training ? practiceThrows.every(n=>n>=5) : cards.every(c=>c.done)
    phaseTo('result')
  }

  function planCpu() {
    const target = pins.find(pin=>pin.id==='pin0') ?? [...pins].sort((a,b)=>a.body.translation().z>b.body.translation().z?-1:1)[0]
    const difficulty=config.difficulty==='hard'?2:config.difficulty==='easy'?0:1
    const error=[.22,.13,.073][difficulty]*(Math.random()*2-1)
    const pocket = (target?.body.translation().x??0)+(target?.id==='pin0'?.088:0)
    const offset = clamp((target?.id==='pin0'?-.17:pocket*.53) + error*.37,-maxOffset,maxOffset)
    const spin = target?.id==='pin0' ? .16+difficulty*.05 : .02
    aim[active].offset=offset
    aim[active].yaw=clamp(Math.atan2(pocket+error-offset-spin*.19,release-headPin),-maxYaw,maxYaw)
    return {kind:'roll',power:.58+difficulty*.05+Math.random()*.15,aim:0,spin,loft:0}
  }

  function animate() {
    const aimed = aim[active]
    position += (aimed.offset-position)*-Math.expm1(-dt*15)
    heading += (aimed.yaw-heading)*-Math.expm1(-dt*16)
    if (phase==='aim') {
      bodyZ += (avatarStart-bodyZ)*-Math.expm1(-dt*8)
      const idle=.72+clamp(reading?.angle??0,-.8,.72)*.43
      swing+=(idle-swing)*dt*13
      crouch*=1-dt*9
      lean*=1-dt*9
    } else if(gripping()) {
      if(phase!=='grip') approachTime+=dt
      const forward=phase==='forward'
      // The bowler's stride follows the arm's measured backswing and drive.
      // A small gather during the backswing leads into the larger forward step.
      const distance=isCpu() ? 2.1*smooth(approachTime/.80) :
         .49*gather+(1.93-.49*gather)*drive
      const targetZ=Math.max(foulLine+.31,avatarStart-distance)
      bodyZ+=(targetZ-bodyZ)*-Math.expm1(-dt*(forward?16:10))
      const measured=reading ? Math.atan2(Math.sin(reading.angle-baselineAngle),Math.cos(reading.angle-baselineAngle)) : 0
      const targetAngle=isCpu() ? phase==='backswing'?-1.07:forward?.27:.49 :
        clamp(baselineSwing+measured*.80+trackedArc*(Math.abs(measured)<.21?1:.53),-1.42,1.36)
      swing+=(targetAngle-swing)*-Math.expm1(-dt*29)
      const stride=isCpu() ? (phase==='grip'?0:smooth(approachTime/.53)) :
        (forward ? drive : gather)
      crouch+=((forward?.48:.12)*stride-crouch)*dt*16
      lean+=((forward?.45:.11)*stride-lean)*dt*15
      const step=Math.floor((avatarStart-bodyZ)/.43)
      if(step>lastStep) {
        if(step>0) sound('step',.31+step*.10,{x:position,y:0,z:bodyZ})
        lastStep=step
      }
    } else if(phase==='rolling') {
      bodyZ=Math.max(foulLine+.27,releaseZ-.24*smooth(age/.32))
      const through=Math.min(1.63,releaseSwing+.72+releaseRate*.13)
      swing=releaseSwing+(through-releaseSwing)*smooth(age/.30)-(through-.56)*smooth((age-.37)/.66)
      crouch=releaseCrouch*(1-smooth(age/.84))
      lean=releaseLean*(1-smooth(age/.84))
    }
    if (ready() && !gripping()) lastStep=-1
  }

  function routeDeadBall() {
    ball?.collider(0).setCollisionGroups(deadBallCollisionGroups)
  }

  function observeImpact(a:RAPIER.ColliderHandle,b:RAPIER.ColliderHandle,force:number,collected:Map<string,{kind:BowlingSoundEvent['kind'];force:number;at:Vec3}>) {
    const ballHandle=ball?.collider(0).handle
    const aPin=pinHandles.get(a),bPin=pinHandles.get(b)
    const ballContact=a===ballHandle||b===ballHandle
    const pin=aPin??bPin
    const surface=aPin||a===ballHandle?b:a
    if(audit && (pin || ballContact)) world.contactPair(world.getCollider(a),world.getCollider(b),manifold=>{
      for(let i=0;i<manifold.numContacts();i++) maximumPenetration=Math.max(maximumPenetration,-manifold.contactDist(i))
    })
    let kind:BowlingSoundEvent['kind']
    let threshold:number
    if(ballContact&&pin) {kind='ballPin';threshold=32}
    else if(aPin&&bPin) {kind='pinPin';threshold=17}
    else if(ballContact&&gutterHandles.has(surface)) {kind='gutter';threshold=25}
    else if(surface===pit.handle||surface===back.handle) {kind=ballContact?'pitBall':'pitPin';threshold=ballContact?37:16}
    else if(ballContact) {kind='land';threshold=105}
    else if(pin&&deckAge>.09) {kind='pinFloor';threshold=44}
    else return
    if(force<threshold) return
    const pair=[aPin?.id??(a===ballHandle?'ball':'surface'),bPin?.id??(b===ballHandle?'ball':'surface')].sort().join('/')+'/'+kind
    const at=pin?.body.translation()??ball?.translation()
    if(at && (collected.get(pair)?.force??0)<force) collected.set(pair,{kind,force,at})
  }

  function updatePhysics() {
    if(!ball) return
    trajectoryClock+=dt
    const before=ball.translation()
    if(!gutter && before.z>headPin+.19 && Math.abs(before.x)>halfWidth+.022) {
      gutter=true
      routeDeadBall()
      status=text('Canal','Gutter ball')
    }
    const contact=rollOnLane(ball,gutter)
    friction=contact.friction
    slip=contact.slip
    world.step(events)
    const impactsNow=new Map<string,{kind:BowlingSoundEvent['kind'];force:number;at:Vec3}>()
    events.drainContactForceEvents(event=>observeImpact(event.collider1(),event.collider2(),event.totalForceMagnitude(),impactsNow))
    for(const [pair,{kind,force,at}] of impactsNow) {
      const elapsed=clock-(contactsAt.get(pair)??-Infinity)
      if(elapsed<.13) continue
      contactsAt.set(pair,clock)
      if(kind==='ballPin'||kind==='pinPin') contacts++
      sound(kind,Math.sqrt(force*dt/(kind==='ballPin'?25:11)),at)
      if(audit) {
        if(impacts.length>=85) impacts.shift()
        impacts.push({pair,force,at:clock})
      }
    }
    if(phase==='rolling' && (before.z<headPin+.22 || trajectoryClock>7)) phaseTo('deck')
    if(phase!=='deck') return
    deckAge+=dt
    pinEnergy=0
    inPit=0
    for(const {body} of pins) {
      const v=body.linvel(),w=body.angvel(), inertia=body.principalInertia()
      const pose=body.rotation()
      const axial=2*(pose.x*pose.y-pose.z*pose.w)*w.x+(1-2*(pose.x*pose.x+pose.z*pose.z))*w.y+2*(pose.y*pose.z+pose.x*pose.w)*w.z
      const speed2=v.x*v.x+v.y*v.y+v.z*v.z
      pinEnergy+=.5*body.mass()*speed2+.5*(inertia.x*(w.x*w.x+w.y*w.y+w.z*w.z)+(inertia.y-inertia.x)*axial*axial)
      if(body.translation().y<-.18) inPit++
      if(audit) {
        peakPinSpeed=Math.max(peakPinSpeed,Math.sqrt(speed2))
        const bounds=pinBounds(body)
        maximumPinX=Math.max(maximumPinX,bounds.extent)
        floorPenetration=Math.max(floorPenetration,bounds.penetration)
      }
    }
    peakPinEnergy=Math.max(peakPinEnergy,pinEnergy)
    quiet=pinEnergy<.16?quiet+dt:0
    const p=ball.translation(), v=ball.linvel()
    const collected=p.y<-ballRadius || p.z<deckEnd-.45
    const stalled=Math.hypot(v.x,v.y,v.z)<.29
    if(quiet>.52&&deckAge>.76&&(collected||stalled&&deckAge>1.85) || deckAge>4.7) finishDelivery()
    if(pinEnergy>.27 && Math.floor(clock*9)!==Math.floor((clock-dt)*9)) {
      const sliding=pins.find(({body})=>body.translation().y>.012&&body.translation().y<.12&&Math.hypot(body.linvel().x,body.linvel().z)>1.2)
      if(sliding) sound('slide',.23,sliding.body.translation())
    }
  }

  function tick() {
    clock+=dt
    age+=dt
    animate()
    if (audit && gripping() && Math.floor(clock*60)!==Math.floor((clock-dt)*60)) {
      trail.push(handInWorld())
      if(trail.length>100) trail.shift()
    }
    if (phase==='aim' && isCpu()) {
      cpuShot ??= planCpu()
      if (age>.54) startGrip()
    } else if (gripping() && isCpu()) {
      if (phase==='approach' && age>.23) phase='backswing'
      else if (phase==='backswing' && age>.52) phaseTo('forward')
      else if (phase==='forward' && age>.26 && cpuShot) deliver(cpuShot)
    } else if (phase==='rolling' || phase==='deck') updatePhysics()
    else if (phase==='result' && age>(call==='strike'||call==='turkey'||call==='spare'?1.45:1.04)) {
      if (isLastDelivery) { phaseTo('finished'); emit('win') }
      else { resetPrepared=false; phaseTo('reset'); sound('machine',.58) }
    } else if (phase==='reset') {
      if (!resetPrepared && age>=swapAt) prepareTurn()
      if (age>=resetDuration) phaseTo('aim')
    }
  }

  function stance(){
    const body=config.body?.get(active)
    return body?crouch+(body.crouch-crouch)*body.weight*body.legs:crouch
  }
  function localArm() {
    const body=config.body?.get(active)
    const bend=stance()
    const arm=bowlingArm(aim[active].hand,swing,bend,ready()?phone:undefined)
    return fuseArm(arm,body,.52,[.356,.324])
  }
  function handInWorld() {
    const hand=localArm().center
    const offset=aim[active].hand==='right'?-.386:.386
    return {x: position+offset + hand.x*Math.cos(Math.PI-heading)+hand.z*Math.sin(Math.PI-heading),
      y:Math.max(ballRadius+.005,hand.y),z:bodyZ+hand.z*Math.cos(Math.PI-heading)-hand.x*Math.sin(Math.PI-heading)}
  }

  rack()
  return {
    step(seconds) {
      if (disposed) return
      accumulator += clamp(seconds,0,.25)
      while (accumulator >= dt) { tick(); accumulator -= dt }
    },
    act, track,
    drainBowlingSounds:()=>sounds.splice(0),
    frame(diagnostics) {
      audit=!!diagnostics
      const newScene=phase==='reset'&&resetPrepared
      const lineupVisible=ready()||newScene
      const resetFade=phase==='reset'?smooth(age/fadeIn)*(1-smooth((age-revealAt)/(resetDuration-revealAt))):0
      const entities: Entity[] = pins.map(({id,body}) => {
        const q=body.rotation(), p=body.translation()
        const up = clamp(1-2*(q.x*q.x+q.z*q.z),-1,1)
        return {id,kind:'pin',x:p.x,y:p.y,z:p.z,tilt:Math.acos(up),rotation:q}
      })
      const score = cards.map((c,i)=>training ? practiceScore[i] : c.total)
      const best = score.indexOf(Math.max(...score))
      const winner = score.filter(n=>n===score[best]).length===1?best:undefined
      const subject = phase==='finished' ? Math.max(0,config.players.findIndex(p=>p.id==='local')) : active
      const current = players[subject]
      const crouching = phase==='result' || phase==='finished' ? 0 : stance()
      const reaction = phase==='finished' ? winner===subject?'tennis-victory':winner===undefined?'ready':'tennis-defeat' :
        phase==='result' ? knocked>=8?'pointWon':knocked<3?'pointLost':'surprise':'concentrated'
      entities.push({id:'bowler'+subject,kind:'player',color:current.color,avatar:current.avatar,character:current.character,faceKey:current.name,
        x:(phase==='finished'?aim[subject].offset:position)+(aim[subject].hand==='right'?-.386:.386),
        y:0,z:phase==='finished'?avatarStart:bodyZ,yaw:Math.PI-heading,
        action:phase==='finished'?reaction:phase==='result'?'bowl-'+(knocked>=8?'celebrate':knocked<3?'reset':'watch'):phase,
        expression:reaction==='tennis-victory'||reaction==='pointWon'?'happy':reaction==='tennis-defeat'||reaction==='pointLost'?'frustrated':
          reaction==='surprise'?'surprised':'focus',crouch:crouching,bowlingLean:phase==='result' ? 0 : lean*(1-(config.body?.get(subject)?.weight??0)),
        body:phase==='finished'||phase==='result'?undefined:config.body?.get(subject),
        arm:phase==='finished'||phase==='result'?bowlingArm(aim[subject].hand,swing,crouching):localArm()})
      const pos=ball?.translation()
      const hand=handInWorld()
      if((pos || lineupVisible) && phase!=='finished') entities.push({id:'ball',kind:'ball',x:pos ? pos.x : hand.x,
        y:pos?pos.y:hand.y,z:pos?pos.z:hand.z,color:current.color,rotation:ball?.rotation()})
      const card = cards[active], count = card.frames.length, roll = card.frames[count-1].length+1
      return {
        entities,view:lineupVisible?'approach':phase==='rolling'?'flight':'deck',activePlayer:active,status,event,finished:phase==='finished',winner:phase==='finished'?winner:undefined,
        scores:players.map((p,i)=>({label:p.name,value:String(score[i]),character:p.character})),
        hint:training?text('Práctica · '+Math.min(practiceThrows[active]+1,5)+'/5','Practice · '+Math.min(practiceThrows[active]+1,5)+'/5'):
          text('Cuadro '+count+'/10 · '+(ready()?'Lanzamiento '+roll:current.name),'Frame '+count+'/10 · '+(ready()?'Ball '+roll:current.name)),
        bowling:{
          phase,player:players[active].name,cpu:isCpu(),turn,inPlay:!['aim','grip','result','reset','finished'].includes(phase),knocked,call,resetFade,setter:phase==='reset'&&!newScene?smooth(age/fadeIn):0,
          rollSpeed:(phase==='rolling'||phase==='deck')&&pos&&pos.y>-.36 ? Math.hypot(ball?.linvel().z??0,ball?.linvel().x??0) : 0,
          held:gripping(),rollingContact:friction>0?1:0,rollingSlip:slip,
          aim:{x:position,yaw:heading,ghost:phase==='aim'||phase==='grip'||newScene?1:gripping()?1-smooth(approachTime/.48):0},
          guide:phase==='aim'||phase==='grip'||newScene?{from:{x:aim[active].offset,y:.008,z:release},
            to:{x:aim[active].offset+Math.sin(aim[active].yaw)*guideLength,
              y:.008,z:release-Math.cos(aim[active].yaw)*guideLength}}:undefined,
          players:players.map((p,i)=>({name:p.name,color:p.color,character:p.character,frames:(training ? practicePins[i].map(pins=>[pins]) : cards[i].frames).map((f,index)=>bowlingSymbols(f,index)),
            cumulative:training ? practicePins[i].map((_,index)=>practicePins[i].slice(0,index+1).reduce((a,b)=>a+b,0)) : cards[i].cumulative(),
            total:score[i]})),
          debug:diagnostics?{phone,offset:aim[active].offset,yaw:aim[active].yaw,hand,trail:[...trail],releaseAt,launch,velocity:ball?.linvel()??zero,
            angular:ball?.angvel()??zero,friction,slip,contacts,pinEnergy:peakPinEnergy,
            ballMass:ball?.mass()??bowlingBallMass,ballInertia:ball?.principalInertia()??zero,
            pinMotion:pins.map(({id,body})=>{const v=body.linvel(); return {id,mass:body.mass(),inertia:body.principalInertia(),speed:Math.hypot(v.x,v.y,v.z)}}),
            peakPinSpeed,impacts:[...impacts],maximumPenetration,floorPenetration,maximumPinX,inPit}:undefined,
        },
      }
    },
    dispose() { if (!disposed) { events.free(); world.free(); disposed=true } }
  }
}
