import RAPIER from '@dimforge/rapier3d-compat'
import type { Action, Entity, GameConfig, GameEngine, GameFrame, LocalText } from '../core/types'
import { bowlingLane, type BowlingCall, type BowlingFrame, type BowlingPhase, type BowlingSound } from '../core/bowling'
import { bowlingArm } from '../motion/bowlingArm'
import { bowlingReading } from '../motion/bowlingSwing'
import type { MotionPose, Vec3 } from '../motion/types'
import { BowlingCard, bowlingSymbols } from './bowlingScore'
import { bowlingStep as dt, createLane, deadBallCollisionGroups, launchBall, pinColliders, rollOnLane } from './bowlingPhysics'
import { clamp } from './sportTools'

const text = (es: string, en: string): LocalText => ({ es, en })
const smooth = (n: number) => {const t=clamp(n,0,1); return t*t*(3-2*t)}
const { release, foulLine, headPin, halfWidth, lateralScale:sx, verticalScale:sy, maxOffset, maxYaw, guideLength, ballRadius } = bowlingLane
const avatarStart = foulLine+2.10
const zero = {x:0,y:0,z:0}
const cpuNames = ['Mara','Nico','Iris']
const cpuColors = ['#fa8264','#79cfbc','#d4b8ff']
type Pin = { id: string; body: RAPIER.RigidBody }
let initialized: Promise<void> | undefined

export async function createGame(config: GameConfig): Promise<GameEngine> {
  initialized ??= RAPIER.init()
  await initialized
  const world = new RAPIER.World({x: 0, y: -9.81, z: 0})
  world.timestep = dt
  world.numSolverIterations = 7
  world.maxCcdSubsteps = 3
  const events = new RAPIER.EventQueue(true)
  const { lane, channels } = createLane(world)
  const surfaceHandles = new Set([lane,...channels].map(c=>c.handle))
  const shapes = pinColliders()
  const pinHandles = new Set<number>()
  const training = config.mode === 'training'
  const cpuCount = training ? 0 : clamp(Math.trunc(config.bowlingCpu??0),0,Math.min(3,4-config.players.length))
  const players = [...config.players,...Array.from({length:cpuCount},(_,i)=>({id:'bowling-cpu-'+i,name:cpuNames[i],color:cpuColors[i],
    avatar:i%2===0 ? 'woman' as const : 'man' as const}))]
  const cards = players.map(() => new BowlingCard())
  const fouls = players.map(() => new Set<string>())
  const practiceThrows = players.map(() => 0)
  const practicePins = players.map(():number[]=>[])
  const practiceScore = players.map(() => 0)
  const streak = players.map(() => 0)
  const aim = players.map((_,i)=>({offset:0,yaw:0,hand:(i>=config.players.length && i%3===2 ? 'left' : 'right') as MotionPose['hand']}))
  let pins: Pin[] = [], ball: RAPIER.RigidBody | undefined
  let phase: BowlingPhase = 'aim', active = 0, clock = 0, age = 0, accumulator = 0, disposed = false
  let trajectoryClock = 0, deckAge = 0, quiet = 0, contacts = 0, friction = 0, slip = 0, turn = 0
  let lastStep = -1, pinEnergy = 0, peakPinEnergy = 0
  let gutter = false, foul = false, newRack = true, changeTurn = false, isLastDelivery = false
  let knocked = 0, call: BowlingCall | undefined, phone: MotionPose | undefined
  let fallen = new Set<string>()
  let status = text('Pista preparada', 'Lane ready')
  let event: GameFrame['event']
  let position = 0, heading = 0, bodyZ = avatarStart, swing = .72, crouch = 0, lean = 0
  let launch: NonNullable<BowlingFrame['debug']>['launch'], releaseAt: number | undefined
  let releaseSwing = 0, releaseZ = avatarStart
  let cpuShot: Action | undefined
  const trail: Vec3[] = []
  const sounds: {kind:BowlingSound;strength:number}[] = []
  const sound = (kind: BowlingSound, strength: number) => {
    if (sounds.length<36) sounds.push({kind,strength:clamp(strength,.10,1)})
  }
  const emit = (kind: NonNullable<GameFrame['event']>['kind']) => { event = {id: (event?.id ?? 0) + 1, kind} }
  const isCpu = () => active >= config.players.length
  const gripping = () => phase==='approach' || phase==='backswing' || phase==='forward'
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
          .setTranslation((column - row / 2) * .3048,.001,headPin-row*.264)
          .setLinearDamping(.11).setAngularDamping(.19).setCcdEnabled(true))
        for (const shape of shapes) pinHandles.add(world.createCollider(shape,p).handle)
        pins.push({id:'pin'+pins.length,body:p})
      }
    }
  }

  function beginTurn() {
    if (ball) { world.removeRigidBody(ball); ball = undefined }
    if (changeTurn) active = (active + 1) % cards.length
    if (newRack || changeTurn) rack()
    else pins = pins.filter(pin => {
      if (!fallen.has(pin.id)) return true
      removePin(pin)
      return false
    })
    fallen = new Set()
    phaseTo('aim')
    turn++
    call = undefined
    phone = undefined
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
    phaseTo('approach')
    trail.length = 0
    status = text('Balancea y suelta el botón', 'Swing and release the button')
  }

  function deliver(action:Action) {
    if (!ready()) return
    const motionShot = action.loft!==undefined
    const power = clamp(action.power,0,1), turn = clamp(action.aim,-1,1)
    const rotation = clamp(action.spin,-1,1), loft = clamp(action.loft??0,-1,1)
    // The chosen stance controls where the ball starts. The aim controls yaw.
    const startX = aim[active].offset
    const yaw = aim[active].yaw + turn*(motionShot?.031:.042)
    const wasGripping = gripping()
    const hand = wasGripping ? handInWorld() : undefined
    const originZ = hand ? clamp(hand.z,release,release+.77) : release
    const originY = hand ? clamp(hand.y/sy,ballRadius+.014,ballRadius+.17) : undefined
    const delivery = launchBall(world,startX,yaw,power,rotation,loft,originZ,originY)
    ball = delivery.ball
    launch = {power,aim:yaw,spin:rotation,loft,speed:delivery.speed}
    releaseAt = clock
    releaseSwing = Math.max(.18,swing)
    releaseZ = wasGripping ? Math.max(foulLine+.20,bodyZ-.15) : foulLine+.72
    trajectoryClock = deckAge = quiet = contacts = peakPinEnergy = pinEnergy = 0
    gutter = false
    // A follow-through step lands beyond the line if the player keeps the
    // button down through a sustained forward swing and then swings again.
    foul = wasGripping && age > .53 && phase === 'forward' && bodyZ <= foulLine+.13
    if (foul) routeDeadBall()
    phaseTo('rolling')
    status = foul ? text('Falta de pie', 'Foot foul') : text('Bola en pista', 'Ball in play')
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
    phone = pose ?? undefined
    if (!pose) {
      if(gripping()) act(player,{kind:'bowl-cancel',power:0,aim:0,spin:0})
      return
    }
    aim[active].hand=pose.hand
    if (!gripping()) return
    const reading=bowlingReading(pose)
    if (phase!=='forward' && (reading.forward < -2.35 || reading.swing < -1.05 && reading.forward < 1.6))
      phase='backswing'
    if ((reading.forward>2.4 || reading.swing>1.65 && reading.forward>-.6) && phase!=='forward') {
      phaseTo('forward')
    }
  }

  function fallenPins() {
    return pins.filter(({body}) => {
      const q = body.rotation(), pos = body.translation()
      const up = 1 - 2 * (q.x * q.x + q.z * q.z)
      return up < .54 || Math.abs(pos.x) > halfWidth+.038 || pos.z < -10.97 || pos.y < -.052
    })
  }

  function finishDelivery() {
    fallen = new Set((gutter || foul ? [] : fallenPins()).map(p => p.id))
    knocked = fallen.size
    const card = cards[active], index = card.frames.length-1, shot=card.frames[index].length, previous=card.standing()
    if (foul && !training) fouls[active].add(index+':'+shot)
    const result = card.add(knocked)
    const strike = knocked===10
    const spare = knocked>0 && knocked<10 && knocked===previous
    streak[active]=strike ? streak[active]+1 : 0
    call = foul ? 'foul' : gutter ? 'gutter' : strike ? streak[active]===3 ? 'turkey' : 'strike' : spare ? 'spare' : undefined
    const word = strike ? text('¡Pleno!', 'Strike!') : spare ? text('¡Semipleno!', 'Spare!') :
      foul ? text('Falta de pie','Foot foul') : gutter ? text('Canal', 'Gutter ball') :
        text(knocked + (knocked === 1 ? ' bolo' : ' bolos'), knocked + (knocked === 1 ? ' pin' : ' pins'))
    status = text(word.es + ' · ' + players[active].name, word.en + ' · ' + players[active].name)
    emit(knocked>0?'score':'miss')
    if (strike || spare) sound('cheer',strike?.91:.58)
    practiceThrows[active]++
    practiceScore[active] += knocked
    changeTurn = training || result.ended
    newRack = training || result.newRack
    if (training) {
      if (foul) fouls[active].add((practiceThrows[active]-1)+':0')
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
      swing += (.72-swing)*dt*9
      crouch *= 1-dt*9
      lean *= 1-dt*9
    } else if (gripping()) {
      // The actor walks using a bounded run-up. Hand angle is reconstructed
      // from signed motion and stance, then both links retain their length.
      const forward = phase==='forward'
      const targetZ = forward ? foulLine+.28-.22*smooth((age-.34)/.40) : avatarStart-1.42*smooth(age/.59)
      bodyZ += (targetZ-bodyZ)*-Math.expm1(-dt*(forward?13:7))
      const read=phone && bowlingReading(phone)
      const measuredSwing=clamp((read?.swing??0)*.055,-.27,.25)
      const targetAngle = phase==='backswing' ? -1.04+measuredSwing : forward ?
        .11+clamp((read?.forward??4)*.025+measuredSwing,-.06,.53) : -.55
      swing += (targetAngle-swing)*-Math.expm1(-dt*13)
      crouch += ((forward?.43:.15)-crouch)*dt*11
      lean += ((forward?.49:.10)-lean)*dt*11
      const step=Math.floor((avatarStart-bodyZ)/.43)
      if (step>lastStep) { sound('step',.31+step*.10); lastStep=step }
    } else if (phase==='rolling') {
      bodyZ=releaseZ-.18*smooth(age/.27)
      swing=releaseSwing+(1.54-releaseSwing)*smooth(age/.39)-1.0*smooth((age-.42)/.76)
      crouch=.43*(1-smooth(age/.78))
      lean=.52*(1-smooth(age/.83))
    }
    if (ready() && !gripping()) lastStep=-1
  }

  function routeDeadBall() {
    ball?.collider(0).setCollisionGroups(deadBallCollisionGroups)
  }

  function updatePhysics() {
    if (!ball) return
    trajectoryClock+=dt
    const before = ball.translation()
    if (!gutter && before.z>headPin+.19 && Math.abs(before.x)>halfWidth+.014) {
      gutter=true
      // The channel remains collidable. A ball declared dead cannot hit pins.
      routeDeadBall()
      status=text('Canal','Gutter ball')
    }
    const contact = gutter ? {friction:0,slip:0} : rollOnLane(ball)
    friction=contact.friction
    slip=contact.slip
    world.step(events)
    const ballCollider=ball.collider(0).handle
    events.drainCollisionEvents((a,b,began)=>{
      if (!began) return
      const ballContact=a===ballCollider||b===ballCollider
      const aPin=pinHandles.has(a), bPin=pinHandles.has(b)
      const force=ballContact?Math.hypot(ball!.linvel().z,ball!.linvel().y)/10:Math.min(1,.24+pinEnergy/18)
      if (ballContact&&(aPin||bPin)) { contacts++; sound('ballPin',force) }
      else if (aPin&&bPin) { contacts++; sound('pinPin',force) }
      else if (ballContact&&(surfaceHandles.has(a)||surfaceHandles.has(b))) sound('land',Math.abs(ball!.linvel().y)*.38+.19)
      else if (phase==='deck'&&(aPin||bPin)&&pinEnergy>.45) sound('pinFloor',force)
    })
    if (phase==='rolling' && (gutter || foul || before.z<headPin+.18 || trajectoryClock>5.8)) phaseTo('deck')
    if (phase!=='deck') return
    deckAge+=dt
    pinEnergy=0
    for(const {body} of pins) {
      const v=body.linvel(), w=body.angvel()
      pinEnergy += .5*body.mass()*(v.x*v.x+v.y*v.y+v.z*v.z) + .008*(w.x*w.x+w.y*w.y+w.z*w.z)
    }
    peakPinEnergy=Math.max(peakPinEnergy,pinEnergy)
    quiet = pinEnergy<.27 ? quiet+dt : 0
    if (gutter&&deckAge>.55 || foul&&deckAge>.65 || deckAge>1.07&&quiet>.40 || deckAge>2.48) finishDelivery()
  }

  function tick() {
    clock+=dt
    age+=dt
    animate()
    if (gripping() && Math.floor(clock*60)!==Math.floor((clock-dt)*60)) {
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
      else { phaseTo('reset'); sound('machine',.58) }
    } else if (phase==='reset' && age>.75) beginTurn()
  }

  function localArm() {return bowlingArm(aim[active].hand,swing,crouch,ready()?phone:undefined)}
  function handInWorld() {
    const hand=localArm().center
    const offset=aim[active].hand==='right'?-.386:.386
    return {x: position*sx+offset + hand.x*Math.cos(Math.PI-heading)+hand.z*Math.sin(Math.PI-heading),
      y:hand.y,z:bodyZ+hand.z*Math.cos(Math.PI-heading)-hand.x*Math.sin(Math.PI-heading)}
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
      const visiblePins = phase==='reset' && age>.45 ? (newRack||changeTurn ? [] : pins.filter(p=>!fallen.has(p.id))) : pins
      const entities: Entity[] = visiblePins.map(({id,body}) => {
        const q=body.rotation(), p=body.translation()
        const up = clamp(1-2*(q.x*q.x+q.z*q.z),-1,1)
        return {id,kind:'pin',x:p.x*sx,y:p.y*sy,z:p.z,tilt:Math.acos(up),rotation:q}
      })
      const score = cards.map((c,i)=>training ? practiceScore[i] : c.total)
      const best = score.indexOf(Math.max(...score))
      const winner = score.filter(n=>n===score[best]).length===1?best:undefined
      const subject = phase==='finished' ? Math.max(0,config.players.findIndex(p=>p.id==='local')) : active
      const current = players[subject]
      const crouching = phase==='result' || phase==='finished' ? 0 : crouch
      const reaction = phase==='finished' ? winner===subject?'tennis-victory':winner===undefined?'ready':'tennis-defeat' :
        phase==='result' ? knocked>=8?'pointWon':knocked<3?'pointLost':'surprise':'concentrated'
      entities.push({id:'bowler'+subject,kind:'player',color:current.color,avatar:current.avatar,faceKey:current.id,
        x:(phase==='finished'?aim[subject].offset:position)*sx+(aim[subject].hand==='right'?-.386:.386),
        y:0,z:phase==='finished'?avatarStart:bodyZ,yaw:Math.PI-heading,
        action:phase==='finished'?reaction:phase==='result'?'bowl-'+(knocked>=8?'celebrate':knocked<3?'reset':'watch'):phase,
        expression:reaction==='tennis-victory'||reaction==='pointWon'?'happy':reaction==='tennis-defeat'||reaction==='pointLost'?'frustrated':
          reaction==='surprise'?'surprised':'focus',crouch:crouching,bowlingLean:phase==='result' ? 0 : lean,
        arm:bowlingArm(aim[subject].hand,swing,crouching,ready()?phone:undefined)})
      const pos=ball?.translation()
      const hand=handInWorld()
      if((pos || ready()) && phase!=='finished') entities.push({id:'ball',kind:'ball',x:pos ? pos.x*sx : hand.x,
        y:pos?pos.y*sy:hand.y,z:pos?pos.z:hand.z,color:current.color,rotation:ball?.rotation()})
      const card = cards[active], count = card.frames.length, roll = card.frames[count-1].length+1
      return {
        entities,view:ready()?'approach':phase==='rolling'?'flight':'deck',activePlayer:active,status,event,finished:phase==='finished',winner:phase==='finished'?winner:undefined,
        scores:players.map((p,i)=>({label:p.name,value:String(score[i])})),
        hint:training?text('Práctica · '+Math.min(practiceThrows[active]+1,5)+'/5','Practice · '+Math.min(practiceThrows[active]+1,5)+'/5'):
          text('Cuadro '+count+'/10 · '+(ready()?'Lanzamiento '+roll:current.name),'Frame '+count+'/10 · '+(ready()?'Ball '+roll:current.name)),
        bowling:{
          phase,player:players[active].name,cpu:isCpu(),turn,inPlay:!['aim','result','reset','finished'].includes(phase),knocked,call,setter:phase==='reset'?Math.sin(Math.PI*clamp(age/.75,0,1)):0,
          rollSpeed:phase==='rolling' ? Math.hypot(ball?.linvel().z??0,ball?.linvel().x??0) : 0,
          guide:phase==='aim'?{from:{x:aim[active].offset*sx,y:.018,z:release},
            to:{x:(aim[active].offset+Math.tan(aim[active].yaw)*guideLength)*sx,y:.018,z:release-guideLength}}:undefined,
          players:players.map((p,i)=>({name:p.name,color:p.color,frames:(training ? practicePins[i].map(pins=>[pins]) : cards[i].frames).map((f,index)=>bowlingSymbols(f,index,fouls[i])),
            cumulative:training ? practicePins[i].map((_,index)=>practicePins[i].slice(0,index+1).reduce((a,b)=>a+b,0)) : cards[i].cumulative(),
            total:score[i]})),
          debug:diagnostics?{phone,offset:aim[active].offset,yaw:aim[active].yaw,hand,trail:[...trail],releaseAt,launch,velocity:ball?.linvel()??zero,
            angular:ball?.angvel()??zero,friction,slip,contacts,pinEnergy:peakPinEnergy}:undefined,
        },
      }
    },
    dispose() { if (!disposed) { events.free(); world.free(); disposed=true } }
  }
}
