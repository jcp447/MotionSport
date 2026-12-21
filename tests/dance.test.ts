import { expect, it } from 'vitest'
import { chart, home, poseAt, songs, duration, type Mode } from '../src/dance/chart'
import { Judge, readBody } from '../src/dance/judge'
import { ranking } from '../src/dance/history'
import { BodyFusion } from '../src/motion/body'
import { stringsToPhone } from '../src/motion/grip'
import { Quaternion, Vector3 } from 'three'
import { readFileSync } from 'node:fs'

function replay(mode: Mode, level: number, behavior = 'match', id = 0, hand = 0) {
  const song = songs[id],
    moves = chart(song, level)
  const judge = new Judge(moves, mode, level)
  const hz = behavior === 'slow' ? 12 : 48
  for (let i = 0; i < duration(song) * hz; i++) {
    const t = i / hz
    const v = behavior === 'still' ? home : poseAt(moves, t - (behavior === 'late' ? 0.4 : 0))
    if (behavior !== 'loss' || t < 8 || t > 16) {
      if (mode !== 'phone') judge.add('camera', { t, v, confidence: v.map(() => 1) })
      if (mode !== 'camera')
        judge.add('phone', {
          t,
          v: v.slice(0, 4),
          confidence: hand ? [0, 0, 1, 1] : [1, 1, 0, 0],
          energy: 0.55,
        })
    }
    judge.advance(t - 0.06)
  }
  judge.advance(Infinity)
  return judge
}
it('has complete deterministic scores in seconds and an audio asset per chart', () => {
  songs.forEach((s, id) => {
    expect(readFileSync('public/dance/' + s.id + '.mp3').length).toBeGreaterThan(500000)
    for (const level of [0, 1, 2, 3]) {
      const moves = chart(s, level)
      expect(moves.length).toBe([48, 96, 96, 108][level])
      expect(moves.at(-1)!.end).toBeCloseTo(duration(s) - 60 / s.bpm)
      moves.forEach((m, i) => {
        if (i) expect(m.start).toBeCloseTo(moves[i - 1].end)
        expect(m.pose).toHaveLength(10)
        expect(poseAt(moves, m.end)[6]).toBeCloseTo(m.pose[6])
      })
      const playback = replay('camera', level, 'match', id)
      expect(playback.index).toBe(moves.length)
      expect(playback.accuracy).toBeGreaterThan(85)
      expect(playback.stars).toBeGreaterThanOrEqual(4)
    }
  })
})
it.each(['phone', 'camera', 'hybrid'] as const)(
  'scores a complete %s track once, penalizes timing and ignores stillness',
  (mode) => {
    const good = replay(mode, 1)
    expect(good.points).toBeGreaterThan(6000)
    expect(replay(mode, 1, 'still').points).toBe(0)
    expect(replay(mode, 1, 'late').points).toBeLessThan(good.points * 0.65)
    const loss = replay(mode, 1, 'loss')
    expect(loss.points).toBeLessThan(good.points)
    expect(loss.points).toBeGreaterThan(good.points * 0.5)
    expect(replay(mode, 1, 'slow').accuracy).toBeGreaterThan(72)
    expect(replay(mode, 1, 'match', 0, 1).accuracy).toBeGreaterThan(75)
    const score = good.points
    good.advance(9999)
    expect(good.points).toBe(score)
  },
)
it('uses mirrored phone axes for each player and drops stale samples', () => {
  const body = new BodyFusion(4)
  for (const i of [0, 1, 2, 3]) {
    const hand = i % 2 ? 'left' : 'right'
    const q = new Quaternion()
      .setFromUnitVectors(new Vector3(0, 1, 0), new Vector3(hand === 'left' ? 1 : -1, 0, 0))
      .multiply(stringsToPhone(hand))
    body.phone(
      i,
      { q, time: 11, epoch: 1, hand, acceleration: { x: 1, y: 0, z: 0 }, omega: { x: 0, y: 2, z: 0 } },
      20,
    )
    const s = readBody(body, i, 50, 10).phone!
    expect(s.v[(i % 2) * 2]).toBeCloseTo(0.62)
    expect(s.t).toBeCloseTo(9.97)
    expect(readBody(body, i, 400, 11).phone).toBeUndefined()
  }
})
it('does not award perfect hybrid scores for phone movement alone and orders ties by precision', () => {
  const moves = chart(songs[0], 1),
    judge = new Judge(moves, 'hybrid', 1)
  for (let t = 0; t < 6; t += 0.02) {
    judge.add('phone', { t, v: poseAt(moves, t).slice(0, 4), confidence: [1, 1, 0, 0], energy: 0.7 })
    judge.advance(t)
  }
  expect(judge.perfect).toBe(0)
  const base = { name: 'A', points: 100, perfect: 0, stars: 1, accuracy: 41 }
  expect(
    ranking([base, { ...base, name: 'B', accuracy: 42 }, { ...base, name: 'C', points: 110 }]).map(
      (r) => r.name,
    ),
  ).toEqual(['C', 'B', 'A'])
})

it('retains four camera associations in reversed input order, ignores hidden joints and recovers', () => {
  const body = new BodyFusion(4)
  const frame = (index: number, raising: number) => {
    const image = Array.from({ length: 33 }, (_, j) => ({
      x: 0.14 + 0.24 * index,
      y: j === 11 || j === 12 ? 0.32 : j === 16 && index === raising ? 0.1 : 0.54,
      z: 0,
      visibility: j === 15 ? 0.1 : 1,
    }))
    const world = image.map((p, j) => ({ ...p, x: j === 16 ? -0.5 : 0, y: p.y * 2 }))
    return { image, world }
  }
  for (let t = 0; t < 2000; t += 50) {
    const people = [0, 1, 2, 3].map((i) => frame(i, Math.floor(t / 500)))
    body.ingest(t % 100 ? people.reverse() : people, t)
    body.step(t)
  }
  expect(body.next).toBe(-1)
  for (const i of [0, 1, 2, 3]) {
    expect(body.tracks.get(i)?.center.x).toBeCloseTo(0.14 + 0.24 * i)
    expect(readBody(body, i, 1960, 2).camera!.confidence[2]).toBe(0)
  }
  body.ingest(
    [0, 2, 3].map((i) => frame(i, -1)),
    2220,
  )
  expect(readBody(body, 1, 2220, 2.2).camera).toBeUndefined()
  body.ingest(
    [3, 1, 0, 2].map((i) => frame(i, -1)),
    2300,
  )
  expect(readBody(body, 1, 2300, 2.3).camera).toBeDefined()
  expect(body.recoveries).toBe(1)
})
