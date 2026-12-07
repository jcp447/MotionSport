import { Quaternion, Vector3 } from 'three'
import { expect, it } from 'vitest'
import { assistedSweep } from '../src/games/tennisContact'
import { sweepStrings } from '../src/games/tennisPhysics'

const dt = 1 / 120
const racket = (x: number, y: number, z: number) => ({
  center: new Vector3(x, y, z), rotation: new Quaternion(),
})

it('caps timing assistance in metres even for a fast incoming ball', () => {
  const strings = racket(0, 1.25, 4)
  const from = new Vector3(0, 1.25, 3.2)
  const to = new Vector3(0, 1.25, 3.5)
  expect(sweepStrings(from, to, strings, strings, dt)).toBeNull()
  expect(assistedSweep(from, to, strings, strings, dt, 1, 1, .2)).not.toBeNull()
  strings.center.z = 4.12
  expect(assistedSweep(from, to, strings, strings, dt, 1, 1, .2)).toBeNull()
})

it('does not reach backward through a bounce or below the court to award a return', () => {
  const from = new Vector3(0, .23, 4)
  const to = new Vector3(0, .26, 4.12)
  const strings = racket(0, .23, 3.50)
  // This hit needs a negative time shift. Immediately after the bounce,
  // only times from the new ascending segment are eligible.
  expect(assistedSweep(from, to, strings, strings, dt, 1, 1, .4)).not.toBeNull()
  expect(assistedSweep(from, to, strings, strings, dt, 1, 1, 0)).toBeNull()
  from.y = .155
  to.y = .19
  expect(assistedSweep(from, to, strings, strings, dt, 1, 1, .4)).toBeNull()
})

it('rejects a swept return on the opposite side of the net', () => {
  const strings = racket(0, 1.25, -.45)
  const from = new Vector3(0, 1.25, -.55)
  const to = new Vector3(0, 1.25, -.35)
  expect(assistedSweep(from, to, strings, strings, dt, 1, 1, .2)).toBeNull()
})
