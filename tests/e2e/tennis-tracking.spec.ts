import { expect, test, type Locator, type Page } from '@playwright/test'
import { Quaternion, Vector3 } from 'three'

declare global {
  interface Window { tennisImu: { targetTwist: number; twist: number; targetSwing: number; swing: number } }
}

async function installSyntheticPhone(phone: Page) {
  await phone.addInitScript(() => {
    class Permission { static requestPermission() { return Promise.resolve('granted') } }
    for (const sensor of ['DeviceMotionEvent', 'DeviceOrientationEvent']) {
      Object.defineProperty(window, sensor, { configurable: true, value: Permission })
    }
    const imu = window.tennisImu = { targetTwist: 0, twist: 0, targetSwing: 0, swing: 0 }
    let previous = performance.now()
    setInterval(() => {
      const now = performance.now()
      const dt = (now - previous) / 1000
      previous = now
      if (dt <= 0) return
      // A right-handed user holds the screen toward them and the top edge
      // outward at 30°. Only rotate around the long axis: the strings should
      // turn while the shaft keeps pointing in the same direction.
      const distance = imu.targetTwist - imu.twist
      const step = Math.sign(distance) * Math.min(Math.abs(distance), 30 * dt)
      imu.twist += step
      // A separate stroke trace starts from neutral. Turning around screen
      // normal Z at this grip gives beta = 150° - swing in the ZXY attitude.
      const sweep = Math.sign(imu.targetSwing - imu.swing) * Math.min(Math.abs(imu.targetSwing - imu.swing), 200 * dt)
      imu.swing += sweep
      const beta = (150 - imu.swing) * Math.PI / 180
      const gamma = (imu.twist - 90) * Math.PI / 180
      window.dispatchEvent(Object.assign(new Event('deviceorientation'), {
        alpha: 0, beta: 150 - imu.swing, gamma: imu.twist - 90, absolute: false,
      }))
      window.dispatchEvent(Object.assign(new Event('devicemotion'), {
        acceleration: { x: 0, y: 0, z: 0 },
        accelerationIncludingGravity: {
          x: -9.81 * Math.cos(beta) * Math.sin(gamma), y: 9.81 * Math.sin(beta),
          z: 9.81 * Math.cos(beta) * Math.cos(gamma),
        },
        rotationRate: { alpha: 0, beta: step / dt, gamma: sweep / dt },
        interval: dt * 1000,
      }))
    }, 16)
  })
}

async function readPairingCode(page: Page) {
  await page.getByText('Compartir como texto', { exact: true }).click()
  return page.getByRole('textbox', { name: 'Código completo' }).inputValue()
}

async function pairPhone(consolePage: Page, phone: Page) {
  await consolePage.getByRole('button', { name: 'Vincular mando' }).click()
  const invitation = await readPairingCode(consolePage)
  await phone.goto(consolePage.url().split('#')[0] + '#join=' + invitation)
  const answer = await readPairingCode(phone)
  await consolePage.getByRole('button', { name: 'Leer respuesta del móvil' }).click()
  await consolePage.getByText('Pegar un código', { exact: true }).click()
  await consolePage.getByRole('textbox', { name: 'Código recibido' }).fill(answer)
  await consolePage.getByRole('button', { name: 'Conectar mando' }).click()
  await expect(consolePage.getByText('Mando vinculado', { exact: true })).toBeVisible()
  await consolePage.getByRole('button', { name: 'Volver a la consola' }).click()
}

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
  await page.getByRole('button', { name: 'Tenis', exact: true }).click()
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
    await expect(page.locator('.game-scores')).toContainText('0 · 0')

    // Hold the new grip still, then make it the neutral orientation. The
    // virtual racket should return to its initial pose without hitting a ball.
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
  const mobile = await browser.newContext({ viewport: { width: 390, height: 844 } })
  try {
    const phone = await mobile.newPage()
    await startTrackedTennis(page, phone, true)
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
    await serve.click()
    await expect(miss).toContainText('Movimiento insuficiente')
    await expect(impact).toHaveAttribute('data-kind', 'serve')
    await expect(page.locator('.game-scores')).toContainText('15')
    await info.attach('stationary-receiver', { body: await miss.innerText(), contentType: 'text/plain' })
    await expect(status).toContainText('Primer servicio')

    // Observe the console's measured flight. A positive assist margin is
    // only available after the legal service bounce. Start a single wrist
    // stroke as the ball slows near its apex on the receiver's side.
    const rising = diagnostics.evaluate(panel => new Promise<void>(resolve => {
      function value(label: string) {
        return Array.from(panel.querySelectorAll('dt')).find(dt => dt.textContent === label)?.nextElementSibling?.textContent ?? ''
      }
      const observer = new MutationObserver(() => {
        const [, vertical, forward] = value('Velocidad XYZ (m/s)').trim().split(/\s+/).map(Number)
        if (parseFloat(value('Margen de asistencia')) > 0 && forward < -3 && vertical <= 1.8) {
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
    const toss = phone.getByRole('button', { name: 'Lanzar la pelota', exact: true })
    const status = page.locator('.game-status')
    await toss.click()
    await expect(status).toContainText('Pelota al aire')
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
