import { expect, test, type Locator, type Page } from '@playwright/test'
import { Euler, Quaternion, Vector3 } from 'three'

import { flatPhone, stringsToPhone } from '../../src/motion/grip'
import { overheadPose } from '../overheadPose'
import { pairPhone } from './pairPhone'

declare global {
  interface Window { tennisImu: { mode:'flat'|'rally'|'serve'; targetTwist: number; twist: number; targetSwing: number; swing: number } }
}

async function installSyntheticPhone(phone: Page) {
  const samples = Array.from({ length: 181 }, (_, index) => {
    const deg = index - 90, rad = Math.PI / 180
    const raw = (pose: Quaternion) => flatPhone.clone().invert().multiply(pose).multiply(stringsToPhone('right').invert())
    const attitude = (q: Quaternion) => {
      const e = new Euler().setFromQuaternion(q, 'ZXY')
      return {alpha:e.z/rad,beta:e.x/rad,gamma:e.y/rad}
    }
    return {
      flat: attitude(new Quaternion().setFromAxisAngle(new Vector3(0,1,0), deg*rad)),
      rally: attitude(raw(new Quaternion().setFromAxisAngle(new Vector3(0,1,0), deg*rad).multiply(new Quaternion().setFromAxisAngle(new Vector3(0,0,1), .2)))),
      // A purely forward swing can meet the toss squarely with almost zero
      // spin. Brush across the ball as well, since this test asserts spin.
      serve: attitude(raw(overheadPose(.87 + Math.max(0,deg)*rad/6)
        .premultiply(new Quaternion().setFromAxisAngle(new Vector3(0,1,0), .20*Math.max(0,deg)*rad)))),
    }
  })
  await phone.addInitScript((poses) => {
    class Permission { static requestPermission() { return Promise.resolve('granted') } }
    for (const sensor of ['DeviceMotionEvent', 'DeviceOrientationEvent'])
      Object.defineProperty(window, sensor, { configurable: true, value: Permission })
    const imu = window.tennisImu = { targetTwist:0, twist:0, targetSwing:0, swing:0, mode:'flat' } as Window['tennisImu']
    let previous = performance.now()
    setInterval(() => {
      const now = performance.now(), dt = (now - previous) / 1000
      previous = now
      const advance = (n: number, target: number, speed: number) => n + Math.sign(target-n)*Math.min(Math.abs(target-n),dt*speed)
      imu.twist = advance(imu.twist, imu.targetTwist, 30)
      imu.swing = advance(imu.swing, imu.targetSwing, 320)
      const sample = poses[90 + Math.round(imu.mode === 'flat' ? imu.twist : imu.swing)][imu.mode]
      window.dispatchEvent(Object.assign(new Event('deviceorientation'), sample, {absolute:false}))
    }, 16)
  }, samples)
}

test('two linked tennis phones share one point across separate cameras in both orientations', async ({ browser, page }) => {
  test.setTimeout(120_000)
  const first = await browser.newContext({viewport:{width:390,height:844}})
  const second = await browser.newContext({viewport:{width:390,height:844}})
  try {
    const [ana,leo] = await Promise.all([first.newPage(),second.newPage()])
    await page.setViewportSize({width:1060,height:720})
    await page.goto('./')
    await pairPhone(page,ana)
    await pairPhone(page,leo,true)
    await ana.getByLabel('Alias',{exact:true}).fill('Ana')
    await leo.getByLabel('Alias',{exact:true}).fill('Leo')
    await ana.getByRole('button',{name:'Solo táctil'}).click()
    await leo.getByRole('button',{name:'Solo táctil'}).click()
    await page.getByRole('button',{name:'Tenis',exact:true}).click()
    await expect(page.locator('.lineup')).toContainText('Ana')
    await expect(page.locator('.lineup')).toContainText('Leo')
    await page.getByRole('button',{name:'Comenzar partida'}).click()

    const arena = page.getByTestId('match-arena')
    const left = page.getByRole('region',{name:'Vista de Ana'})
    const right = page.getByRole('region',{name:'Vista de Leo'})
    const board = page.getByTestId('tennis-scoreboard')
    await expect(arena).toHaveAttribute('data-court-layout','columns')
    await expect(left).toBeVisible()
    await expect(right).toBeVisible()
    await expect(board).toHaveCount(1)
    const canvas = arena.getByLabel('Escenario deportivo')
    const fallback = arena.locator('canvas[aria-hidden="true"]')
    const webGL = (await fallback.count()) === 0
    const viewport = () => canvas.evaluate((surface:HTMLCanvasElement) => {
      const gl = surface.getContext('webgl2')!
      const [x,y,width,height] = gl.getParameter(gl.VIEWPORT) as Int32Array
      return {x,y,width,height,fullWidth:surface.width,fullHeight:surface.height}
    })
    if (webGL) {
      await expect(arena.locator('canvas')).toHaveCount(1)
      const landscape = await viewport()
      expect(landscape.x).toBeGreaterThan(0)
      expect(landscape.x+landscape.width).toBe(landscape.fullWidth)
      expect(landscape.height).toBe(landscape.fullHeight)
    }

    await page.evaluate(()=>Object.defineProperty(document,'fullscreenEnabled',{value:false}))
    await page.getByRole('button',{name:'Pantalla completa',exact:true}).click()
    await expect(arena).toHaveAttribute('data-court-layout','columns')
    await page.setViewportSize({width:550,height:800})
    await expect.poll(()=>arena.boundingBox()).toEqual({x:0,y:0,width:550,height:800})
    await expect(arena).toHaveAttribute('data-court-layout','stacked')
    if (webGL) {
      const portrait = await viewport()
      expect(portrait.x).toBe(0)
      expect(portrait.width).toBe(portrait.fullWidth)
      expect(Math.abs(portrait.height*2-portrait.fullHeight)).toBeLessThanOrEqual(1)
      await canvas.evaluate((surface:HTMLCanvasElement) => {
        surface.getContext('webgl2')?.getExtension('WEBGL_lose_context')?.loseContext()
      })
    }
    await expect(fallback).toBeVisible()
    await expect(fallback).toHaveCount(1)
    await expect.poll(() => fallback.evaluate((surface:HTMLCanvasElement) => {
      const ctx = surface.getContext('2d')!
      const half = Math.floor(surface.height/2)
      const sample = (y:number) => ctx.getImageData(surface.width*.25,y,surface.width*.50,1).data
      const top = sample(Math.round(half*.73)), bottom = sample(half+Math.round(half*.73))
      return top.some((value,i)=>value!==bottom[i]) && top[3]===255 && bottom[3]===255
    })).toBe(true)
    await expect(board).toBeVisible()
    await page.getByRole('button',{name:'Salir de pantalla completa'}).click()
    await ana.getByRole('button',{name:'Sacar',exact:true}).click()
    await expect(board).toHaveAttribute('data-hidden','true')
    await expect(left.getByText('2nd Bounce',{exact:true})).toBeVisible()
    await expect(right.getByText('2nd Bounce',{exact:true})).toBeVisible()
    await expect(page.getByTestId('tennis-points-0')).toHaveText('15')
    await second.close()
    await expect(arena).toHaveAttribute('data-court-layout','single',{timeout:25000})
    await expect(page.getByTestId('tennis-points-0')).toHaveText('15')
  } finally { await Promise.all([first.close(),second.close()]) }
})

async function quaternion(field: Locator) {
  const values = (await field.getAttribute('data-q'))?.split(',').map(Number)
  expect(values).toHaveLength(4)
  expect(Math.hypot(...values!)).toBeCloseTo(1, 2)
  return values!
}

function angle(a: number[], b: number[]) {
  const dot = Math.abs(a.reduce((sum, v, i) => sum + v * b[i], 0)) / (Math.hypot(...a) * Math.hypot(...b))
  return 2 * Math.acos(Math.min(1, dot)) * 180 / Math.PI
}

async function startTrackedTennis(page: Page, phone: Page, consolePlayer = false) {
  await page.setViewportSize({ width: 1024, height: 768 })
  await installSyntheticPhone(phone)
  await page.goto('./')
  await pairPhone(page, phone)
  await phone.getByRole('button', { name: 'Activar sensores' }).click()
  await expect(phone.getByText('Calibrado', { exact: true })).toBeVisible()
  await phone.getByLabel('Personaje de tenis').selectOption('woman')
  await page.getByRole('button', { name: 'Tenis', exact: true }).click()
  await expect(page.locator('.lineup')).toContainText('Mujer')
  if (consolePlayer) await page.getByLabel('Jugar con la pantalla de la consola').check()
  await page.getByRole('button', { name: 'Comenzar partida' }).click()
  await page.getByRole('button', { name: 'Diagnóstico' }).click()
}

test('a calibrated phone turns the tennis racket at rest over WebRTC and can return to touch controls', async ({ browser, page }, info) => {
  const mobile = await browser.newContext({ viewport: { width: 390, height: 844 } })
  try {
    const phone = await mobile.newPage()
    await startTrackedTennis(page, phone)

    const diagnostics = page.getByTestId('tennis-diagnostics')
    const handset = diagnostics.getByTestId('phone-quaternion')
    const racket = diagnostics.getByTestId('racket-quaternion')
    const impact = diagnostics.getByTestId('tennis-impact')
    await expect(page.getByTestId('racket-tracking-status')).toContainText('Raqueta en directo')
    await expect(handset).toBeVisible()
    await expect(racket).toBeVisible()
    const original = { phone: await quaternion(handset), racket: await quaternion(racket) }

    await phone.evaluate(() => { window.tennisImu.targetTwist = 42 })
    await phone.waitForFunction(() => window.tennisImu.twist === 42)
    const radians = 42 * Math.PI / 180
    const travel = (neutral: number[], axis: Vector3) => new Quaternion().fromArray(neutral)
      .multiply(new Quaternion().setFromAxisAngle(axis, radians)).toArray()
    const expectedPhone = travel(original.phone, new Vector3(-Math.sqrt(3) / 2, .5, 0))
    const expectedRacket = travel(original.racket, new Vector3(1, 0, 0))
    await expect.poll(async () => angle(expectedPhone, await quaternion(handset))).toBeLessThan(4)
    await expect.poll(async () => angle(expectedRacket, await quaternion(racket))).toBeLessThan(4)
    const turned = { phone: await quaternion(handset), racket: await quaternion(racket) }
    const shaft = (q: number[]) => new Vector3(1, 0, 0).applyQuaternion(new Quaternion().fromArray(q))
    expect(shaft(original.racket).angleTo(shaft(turned.racket))).toBeLessThan(3 * Math.PI / 180)
    await expect(impact).toHaveAttribute('data-kind', '')
    await expect(page.getByTestId('tennis-points-0')).toHaveText('0')

    // Hold the new grip still, then make it the neutral orientation. The
    // virtual racket should return to its initial pose without hitting a ball.
    await phone.evaluate(() => { window.tennisImu.targetTwist = 0 })
    await phone.waitForFunction(() => window.tennisImu.twist === 0)
    await phone.getByRole('button',{name:'Ajustes del mando'}).click()
    await phone.getByRole('button', { name: 'Recalibrar' }).click()
    await expect(phone.getByText('Calibrado', { exact: true })).toBeVisible()
    await expect.poll(async () => angle(original.phone, await quaternion(handset))).toBeLessThan(3)
    await expect.poll(async () => angle(original.racket, await quaternion(racket))).toBeLessThan(3)
    await expect(impact).toHaveAttribute('data-kind', '')
    await expect(diagnostics.getByTestId('ball-spin')).toBeVisible()
    await expect(diagnostics.getByTestId('ball-trail')).toBeVisible()
    await info.attach('synthetic-tennis-orientation', {
      contentType: 'application/json',
      body: JSON.stringify({ syntheticTwistDegrees: 42, original, turned }, null, 2),
    })

    await phone.getByRole('button', { name: 'Solo táctil' }).click()
    await expect(handset).toHaveCount(0)
    await expect(page.getByTestId('racket-tracking-status')).toContainText('Sin movimiento recibido')
    await phone.getByRole('button', { name: 'Sacar', exact: true }).click()
    await expect(page.locator('.game-status')).toContainText('Devuelve la pelota')
  } finally { await mobile.close() }
})

test('a paired receiver can let a serve pass and return the next one with a measured swing', async ({ browser, page }, info) => {
  test.setTimeout(100_000)
  const mobile = await browser.newContext({ viewport: { width: 390, height: 844 } })
  try {
    const phone = await mobile.newPage()
    await startTrackedTennis(page, phone, true)
    await phone.evaluate(() => {window.tennisImu.mode = 'rally'})
    await page.getByLabel('Escenario deportivo').evaluate((canvas: HTMLCanvasElement) => {
      canvas.getContext('webgl2')?.getExtension('WEBGL_lose_context')?.loseContext()
    })
    await expect(page.locator('.arena-wrap canvas[aria-hidden="true"]')).toBeVisible()

    const diagnostics = page.getByTestId('tennis-diagnostics')
    const field = (label: string) => diagnostics.getByText(label, { exact: true }).locator('+ dd')
    const miss = diagnostics.getByTestId('tennis-miss')
    const impact = diagnostics.getByTestId('tennis-impact')
    const serve = page.getByRole('button', { name: 'Saque', exact: true })
    const status = page.locator('.game-status')
    await expect(diagnostics.getByTestId('phone-quaternion')).toBeVisible()
    await expect(miss).toHaveText('—')
    await expect(field('Radio de la pelota')).toContainText('cm')

    // Both players are human. While the receiver holds a ready position,
    // even auto-positioning and a passing ball must not cause a return.
    await phone.evaluate(() => { window.tennisImu.targetSwing = -18 })
    await phone.waitForFunction(() => window.tennisImu.swing === -18)
    const scoreboard = page.getByTestId('tennis-scoreboard')
    const call = page.getByTestId('tennis-bounce-call')
    await expect(scoreboard).toBeVisible()
    // Match removes data-call when the marker fades. Observe the actual visible
    // call from before service, even if a WebKit poll skips the entire flash.
    await call.evaluate(marker => {
      const observer = new MutationObserver(() => {
        if (marker.hasAttribute('hidden') || !marker.hasAttribute('data-call')) return
        marker.setAttribute('data-observed-bounce', marker.getAttribute('data-call')!)
        observer.disconnect()
      })
      observer.observe(marker, {attributes:true, attributeFilter:['data-call','hidden']})
    })
    await serve.click()
    await expect(scoreboard).toHaveAttribute('data-hidden','true')
    await expect(call).toHaveAttribute('data-observed-bounce','doubleBounce',{timeout:30_000})
    await expect(scoreboard).toHaveAttribute('data-hidden','false')
    await expect(miss).toContainText('Movimiento insuficiente')
    await expect(impact).toHaveAttribute('data-kind', 'serve')
    await expect(page.getByTestId('tennis-points-0')).toHaveText('15')
    await info.attach('stationary-receiver', { body: await miss.innerText(), contentType: 'text/plain' })
    // The point animation advances in simulation time. A throttled WebKit
    // renderer can take longer than the default assertion timeout after context loss.
    await page.bringToFront()
    await expect(status).toContainText('Primer servicio', { timeout: 30_000 })

    // Observe the console's measured flight. A positive assist margin is
    // only available after the legal service bounce. Start a single wrist
    // stroke as the ball slows near its apex on the receiver's side.
    const rising = status.evaluate(panel => new Promise<void>(resolve => {
      const observer = new MutationObserver(() => {
        if (panel.textContent?.includes('¡Golpea ahora!')) {
          observer.disconnect()
          resolve()
        }
      })
      observer.observe(panel, { childList: true, subtree: true, characterData: true })
    }))
    await Promise.all([rising, serve.click()])
    await phone.evaluate(() => { window.tennisImu.targetSwing = 33 })
    await expect(impact).toHaveAttribute('data-kind', /^(forehand|topspin)$/)
    await expect(field('Detección del último impacto')).toHaveText(/^(Con asistencia|Contacto directo)$/)
    const vector = async (label: string) => (await field(label).innerText()).trim().split(/\s+/).map(Number)
    expect((await vector('Entrada XYZ (m/s)'))[2]).toBeLessThan(-2)
    expect((await vector('Salida XYZ (m/s)'))[2]).toBeGreaterThan(2)
    expect(Math.hypot(...await vector('Cuerdas en el impacto XYZ (m/s)'))).toBeGreaterThan(.2)
    await info.attach('paired-receiver-stroke', { body: await diagnostics.innerText(), contentType: 'text/plain' })
  } finally { await mobile.close() }
})


test('the virtual racket must meet the tossed ball to serve', async ({ browser, page }, info) => {
  const mobile = await browser.newContext({ viewport: { width: 390, height: 844 } })
  try {
    const phone = await mobile.newPage()
    await startTrackedTennis(page, phone)
    // Keep the timing assertion independent of software GPU throughput. Cover
    // the real context-loss fallback here; the preceding case uses WebGL.
    await page.getByLabel('Escenario deportivo').evaluate((canvas: HTMLCanvasElement) => {
      canvas.getContext('webgl2')?.getExtension('WEBGL_lose_context')?.loseContext()
    })
    await expect(page.locator('.arena-wrap canvas[aria-hidden="true"]')).toBeVisible()
    const diagnostics = page.getByTestId('tennis-diagnostics')
    const impact = diagnostics.getByTestId('tennis-impact')
    await expect(diagnostics.getByTestId('racket-quaternion')).toBeVisible()
    const status = page.locator('.game-status')
    // Capture the short-lived cue before sending the remote action. Polling
    // only after the click can miss it when the browser runner is busy.
    await status.evaluate(field => {
      const observer = new MutationObserver(() => {
        if (!field.textContent?.includes('Pelota al aire')) return
        field.setAttribute('data-toss-seen','true')
        observer.disconnect()
      })
      observer.observe(field,{childList:true,subtree:true,characterData:true})
    })
    await phone.evaluate(() => {window.tennisImu.mode = 'serve'})
    const toss = phone.getByRole('button', { name: 'Lanzar la pelota', exact: true })
    await toss.click()
    await expect(status).toHaveAttribute('data-toss-seen','true')
    await expect(status).toContainText('Primer servicio')
    await expect(impact).toHaveAttribute('data-kind', '')

    // Letting the first toss fall proves a button press alone cannot serve.
    // Observe the console's displayed vertical speed inside its own event loop.
    // Batched browser-driver polling can otherwise miss the entire toss.
    const ballSpeed = diagnostics.getByText('Velocidad XYZ (m/s)', { exact: true }).locator('+ dd')
    const rising = ballSpeed.evaluate((field) => new Promise<void>(resolve => {
      const observer = new MutationObserver(() => {
        const up = Number(field.textContent?.trim().split(/\s+/)[1])
        if (up > .3 && up < 2.45) {
          observer.disconnect()
          resolve()
        }
      })
      observer.observe(field, { childList: true, subtree: true, characterData: true })
    }))
    await Promise.all([rising, toss.click()])
    await phone.evaluate(() => { window.tennisImu.targetSwing = 43 })
    await expect(impact).toHaveAttribute('data-kind', 'serve')
    await expect(page.locator('.game-status')).toContainText('Devuelve la pelota')
    const spin = diagnostics.getByTestId('ball-spin')
    expect(Math.hypot(...(await spin.innerText()).trim().split(/\s+/).map(Number))).toBeGreaterThan(1)
    await expect.poll(async () => parseInt(await diagnostics.getByTestId('ball-trail').innerText(), 10)).toBeGreaterThan(2)
    await info.attach('synthetic-racket-contact', { body: await diagnostics.innerText(), contentType: 'text/plain' })
  } finally { await mobile.close() }
})
