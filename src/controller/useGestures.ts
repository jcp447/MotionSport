import { useCallback, useEffect, useRef, useState } from 'react'
import type { Action, SportId } from '../core/types'
import { emptyTelemetry, GestureEngine, readMotion, sensorPermissions, type Angles, type Hand } from './sensors'

type Access = 'off' | 'pending' | 'listening' | 'unavailable' | 'denied' | 'silent'

function screenDegrees() {
  const legacy = (window as Window & { orientation?: number }).orientation
  return window.screen.orientation?.angle ?? legacy ?? 0
}

export function useGestures(sport: SportId, hand: Hand, sensitivity: number, override: string | null, onAction: (action: Action) => void) {
  const [engine] = useState(() => new GestureEngine())
  const [access, setAccess] = useState<Access>('off')
  const [telemetry, setTelemetry] = useState(emptyTelemetry)
  const [points, setPoints] = useState<number[]>([])
  const [active, setActive] = useState(false)
  const [hasOrientation, setHasOrientation] = useState(false)
  const onActionRef = useRef(onAction)
  const live = useRef(true)
  const pendingRequest = useRef(0)
  useEffect(() => {
    live.current = true
    return () => { live.current = false; pendingRequest.current++ }
  }, [])
  useEffect(() => { onActionRef.current = onAction }, [onAction])
  useEffect(() => {
    engine.sport = sport
    engine.hand = hand
    engine.sensitivity = sensitivity
    engine.override = override
    engine.resetWindow()
  }, [engine, sport, hand, sensitivity, override])

  const start = useCallback(async () => {
    if (!window.isSecureContext || !window.DeviceMotionEvent) {
      setAccess('unavailable')
      return
    }
    const token = ++pendingRequest.current
    setAccess('pending')
    const [motion, orientation] = await sensorPermissions()
    if (!live.current || token !== pendingRequest.current) return
    if (!motion) {
      setAccess('denied')
      return
    }
    engine.calibrate()
    setTelemetry({ ...engine.telemetry })
    setPoints([])
    setAccess('listening')
    setHasOrientation(orientation)
    setActive(true)
  }, [engine])

  const calibrate = useCallback(() => {
    engine.calibrate()
    setTelemetry({ ...engine.telemetry })
    setPoints([])
  }, [engine])

  const stop = useCallback(() => {
    pendingRequest.current++
    setActive(false)
    setAccess('off')
    calibrate()
  }, [calibrate])

  useEffect(() => {
    if (!active) return
    let angles: Angles | null = null
    let lastDisplay = -Infinity
    let lastSample = performance.now()
    const orientation = (event: DeviceOrientationEvent) => {
      if (typeof event.beta === 'number' && typeof event.gamma === 'number' && Number.isFinite(event.beta) && Number.isFinite(event.gamma)) {
        angles = { alpha: event.alpha, beta: event.beta, gamma: event.gamma }
      }
    }
    const motion = (event: DeviceMotionEvent) => {
      if (document.hidden) return
      const t = performance.now()
      const sample = readMotion(event, angles, screenDegrees(), t)
      if (!sample.linear && !sample.gravity && !sample.rotation) return
      lastSample = t
      const action = engine.ingest(sample)
      if (action) onActionRef.current(action)
      if (t - lastDisplay >= 100) {
        setAccess('listening')
        setTelemetry({ ...engine.telemetry })
        setPoints(prev => [...prev.slice(-29), Math.max(engine.telemetry.acceleration, engine.telemetry.rotation / 27)])
        lastDisplay = t
      }
    }
    const reset = () => { angles = null; engine.resetWindow(); lastSample = performance.now() }
    const angleChange = () => { reset(); calibrate() }
    const timer = window.setInterval(() => {
      if (!document.hidden && performance.now() - lastSample > 3000) {
        setAccess('silent')
        setTelemetry(prev => ({ ...prev, hz: 0, acceleration: 0, rotation: 0, speed: 0 }))
      }
    }, 1400)
    if (hasOrientation) window.addEventListener('deviceorientation', orientation)
    window.addEventListener('devicemotion', motion)
    document.addEventListener('visibilitychange', reset)
    window.screen.orientation?.addEventListener?.('change', angleChange)
    window.addEventListener('orientationchange', angleChange)
    return () => {
      window.clearInterval(timer)
      window.removeEventListener('devicemotion', motion)
      window.removeEventListener('deviceorientation', orientation)
      document.removeEventListener('visibilitychange', reset)
      window.screen.orientation?.removeEventListener?.('change', angleChange)
      window.removeEventListener('orientationchange', angleChange)
    }
  }, [engine, active, hasOrientation, calibrate])
  const armBowling = useCallback(() => engine.armBowling(), [engine])
  const releaseBowling = useCallback(() => engine.releaseBowling(performance.now()), [engine])
  const cancelBowling = useCallback(() => engine.resetWindow(), [engine])
  return { access, active, start, stop, calibrate, telemetry, points, armBowling, releaseBowling, cancelBowling }
}
