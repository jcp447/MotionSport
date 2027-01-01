import { BoxingGrip } from '../motion/boxingGrip'
import { BowlingSwing } from '../motion/bowlingSwing'
import { stringsToPhone } from '../motion/grip'
import { Quaternion } from 'three/src/math/Quaternion.js'
import { useCallback, useEffect, useRef, useState } from 'react'
import type { Action, SportId } from '../core/types'
import { GripFusion, type ImuReading } from '../motion/fusion'
import type { MotionPose } from '../motion/types'
import { emptyTelemetry, GestureEngine, readMotion, sensorPermissions, type Angles, type Hand, type Telemetry } from './sensors'

type Access = 'off' | 'pending' | 'listening' | 'unavailable' | 'denied' | 'silent'

function screenDegrees() {
  const legacy = (window as Window & { orientation?: number }).orientation
  return window.screen.orientation?.angle ?? legacy ?? 0
}

function sampleTime(event: Event) {
  const now = performance.now()
  // Safari versions can report a Unix timestamp instead of DOMHighResTimeStamp.
  const stamp = event.timeStamp > 1e12 ? event.timeStamp - performance.timeOrigin : event.timeStamp
  return Number.isFinite(stamp) && stamp > 0 && stamp <= now + 2 ? stamp : now
}

interface Tracking {
  enabled: boolean
  onPose: (sample: MotionPose) => void
  onEnd: () => void
}

export function useGestures(sport: SportId, hand: Hand, sensitivity: number, override: string | null, onAction: (action: Action) => void, tracking: Tracking) {
  const [engine] = useState(() => new GestureEngine())
  const [bowlingSwing] = useState(() => new BowlingSwing())
  const bowlingHeld = useRef(false)
  const [fusion] = useState(() => new GripFusion(true))
  const [boxingGrip] = useState(() => new BoxingGrip())
  const [access, setAccess] = useState<Access>('off')
  const [telemetry, setTelemetry] = useState(emptyTelemetry)
  const recording=useRef<unknown[]>([])
  const [logging,setLogging]=useState(false)
  const capture=useRef(false)
  const toggleLog=()=>{
    if(!capture.current) recording.current=[]
    else {
      const url=URL.createObjectURL(new Blob([JSON.stringify({sport,hand,samples:recording.current})],{type:'application/json'}))
      const link=document.createElement('a')
      link.href=url
      link.download='motion-'+sport+'.json'
      link.click()
      setTimeout(()=>URL.revokeObjectURL(url),2000)
    }
    capture.current=!capture.current
    setLogging(capture.current)
  }
  const [pose, setPose] = useState<MotionPose | null>(null)
  const [source, setSource] = useState<GripFusion['source']>('missing')
  const [points, setPoints] = useState<number[]>([])
  const [active, setActive] = useState(false)
  const [hasOrientation, setHasOrientation] = useState(false)
  const callbacks = useRef({ onAction, tracking })
  const live = useRef(true)
  const pendingRequest = useRef(0)
  const motorUntil = useRef(-Infinity)
  const protectImpact = useCallback((pulse:number) => {
    motorUntil.current=performance.now()+pulse+24
  }, [])
  useEffect(() => {
    live.current = true
    return () => { live.current = false; pendingRequest.current++ }
  }, [])
  useEffect(() => { callbacks.current = { onAction, tracking } }, [onAction, tracking])
  useEffect(() => {
    engine.sport = sport
    engine.hand = hand
    engine.sensitivity = sensitivity
    engine.override = override
    engine.resetWindow()
  }, [engine, sport, hand, sensitivity, override])

  const calibrate = useCallback(() => {
    callbacks.current.tracking.onEnd()
    fusion.recenter()
    engine.calibrate()
    bowlingHeld.current = false
    bowlingSwing.reset()
    setPose(null)
    setSource('missing')
    setTelemetry({ ...engine.telemetry })
    setPoints([])
  }, [engine, fusion, bowlingSwing])

  const start = useCallback(async () => {
    if (!window.isSecureContext || (!window.DeviceMotionEvent && !(tracking.enabled && window.DeviceOrientationEvent))) {
      setAccess('unavailable')
      return
    }
    const token = ++pendingRequest.current
    setAccess('pending')
    const [motion, orientation] = await sensorPermissions()
    if (!live.current || token !== pendingRequest.current) return
    if (!motion && !(tracking.enabled && orientation)) {
      setAccess('denied')
      return
    }
    calibrate()
    setAccess('listening')
    setHasOrientation(orientation)
    setActive(true)
  }, [tracking.enabled, calibrate])

  const stop = useCallback(() => {
    pendingRequest.current++
    setActive(false)
    setAccess('off')
    calibrate()
  }, [calibrate])

  useEffect(() => {
    if (!active) return
    if (tracking.enabled) calibrate()
    let angles: Angles | null = null
    let angleTime = -Infinity
    let lastDisplay = -Infinity
    let lastSample = performance.now()
    let lastMotion = -Infinity
    function display(t: number, metric: Telemetry) {
      lastDisplay = t
      setAccess('listening')
      setTelemetry({ ...metric })
      setPoints(prev => [...prev.slice(-29), Math.max(metric.acceleration, metric.rotation / 27)])
    }
    function track(reading: ImuReading) {
      const wasReady = fusion.ready
      const pose = fusion.update(reading, hand)
      // The short motor settling period can contaminate low-amplitude IMU
      // readings. Keep sending the quaternion and preserve deliberate swings.
      const next = pose && reading.t<=motorUntil.current ? {
        ...pose,
        acceleration:Math.hypot(pose.acceleration.x,pose.acceleration.y,pose.acceleration.z)<7
          ? {x:0,y:0,z:0} : pose.acceleration,
        omega:Math.hypot(pose.omega.x,pose.omega.y,pose.omega.z)<2.4 ? {x:0,y:0,z:0} : pose.omega,
      } : pose
      if(capture.current && recording.current.length<3600)
        recording.current.push({raw:reading,scale:fusion.basis.scale,normalized:next,hz:fusion.hz,ageMs:performance.now()-reading.t})
      if (next && bowlingHeld.current && sport==='bowling') bowlingSwing.update(next)
      if (next) callbacks.current.tracking.onPose(sport==='boxing'?boxingGrip.read(next):next)
      else if (wasReady && !fusion.ready) callbacks.current.tracking.onEnd()
      if (sport==='bowling' && !next) return
      if (reading.t - lastDisplay < 100) return
      setPose(next)
      setSource(fusion.source)
      const metric = emptyTelemetry()
      metric.hz = fusion.hz
      // A repeated timestamp may discard one reading without invalidating the IMU reference.
      metric.ready = fusion.ready
      metric.progress = fusion.progress
      if (next) {
        const {q, acceleration: a, omega} = next
        metric.rotation = Math.hypot(omega.x, omega.y, omega.z) * 180 / Math.PI
        metric.acceleration = Math.hypot(a.x, a.y, a.z)
        // Inclination of the phone's screen relative to its neutral plane.
        const device = new Quaternion().copy(q).multiply(stringsToPhone(hand).invert())
        metric.tilt = Math.acos(Math.max(-1, Math.min(1, 2 * (device.y * device.z - device.w * device.x)))) * 180 / Math.PI
      }
      display(reading.t, metric)
    }
    const orientation = (event: DeviceOrientationEvent) => {
      if (document.hidden || typeof event.beta !== 'number' || typeof event.gamma !== 'number' ||
          !Number.isFinite(event.beta) || !Number.isFinite(event.gamma)) return
      angleTime = sampleTime(event)
      if (performance.now() - angleTime > 150) return
      angles = { alpha: event.alpha, beta: event.beta, gamma: event.gamma }
      if (tracking.enabled && angleTime - lastMotion > 100) {
        lastSample = angleTime
        track({ t: angleTime, rotation: null, linear: null, gravity: null, orientation: angles, orientationTime: angleTime })
      }
    }
    const motion = (event: DeviceMotionEvent) => {
      if (document.hidden) return
      const t = sampleTime(event)
      if (performance.now() - t > 150) return
      const sample = readMotion(event, angles, screenDegrees(), t, tracking.enabled)
      if (!sample.linear && !sample.gravity && !sample.rotation) return
      lastSample = lastMotion = t
      if (tracking.enabled) {
        if (sport==='bowling' && !fusion.ready) {
          engine.ingest(fusion.basis.read(readMotion(event,angles,screenDegrees(),t),true))
          if (t-lastDisplay>=100) display(t,engine.telemetry)
        }
        track({ ...sample, orientationTime: angleTime })
      } else {
        const action = engine.ingest(sample)
        if (action) callbacks.current.onAction(action)
        if (t - lastDisplay >= 100) display(t, engine.telemetry)
      }
    }
    const reset = () => {
      angles = null
      angleTime = lastMotion = -Infinity
      engine.resetWindow()
      bowlingHeld.current = false
      bowlingSwing.reset()
      lastSample = performance.now()
      if (tracking.enabled) calibrate()
    }
    const angleChange = () => { if (!tracking.enabled) { reset(); calibrate() } }
    const timer = window.setInterval(() => {
      if (!document.hidden && performance.now() - lastSample > 3000) {
        setAccess('silent')
        setPose(null)
        setTelemetry(prev => ({ ...prev, hz: 0, acceleration: 0, rotation: 0, speed: 0 }))
      }
    }, 1400)
    if (hasOrientation) window.addEventListener('deviceorientation', orientation)
    window.addEventListener('devicemotion', motion)
    document.addEventListener('visibilitychange', reset)
    window.screen.orientation?.addEventListener?.('change', angleChange)
    window.addEventListener('orientationchange', angleChange)
    return () => {
      if (tracking.enabled) callbacks.current.tracking.onEnd()
      window.clearInterval(timer)
      window.removeEventListener('devicemotion', motion)
      window.removeEventListener('deviceorientation', orientation)
      document.removeEventListener('visibilitychange', reset)
      window.screen.orientation?.removeEventListener?.('change', angleChange)
      window.removeEventListener('orientationchange', angleChange)
    }
  }, [engine, fusion, active, hasOrientation, calibrate, tracking.enabled, hand, sport, bowlingSwing])
  const armBowling = useCallback(() => {
    bowlingSwing.reset()
    bowlingHeld.current = fusion.ready || engine.armBowling()
    return bowlingHeld.current
  }, [bowlingSwing, engine, fusion])
  const releaseBowling = useCallback(() => {
    if (!bowlingHeld.current) return null
    bowlingHeld.current = false
    const now=performance.now()
    const result=fusion.ready ? bowlingSwing.release(now,engine.sensitivity) : engine.releaseBowling(now)
    engine.resetWindow()
    return result
  }, [bowlingSwing, engine, fusion])
  const cancelBowling = useCallback(() => {
    bowlingHeld.current = false
    bowlingSwing.reset()
    engine.resetWindow()
  }, [bowlingSwing, engine])
  return { logging,toggleLog,access, active, start, stop, calibrate, telemetry, points, pose, source, armBowling, releaseBowling, cancelBowling,
    protectImpact }
}
