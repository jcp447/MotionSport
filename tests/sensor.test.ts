import { describe, expect, it, vi } from 'vitest'
import type { Action } from '../src/core/types'
import { GestureEngine, readMotion, sensorPermissions, type MotionSample, type Vec } from '../src/controller/sensors'

const still = { x: 0, y: 0, z: 0 }
const gravity = { x: 0, y: 9.81, z: 0 }
class Trace {
  engine = new GestureEngine()
  t = 0
  hz = 60
  angle = 0
  tilt = 0
  actions: Action[] = []
  send(n: number, linear: Vec | null = still, rotation: Vec | null = still, g: Vec | null = gravity) {
    for (let i = 0; i < n; i++) {
      this.t += 1000 / this.hz
      const value = this.engine.ingest({
        t: this.t, linear, rotation, gravity: g, screenAngle: this.angle,
        orientation: { alpha: null, gamma: this.tilt, beta: 0 }
      })
      if (value) this.actions.push(value)
    }
  }
  calibrate() { this.send(Math.ceil(1.1 * this.hz)) }
  swing(x = 10, gyro = 100) {
    this.send(Math.round(.14 * this.hz), { x, y: 0, z: 0 }, { ...still, z: gyro })
    this.send(Math.round(.5 * this.hz))
  }
}

describe('motion recognizer with synthetic sensor traces', () => {
  it('requires quiet samples and rejects movement during calibration', () => {
    const trace = new Trace()
    trace.send(200, { x: 7, y: 0, z: 0 })
    expect(trace.engine.telemetry.ready).toBe(false)
    expect(trace.actions).toEqual([])
    trace.calibrate()
    expect(trace.engine.telemetry.ready).toBe(true)
    expect(trace.engine.telemetry.hz).toBeCloseTo(60)
  })
  it('detects an isolated stroke and rejects background jitter', () => {
    const trace = new Trace()
    trace.calibrate()
    for (let i = 0; i < 80; i++) trace.send(1, { x: .23 * Math.cos(i), y: .14 * Math.sin(i), z: .08 })
    expect(trace.actions).toEqual([])
    trace.swing()
    expect(trace.actions).toHaveLength(1)
    expect(trace.actions[0]).toMatchObject({ kind: 'forehand' })
  })
  it('reports a decisive tennis stroke before follow-through ends, exactly once', () => {
    const trace = new Trace()
    trace.calibrate()
    trace.send(8, { x: 16, y: 0, z: 0 }, { ...still, z: 160 })
    expect(trace.actions).toHaveLength(1)
    trace.send(10, { x: 11, y: 0, z: 0 }, { ...still, z: 100 })
    trace.send(30)
    expect(trace.actions).toHaveLength(1)
  })
  it('measures intensity, spin and direction and respects left handed play', () => {
    const trace = new Trace()
    trace.calibrate()
    trace.swing(6, 40)
    trace.swing(18, 185)
    trace.engine.hand = 'left'
    trace.swing(18, 185)
    const [soft, hard, left] = trace.actions
    expect(hard.power).toBeGreaterThan(soft.power)
    expect(hard.spin).toBeGreaterThan(soft.spin)
    expect(left.kind).toBe('backhand')
    expect(left.aim).toBeCloseTo(-hard.aim, 2)
    expect(left.spin).toBeCloseTo(-hard.spin, 2)
  })
  it('changes strength with sensitivity and recognizes a selected action', () => {
    const trace = new Trace()
    trace.calibrate()
    trace.engine.sport = 'golf'
    trace.engine.sensitivity = .7
    trace.swing(7)
    trace.engine.override = 'putt'
    trace.engine.sensitivity = 1.4
    trace.swing(7)
    expect(trace.actions[0].kind).toBe('swing')
    expect(trace.actions[1].kind).toBe('putt')
    expect(trace.actions[1].power).toBeGreaterThan(trace.actions[0].power)
  })
  it('keeps strength comparable between 30 Hz and 100 Hz sensors', () => {
    const powers = [30, 60, 100].map(hz => {
      const trace = new Trace()
      trace.hz = hz
      trace.calibrate()
      trace.swing()
      expect(trace.actions).toHaveLength(1)
      return trace.actions[0].power
    })
    expect(Math.max(...powers) - Math.min(...powers)).toBeLessThan(.11)
  })
  it('removes stationary gravity and supports devices without linear acceleration', () => {
    const trace = new Trace()
    trace.send(95, null, null)
    expect(trace.engine.telemetry.ready).toBe(true)
    expect(trace.actions).toEqual([])
    trace.send(9, null, null, { x: 11, y: 9.81, z: 0 })
    trace.send(30, null, null)
    expect(trace.actions).toHaveLength(1)
  })
  it('can recognize a gyro-only stroke without inventing motion from null samples', () => {
    const trace = new Trace()
    trace.send(80, null, null, null)
    expect(trace.engine.telemetry.progress).toBe(0)
    trace.send(80, null, still, null)
    trace.send(9, null, { x: 0, y: 0, z: 260 }, null)
    trace.send(30, null, still, null)
    expect(trace.actions).toHaveLength(1)
    expect(trace.actions[0].spin).toBeGreaterThan(.8)
  })
  it('normalizes screen orientation and direction relative to calibration', () => {
    const trace = new Trace()
    trace.angle = 90
    trace.tilt = 20
    trace.calibrate()
    trace.send(10, { x: 0, y: -11, z: 0 })
    trace.send(30)
    expect(trace.actions[0].aim).toBeLessThan(-.5)
    expect(trace.actions[0].kind).toBe('backhand')
    trace.engine.calibrate()
    expect(trace.engine.telemetry.ready).toBe(false)
    trace.angle = 0
    trace.calibrate()
    trace.send(10)
    expect(trace.engine.telemetry.tilt).toBe(0)
    trace.tilt = 50
    trace.send(3)
    expect(trace.engine.telemetry.tilt).toBe(30)
  })
  it('drops incomplete strokes after a suspended tab resumes', () => {
    const trace = new Trace()
    trace.calibrate()
    trace.send(4, { x: 12, y: 0, z: 0 })
    trace.t += 3000
    trace.send(40)
    expect(trace.actions).toEqual([])
  })
  it('requires release before another action following a sustained signal', () => {
    const trace = new Trace()
    trace.calibrate()
    trace.send(180, { x: 12, y: 0, z: 0 })
    expect(trace.actions).toHaveLength(1)
    trace.send(42)
    trace.swing()
    expect(trace.actions).toHaveLength(2)
  })
  it('sanitizes nonfinite, absent and extreme device readings', () => {
    const sample = readMotion({ acceleration: { x: NaN, y: Infinity, z: null }, accelerationIncludingGravity: null,
      rotationRate: { beta: 5000, gamma: null, alpha: -50 }
    } as unknown as DeviceMotionEvent, null, 0, 100)
    expect(sample.linear).toBeNull()
    expect(sample.gravity).toBeNull()
    expect(sample.rotation).toEqual({ x: 4000, y: 0, z: -50 })
    expect(new GestureEngine().ingest({ ...sample, t: NaN } as MotionSample)).toBeNull()
  })
  it('requests both iOS permissions in the original event, tolerating one denial', async () => {
    const motion = vi.fn(() => Promise.resolve('granted'))
    const orientation = vi.fn(() => Promise.reject(new Error('denied')))
    vi.stubGlobal('window', { DeviceMotionEvent: { requestPermission: motion }, DeviceOrientationEvent: { requestPermission: orientation } })
    try {
      const result = sensorPermissions()
      expect(motion).toHaveBeenCalledOnce()
      expect(orientation).toHaveBeenCalledOnce()
      await expect(result).resolves.toEqual([true, false])
    } finally { vi.unstubAllGlobals() }
  })
})

describe('held bowling release', () => {
  function arm() {
    const trace = new Trace()
    trace.engine.sport = 'bowling'
    expect(trace.engine.armBowling()).toBe(false)
    trace.calibrate()
    expect(trace.engine.armBowling()).toBe(true)
    return trace
  }
  it('uses the swing at the instant of release and consumes the grip', () => {
    const trace = arm()
    trace.send(8, { x: 2, y: 0, z: 16 }, { ...still, z: 145 })
    const roll = trace.engine.releaseBowling(trace.t)
    expect(roll).toMatchObject({kind:'roll'})
    expect(roll?.power).toBeGreaterThan(.45)
    expect(roll?.spin).toBeGreaterThan(.25)
    expect(trace.engine.releaseBowling(trace.t)).toBeNull()
  })
  it('rejects a stationary release, old swing and cancelled grip', () => {
    const stationary = arm()
    stationary.send(25)
    expect(stationary.engine.releaseBowling(stationary.t)).toBeNull()

    const stale = arm()
    stale.swing(14, 110)
    expect(stale.engine.releaseBowling(stale.t)).toBeNull()

    const cancelled = arm()
    cancelled.send(8, { x: 0, y: 0, z: 16 })
    cancelled.engine.resetWindow()
    expect(cancelled.engine.releaseBowling(cancelled.t)).toBeNull()
  })
  it('reduces power when the same swing is released late', () => {
    const swing = (pauseFrames: number) => {
      const trace = arm()
      trace.send(8, { x: 0, y: 0, z: 16 })
      trace.send(pauseFrames)
      return trace.engine.releaseBowling(trace.t)
    }
    const clean = swing(4)
    const late = swing(12)
    expect(clean?.power).toBeGreaterThan(late?.power ?? 0)
    expect(late?.kind).toBe('roll')
  })
})
