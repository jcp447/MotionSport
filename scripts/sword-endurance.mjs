// Run from the repository root with node scripts/sword-endurance.mjs.
// Chromium loopback SCTP, real clocks and physics. No physical IMU or webcam.
import { chromium } from 'playwright'
import { build } from 'esbuild'
import { strict as assert } from 'node:assert'

const bundle = await build({
  bundle: true,
  write: false,
  format: 'iife',
  globalName: 'duel',
  stdin: {
    resolveDir: process.cwd(),
    contents: `
    export {HostRoom} from './src/net/host'
    export {ControllerLink} from './src/net/client'
    export {BodyFusion} from './src/motion/body'
    export {createGame} from './src/games/sword'
    export {angle} from './src/games/swordRig'
    export {flatPhone,stringsToPhone} from './src/motion/grip'
    export {swordPulse} from './src/core/swordFeedback'
  `,
  },
})
const browser = await chromium.launch()
try {
  const page = await browser.newPage()
  await page.route('http://localhost/**', (route) =>
    route.fulfill({ contentType: 'text/html', body: '<!doctype html>' }),
  )
  await page.goto('http://localhost/')
  await page.addScriptTag({ content: bundle.outputFiles[0].text })
  page.on('console', (m) => console.log(m.text()))
  const results = await page.evaluate(async () => {
    const { HostRoom, ControllerLink, BodyFusion, createGame, angle, flatPhone, stringsToPhone, swordPulse } =
      window.duel
    async function run(count, camera) {
      const room = new HostRoom(),
        clients = [],
        players = []
      const body = camera ? new BodyFusion(count) : undefined
      let g,
        rounds = 0,
        poses = 0,
        feedback = 0,
        actions = 0,
        drops = 0,
        peakBytes = 0
      for (let i = 0; i < count; i++) {
        const c = new ControllerLink()
        c.setCalibrated(true)
        const id = await room.accept(await c.answer(await room.invite()))
        players.push({ id, name: 'Player ' + i, color: '#234567' })
        c.onContact(() => feedback++)
        clients.push(c)
      }
      room.setGame('sword', 'playing')
      const startGame = () =>
        createGame({ sport: 'sword', players, doubles: false, mode: 'quick', difficulty: 'normal', body })
      g = startGame()
      const index = (id) => players.findIndex((p) => p.id === id)
      room.onPose((id, p) => {
        const now = performance.now()
        body?.phone(index(id), p, now)
        g.track(index(id), p, now)
        poses++
      })
      room.onAction((id, a) => {
        g.act(index(id), a)
        actions++
      })
      room.subscribe(() => {
        if (room.getSnapshot().some((p) => !p.connected)) drops++
      })
      const start = performance.now()
      let last = start,
        prevGuard = 0,
        prevPose = 0,
        round = 1
      const zero = { x: 0, y: 0, z: 0 }
      await new Promise((resolve, reject) => {
        const timer = setInterval(() => {
          try {
            const now = performance.now(),
              t = now - start
            for (const [i, c] of clients.entries()) {
              const phase = t + i * 310,
                cut = Math.floor(phase / 580)
              const q = angle(
                ((cut % 4) * Math.PI) / 4,
                Math.min(1, Math.max(-1, ((phase % 580) - 290) / 65)),
              )
                .multiply(angle(Math.PI / 2, 0).set(0, 0, -Math.SQRT1_2, Math.SQRT1_2))
                .multiply(flatPhone)
                .multiply(stringsToPhone('right'))
              c.sendPose({
                q: { x: q.x, y: q.y, z: q.z, w: q.w },
                epoch: 1,
                time: now,
                hand: 'right',
                omega: { x: 4, y: 3, z: 0 },
                acceleration: zero,
              })
              if (t - prevGuard >= 160)
                c.sendAction({ kind: phase % 3400 < 690 ? 'guardon' : 'guardoff', power: 0, aim: 0, spin: 0 })
              for (const ch of c.wire.channels.values()) peakBytes = Math.max(peakBytes, ch.bufferedAmount)
            }
            if (t - prevGuard >= 160) prevGuard = t
            if (body && t - prevPose >= 76) {
              body.ingest(
                players.map((_, i) => {
                  const world = Array.from({ length: 33 }, (_, j) => ({
                    x: (j % 2 ? 1 : -1) * 0.18,
                    y: j === 16 ? -0.92 : j <= 14 ? -0.5 : 0,
                    z: j === 15 || j === 16 ? -0.24 : 0,
                    visibility: 0.99,
                  }))
                  return {
                    world,
                    image: world.map((p) => ({
                      ...p,
                      x: 0.72 - i * 0.44 + p.x * 0.25,
                      y: 0.54 + p.y * 0.25,
                    })),
                  }
                }),
                now,
                now,
              )
              prevPose = t
            }
            body?.step(now)
            g.step(Math.min(0.125, (now - last) / 1000))
            last = now
            for (const e of g.drainRingSounds())
              if (players[e.player]) room.sendSportContact(players[e.player].id, swordPulse(e.strength))
            const frame = g.frame()
            if (frame.fight.round !== round) {
              round = frame.fight.round
              rounds++
            }
            if (frame.finished) {
              g = startGame()
              round = 1
            }
            if (t >= 600000) {
              clearInterval(timer)
              resolve()
            }
          } catch (err) {
            clearInterval(timer)
            reject(err)
          }
        }, 16)
      })
      const report = {
        count,
        camera,
        elapsed: performance.now() - start,
        poses,
        feedback,
        actions,
        rounds,
        drops,
        peakBytes,
        tracks: body?.tracks.size ?? 0,
      }
      room.close()
      return report
    }
    return Promise.all([run(1, false), run(2, false), run(1, true), run(2, true)])
  })
  console.table(results)
  for (const r of results) {
    assert.equal(r.drops, 0)
    assert.equal(r.tracks, r.camera ? r.count : 0)
    assert.ok(r.rounds && r.actions && r.feedback > 20 && r.poses > 10000)
  }
} finally {
  await browser.close()
}
