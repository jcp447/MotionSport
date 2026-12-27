import type { Action, SportId } from '../core/types'

export type Vec = { x: number; y: number; z: number }
export type Hand = 'left' | 'right'
export type Angles = { beta: number; gamma: number; alpha: number | null }
export interface MotionSample {
  t: number // Monotonic milliseconds, independent of the sensor's reported interval.
  linear: Vec | null
  gravity: Vec | null // Acceleration including gravity, in m/s².
  rotation: Vec | null // Rotation rates about device x, y and z, in degrees per second.
  orientation: Angles | null
  screenAngle: number
}
export interface Telemetry {
  acceleration: number
  rotation: number
  tilt: number
  hz: number
  progress: number
  ready: boolean
  speed: number // Short-window estimate, never an absolute position.
}
const zero = (): Vec => ({ x: 0, y: 0, z: 0 })
const length = (v: Vec) => Math.hypot(v.x, v.y, v.z)
const scale = (v: Vec, k: number): Vec => ({ x: v.x * k, y: v.y * k, z: v.z * k })
const minus = (a: Vec, b: Vec): Vec => ({ x: a.x - b.x, y: a.y - b.y, z: a.z - b.z })
const mix = (a: Vec, b: Vec, k: number): Vec => ({ x: a.x + (b.x - a.x) * k, y: a.y + (b.y - a.y) * k, z: a.z + (b.z - a.z) * k })
const clamp = (n: number, min: number, max: number) => Math.max(min, Math.min(n, max))
const radians = (n: number) => n * Math.PI / 180
const degreesFrom = (a: number, neutral: number) => ((a - neutral + 540) % 360) - 180

function screenAxes(v: Vec, degrees: number): Vec {
  const rad = radians(degrees)
  return { x: v.x * Math.cos(rad) + v.y * Math.sin(rad), y: v.y * Math.cos(rad) - v.x * Math.sin(rad), z: v.z }
}

interface Stroke {
  start: number
  peak: number
  peakAt: number
  accel: Vec
  rotation: Vec
  tilt: number
  speed: number
  peakSpeed: number
  samples: number
}

function classify(sport: SportId, v: Vec, rotation: Vec, sign: number): string {
  const up = v.y > Math.max(2.4, Math.abs(v.x) * 1.15, Math.abs(v.z) * .85)
  const down = -v.y > Math.max(2.4, Math.abs(v.x) * 1.15, Math.abs(v.z) * .85)
  const backhand = (Math.abs(v.x) > 1.7 ? v.x : rotation.z / 25) * sign < 0
  switch (sport) {
    case 'tennis': return up ? 'serve' : backhand ? 'backhand' : 'forehand'
    case 'bowling': return 'roll'
    case 'golf': return 'swing'
    case 'sword': return 'slash'
    case 'boxing': {
      const angular = length(rotation)
      if (length(v) < 3.9 && angular > 115) {
        if (Math.abs(rotation.y) > Math.abs(rotation.x) * 1.5 && Math.abs(rotation.y) > Math.abs(rotation.z) * 1.5) return 'dodge'
        if (Math.abs(rotation.x) > Math.abs(rotation.y) * 1.75 && Math.abs(rotation.x) > Math.abs(rotation.z) * 1.75) return 'block'
      }
      return up ? 'uppercut' : Math.abs(v.x) > Math.abs(v.z) * 1.25 && Math.abs(v.x) > 3 ? 'hook' : 'jab'
    }
    case 'baseball': return down ? 'pitch' : 'swing'
    case 'pingpong': return backhand ? 'backhand' : 'forehand'
    case 'badminton': return down ? 'smash' : up ? 'clear' : 'drop'
    case 'volleyball': return down ? 'spike' : up ? 'set' : 'receive'
  }
}

export const emptyTelemetry = (): Telemetry => ({ acceleration: 0, rotation: 0, tilt: 0, hz: 0, progress: 0, ready: false, speed: 0 })

/** A short, gated impulse recognizer. All filter constants are expressed in seconds. */
export class GestureEngine {
  hand: Hand = 'right'
  sensitivity = 1
  sport: SportId = 'tennis'
  override: string | null = null
  readonly telemetry = emptyTelemetry()
  private baseGravity: Vec | null = null
  private neutral: Angles | null = null
  private filtered = zero()
  private previous: number | null = null
  private stillTime = 0
  private quietCount = 0
  private noise = .18
  private cooldown = 0
  private armed = true
  private stroke: Stroke | null = null
  private bowlingHeld = false
  private lastBowlingStroke: Stroke | null = null

  calibrate() {
    Object.assign(this.telemetry, emptyTelemetry())
    this.baseGravity = null
    this.neutral = null
    this.stillTime = 0
    this.quietCount = 0
    this.noise = .18
    this.resetWindow()
  }

  resetWindow() {
    this.filtered = zero()
    this.previous = null
    this.stroke = null
    this.armed = true
    this.cooldown = 0
    this.bowlingHeld = false
    this.lastBowlingStroke = null
  }

  armBowling() {
    this.resetWindow()
    this.bowlingHeld = this.sport === 'bowling' && this.telemetry.ready
    return this.bowlingHeld
  }

  releaseBowling(now: number): Action | null {
    if (!this.bowlingHeld) return null
    const threshold = this.threshold()
    const samples = [this.stroke, this.lastBowlingStroke].filter((stroke): stroke is Stroke =>
      stroke !== null && now - stroke.peakAt >= 0 && now - stroke.peakAt <= 250 && stroke.accel.z > 1.6 &&
      stroke.samples >= 3 && (stroke.peak >= threshold * 1.32 || stroke.peakSpeed >= .38))
    const stroke = samples.reduce<Stroke | null>((best, sample) => !best || sample.peakAt > best.peakAt ? sample : best, null)
    this.resetWindow()
    if (!stroke) return null
    const action = this.toAction(stroke)
    // Letting go well after the acceleration peak yields a slower delivery.
    const delay = Math.max(0, now - stroke.peakAt - 85)
    return { ...action, power: action.power * (1 - delay / 800) }
  }

  private threshold() {
    return Math.max(3.1, 2.2 + 3.2 * this.noise) / clamp(this.sensitivity, .6, 1.6)
  }

  ingest(s: MotionSample): Action | null {
    if (!Number.isFinite(s.t) || (!s.linear && !s.gravity && !s.rotation)) return null
    const elapsed = this.previous === null ? 0 : (s.t - this.previous) / 1000
    if (elapsed < 0) return null
    this.previous = s.t
    if (elapsed > .22) {
      this.stroke = null
      this.filtered = zero()
      this.stillTime = 0
      this.quietCount = 0
      this.cooldown = s.t + 200
    }
    const dt = clamp(elapsed, .004, .09)
    if (s.gravity && !this.baseGravity) this.baseGravity = { ...s.gravity }
    const linear = s.linear ?? (s.gravity && this.baseGravity ? minus(s.gravity, this.baseGravity) : zero())
    const rotation = screenAxes(s.rotation ?? zero(), s.screenAngle)
    const raw = screenAxes(linear, s.screenAngle)
    const rawSize = length(raw)
    const gyro = length(rotation)
    if (s.gravity && this.baseGravity) {
      const rate = this.telemetry.ready && (rawSize > 2.4 || this.stroke) ? .15 : 2.4
      this.baseGravity = mix(this.baseGravity, s.gravity, 1 - Math.exp(-dt * rate))
    }
    this.filtered = mix(this.filtered, raw, 1 - Math.exp(-dt / .030))
    const accel = length(this.filtered)
    const m = this.telemetry
    m.acceleration = accel
    m.rotation = gyro
    if (elapsed > 0 && elapsed <= .22) m.hz = m.hz === 0 ? 1 / elapsed : m.hz + (1 / elapsed - m.hz) * (1 - Math.exp(-dt * 2))
    if (!m.ready) {
      if (rawSize > 1.9 || gyro > 18) {
        this.stillTime = 0
        this.quietCount = 0
      } else {
        this.stillTime += dt
        this.quietCount++
        this.noise += (Math.min(accel, 1.5) - this.noise) * .08
        if (s.orientation) this.neutral = { ...s.orientation }
      }
      m.progress = Math.min(1, this.stillTime / .75, this.quietCount / 8)
      m.ready = m.progress >= 1
      if (m.ready) this.cooldown = s.t + 120
      return null
    }
    if (s.orientation && !this.neutral) this.neutral = { ...s.orientation }
    if (s.orientation && this.neutral) {
      const tilt = screenAxes({ x: degreesFrom(s.orientation.gamma, this.neutral.gamma), y: degreesFrom(s.orientation.beta, this.neutral.beta), z: 0 }, s.screenAngle)
      m.tilt = clamp(tilt.x, -90, 90)
    }
    const threshold = this.threshold()
    const intensity = Math.max(accel, gyro / 27)
    if (!this.stroke) {
      m.speed = 0
      if (intensity < threshold * .7) this.armed = true
      if (!this.armed || s.t < this.cooldown || intensity < threshold) return null
      this.stroke = { start: s.t, peak: 0, peakAt: s.t, accel: zero(), rotation: zero(), tilt: 0, speed: 0, peakSpeed: 0, samples: 0 }
    }
    const stroke = this.stroke
    stroke.samples++
    stroke.speed = stroke.speed * Math.exp(-dt * 3) + accel * dt
    stroke.peakSpeed = Math.max(stroke.peakSpeed, stroke.speed)
    m.speed = stroke.speed
    if (intensity >= stroke.peak) {
      stroke.peak = intensity
      stroke.peakAt = s.t
      stroke.accel = { ...this.filtered }
      stroke.rotation = rotation
      stroke.tilt = m.tilt
    }
    const age = s.t - stroke.start
    const immediateStrike = this.sport === 'tennis' || this.sport === 'pingpong' || this.sport === 'baseball' || this.sport === 'boxing'
    const contact = immediateStrike && age >= 42 && stroke.samples >= 3 && stroke.peak >= threshold * 1.8
      && (intensity < stroke.peak * .83 || age >= 100)
    if (!contact && age < 480 && (age < 40 || intensity > Math.max(stroke.peak * .5, threshold * .7))) return null
    this.stroke = null
    this.armed = intensity < threshold * .7
    this.cooldown = s.t + 230
    if (stroke.samples < 3 || (stroke.peak < threshold * 1.32 && stroke.peakSpeed < .38)) return null
    if (this.bowlingHeld) this.lastBowlingStroke = stroke
    return this.toAction(stroke)
  }

  private toAction(stroke: Stroke): Action {
    const sensitivity = clamp(this.sensitivity, .6, 1.6)
    const sign = this.hand === 'left' ? -1 : 1
    const direction = stroke.accel.x / Math.max(5, length(stroke.accel))
    const kind = this.override ?? classify(this.sport, stroke.accel, stroke.rotation, sign)
    return {
      kind,
      power: clamp(.10 + (stroke.peak / 30 + stroke.peakSpeed * .22) * sensitivity, .12, 1),
      aim: kind === 'dodge' ? Math.sign(stroke.rotation.y || stroke.tilt || 1) * sign : clamp((direction * .6 + stroke.tilt / 48) * sign, -1, 1),
      spin: clamp(stroke.rotation.z / 310 * sign, -1, 1)
    }
  }
}

function vector(x: unknown, y: unknown, z: unknown): Vec | null {
  const values = [x, y, z]
  if (!values.some(v => typeof v === 'number' && Number.isFinite(v))) return null
  const safe = (v: unknown) => typeof v === 'number' && Number.isFinite(v) ? clamp(v, -4000, 4000) : 0
  return { x: safe(x), y: safe(y), z: safe(z) }
}

export function readMotion(event: DeviceMotionEvent, orientation: Angles | null, angle: number, t: number, physicalAxes = false): MotionSample {
  const a = event.acceleration
  const g = event.accelerationIncludingGravity
  const r = event.rotationRate
  // DeviceMotion alpha/beta/gamma are device X/Y/Z. Existing discrete classifiers
  // were tuned to the older gesture channel ordering and keep their inputs.
  const rotation = physicalAxes ? vector(r?.alpha, r?.beta, r?.gamma) : vector(r?.beta, r?.gamma, r?.alpha)
  return { t, orientation, screenAngle: angle, linear: vector(a?.x, a?.y, a?.z), gravity: vector(g?.x, g?.y, g?.z), rotation }
}

type PermissionAPI = { requestPermission?: () => Promise<string> } | undefined
const request = (api: PermissionAPI) => {
  try {
    return api?.requestPermission ? api.requestPermission.call(api).then(value => value === 'granted').catch(() => false) : Promise.resolve(!!api)
  } catch {
    return Promise.resolve(false)
  }
}

/** Invoke both iOS prompts in the original button event, before the first await. */
export function sensorPermissions(): Promise<[boolean, boolean]> {
  return Promise.all([
    request(window.DeviceMotionEvent as PermissionAPI),
    request(window.DeviceOrientationEvent as PermissionAPI)
  ])
}
