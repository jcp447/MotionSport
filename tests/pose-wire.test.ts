import { describe, expect, it } from 'vitest'
import type { MotionPose } from '../src/motion/types'
import { baseballRoleAllowsAction, PoseInbox, readPacket } from '../src/net/wire'

function sample(time = 42, epoch = 0): MotionPose {
  return { q: { x: 0, y: 0, z: 0, w: 1 }, omega: { x: 0, y: 2, z: 0 }, acceleration: { x: -3, y: 0, z: 1 }, hand: 'left', epoch, time }
}

describe('pose channel', () => {
  it('only authorizes pitching actions for the pitcher and batting actions for the batter', () => {
    for (const kind of ['pitch', 'fastball', 'curve', 'screwball', 'splitter']) {
      expect(baseballRoleAllowsAction('pitcher', kind)).toBe(true)
      expect(baseballRoleAllowsAction('batter', kind)).toBe(false)
    }
    for (const kind of ['swing', 'power', 'bunt']) {
      expect(baseballRoleAllowsAction('batter', kind)).toBe(true)
      expect(baseballRoleAllowsAction('pitcher', kind)).toBe(false)
    }
    expect(baseballRoleAllowsAction(undefined, 'swing')).toBe(false)
  })

  it('carries the pitcher’s target height and rejects invalid or unrelated loft values', () => {
    const packet = { t: 'action', seq: 4, action: { kind: 'curve', power: .6, aim: .48, spin: .2, loft: .52 } }
    expect(readPacket(JSON.stringify(packet))).toEqual(packet)
    for (const overrides of [{ loft: 1.01 }, { loft: '.52' }, { kind: 'jump' }])
      expect(readPacket(JSON.stringify({ ...packet, action: { ...packet.action, ...overrides } }))).toBeNull()
  })

  it('only accepts finite, bounded pose vectors, unit rotations, generations and timestamps', () => {
    const pose = sample()
    const parse = (data: unknown, run: unknown = 1, seq: unknown = 3) =>
      readPacket(JSON.stringify({ t: 'pose', run, seq, pose: data }))
    expect(parse(pose)).toEqual({ t: 'pose', run: 1, seq: 3, pose })
    for (const bad of [{ q: null }, { q: { ...pose.q, w: .5 } }, { acceleration: { x: 0, y: 0 } },
      { omega: { x: 101, y: 0, z: 0 } }, { epoch: -1 }, { epoch: .5 }, { hand: false }, { time: NaN }]) {
      expect(parse({ ...pose, ...bad })).toBeNull()
    }
    expect(parse(pose, -1)).toBeNull()
    expect(parse(pose, 1, .2)).toBeNull()
  })

  it('negotiates on existing messages and strips untrusted extra peer profile fields', () => {
    const profile = { name: 'Test', color: '#88aa55', calibrated: true }
    const hello = { t: 'hello', key: '2'.repeat(32), profile }
    expect(readPacket(JSON.stringify(hello))).toMatchObject(hello)
    expect(readPacket(JSON.stringify({ ...hello, poseVersion: 1 }))).toMatchObject({ poseVersion: 1 })
    expect(readPacket(JSON.stringify({ t: 'game', sport: 'tennis', status: 'playing' }))).toBeTruthy()
    expect(readPacket(JSON.stringify({ t: 'game', sport: 'baseball', status: 'playing', baseballRole: 'batter', poseRun: 3 })))
      .toMatchObject({ baseballRole: 'batter', poseRun: 3 })
    expect(readPacket(JSON.stringify({ t: 'game', sport: 'tennis', status: 'playing', baseballRole: 'pitcher' }))).toBeNull()
    expect(readPacket(JSON.stringify({ t: 'game', sport: 'baseball', status: 'playing', baseballRole: 'third-base' }))).toBeNull()
    expect(readPacket(JSON.stringify({ t: 'profile', profile: { ...profile, id: 'foreign', connected: false } }))).toEqual({ t: 'profile', profile })
    for (const avatar of ['man', 'woman']) {
      const updated = { t: 'profile', profile: { ...profile, avatar } }
      expect(readPacket(JSON.stringify(updated))).toEqual(updated)
    }
    expect(readPacket(JSON.stringify({ t: 'profile', profile: { ...profile, avatar: 'invalid' } }))).toBeNull()
  })

  it('only accepts the negotiated feedback capability and the five bounded pulse durations',()=>{
    const hello={t:'hello',key:'3'.repeat(32),profile:{name:'Test',color:'#88aa55',calibrated:true},volleyFeedback:1}
    expect(readPacket(JSON.stringify(hello))).toMatchObject({volleyFeedback:1})
    expect(readPacket(JSON.stringify({...hello,volleyFeedback:2}))).toMatchObject({volleyFeedback:undefined})
    const packet={t:'volley-contact',seq:7,pulse:19}
    expect(readPacket(JSON.stringify(packet))).toEqual(packet)
    for (const bad of [{pulse:0},{pulse:500},{pulse:'24'},{pulse:NaN},{seq:-1},{seq:.5}])
      expect(readPacket(JSON.stringify({...packet,...bad}))).toBeNull()
  })

  it('drops reordered, duplicate, superseded and excessively delayed samples despite different clock origins', () => {
    const inbox = new PoseInbox()
    expect(inbox.accept(1, sample(10000), 50)).toBe(true)
    expect(inbox.accept(3, sample(10034), 85)).toBe(true)
    expect(inbox.accept(2, sample(10017), 86)).toBe(false)
    expect(inbox.accept(3, sample(10034), 89)).toBe(false)
    expect(inbox.accept(4, sample(10050), 345)).toBe(false)
    expect(inbox.accept(5, sample(10317, 1), 368)).toBe(true)
    expect(inbox.accept(6, sample(10330), 382)).toBe(false)
  })

  it('fences old samples across channels without clearing newer tracking on a delayed stop', () => {
    const inbox = new PoseInbox()
    expect(inbox.stop(4)).toBe(false)
    expect(inbox.accept(3, sample(), 20)).toBe(false)
    expect(inbox.accept(5, sample(74, 1), 55)).toBe(true)
    expect(inbox.stop(4)).toBe(false)
    expect(inbox.active).toBe(true)
    expect(inbox.stop(7)).toBe(true)
    expect(inbox.accept(6, sample(90, 1), 70)).toBe(false)
    expect(inbox.active).toBe(false)
  })
})
