import { projectTennisShadow, tennisBallPanel, tennisColors, tennisHandleTail } from '../src/render/tennisAppearance'
import { TennisLocomotion } from '../src/render/tennisLocomotion'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { Color, Euler, Material, Mesh, Quaternion, Vector3 } from 'three'
import { Athlete, sportsProp } from '../src/render/actors'
import { FlatView } from '../src/render/flat'
import type { Entity, GameFrame } from '../src/core/types'
import { solveArm, TENNIS_RACKET } from '../src/motion/arm'
import type { ArmPose } from '../src/motion/types'

function pose(hand: ArmPose['hand'], pitch: number) {
  const q = new Quaternion().setFromEuler(new Euler(pitch, .45, -.31))
  const zero = { x: 0, y: 0, z: 0 }
  return solveArm({ hand, q, omega: zero, acceleration: zero, epoch: 0, time: 12 })
}

describe('tracked tennis model', () => {
  it.each([['right', Math.PI], ['left', 0]] as const)('places the strings at the collision plane for the %s hand', (hand, yaw) => {
    const entity: Entity = { kind: 'player', id: 'p0', x: 1, y: 0, z: 8, yaw }
    const athlete = new Athlete('tennis', entity, new Material())
    const racket = athlete.getObjectByName('tracked-racket')!
    expect(racket.parent!.children).toHaveLength(2)
    const handMesh = athlete.getObjectByName('tracked-hand')!
    const fallback = athlete.getObjectByName('action-racket')!
    const worldYaw = new Quaternion().setFromAxisAngle(new Vector3(0, 1, 0), yaw)
    for (const [time, action, pitch] of [[.06, undefined, -.1], [.19, 'serve', .87], [.35, 'backhand', -.49]] as const) {
      const arm = pose(hand, pitch)
      athlete.update({ ...entity, action, arm }, 1 / 60, time, false)
      athlete.updateMatrixWorld(true)
      const center = new Vector3().copy(arm.center).applyQuaternion(worldYaw).add(entity)
      const wrist = new Vector3().copy(arm.wrist).applyQuaternion(worldYaw).add(entity)
      const axes = worldYaw.clone().multiply(new Quaternion().copy(arm.rotation))
      expect(racket.getWorldPosition(new Vector3()).distanceTo(center)).toBeLessThan(1e-8)
      expect(handMesh.getWorldPosition(new Vector3()).distanceTo(wrist)).toBeLessThan(1e-8)
      expect(racket.getWorldQuaternion(new Quaternion()).angleTo(axes)).toBeLessThan(1e-6)
      expect(fallback.visible).toBe(false)
    }
    athlete.update(entity, 1 / 60, .4, false)
    expect(fallback.visible).toBe(true)
    expect(racket.parent!.visible).toBe(false)
  })

  it.each([['right',Math.PI],['left',0]] as const)('keeps the %s-hand grip at the butt cap and on the collision plane while running',(hand,yaw)=>{
    const e: Entity = {id:'p0',kind:'player',x:0,z:9,y:0,yaw,arm:pose(hand,-.3)}
    const avatar = new Athlete('tennis',e,new Material())
    const racket = avatar.getObjectByName('tracked-racket') as Mesh
    racket.geometry.computeBoundingBox()
    expect(racket.geometry.boundingBox!.min.x).toBeCloseTo(-TENNIS_RACKET.gripToCenter-tennisHandleTail)
    avatar.update(e,1/60,0,false)
    for (let i=1;i<=35;i++) {
      e.x += .07
      avatar.update(e,1/60,i/60,false)
    }
    expect(Math.sin(avatar.rotation.y)).toBeGreaterThan(.97)
    avatar.updateMatrixWorld(true)
    const worldYaw = new Quaternion().setFromAxisAngle(new Vector3(0,1,0),yaw)
    const center = new Vector3().copy(e.arm!.center).applyQuaternion(worldYaw).add(e)
    const wrist = new Vector3().copy(e.arm!.wrist).applyQuaternion(worldYaw).add(e)
    expect(racket.getWorldPosition(new Vector3()).distanceTo(center)).toBeLessThan(1e-8)
    expect(avatar.getObjectByName('tracked-hand')!.getWorldPosition(new Vector3()).distanceTo(wrist)).toBeLessThan(1e-8)
    const racketGrip = racket.localToWorld(new Vector3(-TENNIS_RACKET.gripToCenter,0,0))
    expect(racketGrip.distanceTo(wrist)).toBeLessThan(1e-8)
  })
})

describe('tracked Canvas court', () => {
  afterEach(() => vi.unstubAllGlobals())

  it('draws the mesh outline at the solved orientation and toggles the last contact marker', () => {
    vi.stubGlobal('window', { devicePixelRatio: 1 })
    const ctx = {
      setTransform: vi.fn(), fillRect: vi.fn(), beginPath: vi.fn(), moveTo: vi.fn(),
      lineTo: vi.fn(), closePath: vi.fn(), fill: vi.fn(), stroke: vi.fn(), arc: vi.fn(), ellipse: vi.fn(),
    }
    const canvas = { width: 900, height: 600, clientWidth: 900, clientHeight: 600, getContext: () => ctx }
    const view = new FlatView(canvas as unknown as HTMLCanvasElement, 'tennis')
    const entity: Entity = { kind: 'player', id: 'p0', x: 0, y: 0, z: 8, yaw: Math.PI, arm: pose('left', 0) }
    const status = { en: '', es: '' }
    const zero = { x: 0, y: 0, z: 0 }
    const frame: GameFrame = { entities: [entity], status, hint: status, scores: [], activePlayer: 0, finished: false,
      tennis: { ballVelocity: zero, ballSpin: zero, trail: [], controllers: [], impact: { kind: 'volley', position: zero, player: 0 } } }
    view.render(frame, 0)
    const firstStrings = ctx.lineTo.mock.calls.slice(-6)
    expect(ctx.arc).not.toHaveBeenCalled()
    entity.arm = pose('left', 1)
    view.render(frame, 0, true)
    expect(ctx.lineTo.mock.calls.slice(-6)).not.toEqual(firstStrings)
    expect(ctx.arc).toHaveBeenCalledOnce()
  })
})

describe('tennis presentation', () => {
  it('projects shadows in the same direction as height increases', () => {
    const near = projectTennisShadow({ x:1, y:.145, z:7 })
    const high = projectTennisShadow({ x:1, y:3.145, z:7 })
    expect(high.x-near.x).toBeCloseTo(18/11)
    expect(high.z-near.z).toBeCloseTo(-15/11)
    expect(projectTennisShadow({x:1,y:0,z:7})).toEqual({x:1,z:7})
  })

  it('uses separate fixed colors within the ball geometry so they rotate with the world pose', () => {
    const mesh = sportsProp('tennis',{ id:'ball', kind:'ball', x:0, y:1, z:2 },new Material())
    const colors = mesh.geometry.getAttribute('color')
    const positions = mesh.geometry.getAttribute('position')
    const lime = new Color(tennisColors.lime), red = new Color(tennisColors.red)
    const observer = new Vector3(0,0,1)
    const point = new Vector3()
    const sample = () => {
      let front = 0, back = 0
      for (let i=0; i<positions.count; i++) {
        const color = new Color().fromBufferAttribute(colors,i)
        if (point.fromBufferAttribute(positions,i).applyQuaternion(mesh.quaternion).dot(observer)<.05) continue
        if (Math.abs(color.g-lime.g)<.001) front++
        if (Math.abs(color.g-red.g)<.001) back++
      }
      return [front, back]
    }
    const before = sample()
    expect(before[0]).toBeGreaterThan(before[1]+40)
    mesh.rotateY(Math.PI)
    const after = sample()
    expect(after[1]).toBeGreaterThan(after[0]+40)
    expect(tennisBallPanel(1,0,0)).toBe('red')
    expect(tennisBallPanel(0,1,0)).toBe('lime')
    expect(tennisBallPanel(-1,0,0)).toBe('red')
    expect(tennisBallPanel(0,-1,0)).toBe('lime')
    const seam = Array.from({length:positions.count},(_,i)=>i).filter(i=>
      Math.abs(colors.getY(i)-new Color(tennisColors.seam).g) < .001)
    expect(Math.max(...seam.map(i=>positions.getZ(i)))).toBeGreaterThan(.08)
    expect(Math.min(...seam.map(i=>positions.getZ(i)))).toBeLessThan(-.08)
  })

  it.each([0,Math.PI])('keeps a support foot fixed through a lateral run, reversal and stop (%s)', yaw => {
    const gait = new TennisLocomotion()
    const e: Entity = {id:'p0',kind:'player',yaw,x:0,y:0,z:8}
    const dt = 1/60
    gait.update(e,dt)
    let steps = 0
    for (let i=0; i<95; i++) {
      const previous = gait.feet.map(f => ({x:f.x,z:f.z,lift:f.lift}))
      if (i<30) e.x+=.075
      else if (i<58) e.x-=.081
      gait.update(e,dt)
      expect(gait.feet.some((foot,index) => foot.x===previous[index].x && foot.z===previous[index].z)).toBe(true)
      if (gait.feet.some(f => f.lift>.03)) steps++
    }
    expect(steps).toBeGreaterThan(30)
    expect(gait.feet.every(f => f.lift<1e-6)).toBe(true)
    expect(Math.abs(gait.lateral)).toBeLessThan(.02)
  })
})
