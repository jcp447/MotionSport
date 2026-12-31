import { capturePeers } from './rtcFault'
import { expect, test } from '@playwright/test'
import { pairPhone } from './pairPhone'

test('duel links a motion phone, holds a guard then frees it on cancellation', async ({ browser, page }) => {
  test.setTimeout(120_000)
  await page.setViewportSize({ width: 860, height: 640 })
  const mobile = await browser.newContext({ viewport: { width: 390, height: 844 } })
  try {
    const phone = await mobile.newPage()
    await phone.addInitScript(() => {
      class Sensors {
        static requestPermission() {
          return Promise.resolve('granted')
        }
      }
      for (const name of ['DeviceMotionEvent', 'DeviceOrientationEvent'])
        Object.defineProperty(window, name, { configurable: true, value: Sensors })
      setInterval(
        () =>
          window.dispatchEvent(
            Object.assign(new Event('deviceorientation'), { alpha: 0, beta: 0, gamma: 0, absolute: false }),
          ),
        16,
      )
    })
    // Exercise the canvas fallback with an actual peer, independent of GPU
    // throughput. This also covers machines where WebGL cannot be created.
    await page.addInitScript(() => {
      HTMLCanvasElement.prototype.getContext = new Proxy(HTMLCanvasElement.prototype.getContext, {
        apply(target, canvas, args) {
          return String(args[0]).includes('webgl') ? null : Reflect.apply(target, canvas, args)
        },
      })
    })
    await page.addInitScript(capturePeers)
    await page.goto('./')
    const camera = page.getByRole('button', { name: 'Cámara ON', exact: true })
    await expect(page.getByRole('button', { name: 'Espadas', exact: true })).toBeVisible()
    if (await camera.isVisible()) await camera.click()
    await pairPhone(page, phone)
    await phone.getByRole('button', { name: 'Activar sensores' }).click()
    await expect(phone.getByText('Calibrado', { exact: true })).toBeVisible()
    await page.getByRole('button', { name: 'Espadas', exact: true }).click()
    await page.getByLabel('Jugar con la pantalla de la consola').check()
    await page.getByRole('button', { name: 'Comenzar partida' }).click()
    await expect(page.getByTestId("match-arena")).toHaveAttribute("data-split","true")
    const guard = phone.locator('.ctrl-volleyball-jump')
    await expect(guard).toHaveText('BLOQUEAR')
    await expect(page.getByTestId('match-arena').locator('canvas[aria-hidden="true"]')).toBeVisible()
    expect((await guard.boundingBox())!.height).toBeGreaterThan(560)
    await phone.mouse.move(150, 350)
    await phone.mouse.down()
    await expect(guard).toHaveText('EN GUARDIA')
    const board = page.locator('.ring-hud section').last()
    await expect(board).toHaveAttribute('data-guard', 'true')
    await guard.dispatchEvent('pointercancel')
    await expect(board).toHaveAttribute('data-guard', 'false')
    await phone.mouse.up()
    await page.getByRole('button', { name: 'Corte lateral', exact: true }).click()
    await expect(page.locator('.ring-hud section').first().locator('b')).not.toHaveText('0 PTS')
    const points = page.locator('.ring-hud section').first().locator('b')
    const before = await points.innerText()
    await page.evaluate(() => window.forcePairingFault!(true))
    await expect(page.getByText('Partida en pausa', { exact: true })).toBeVisible()
    await expect(page.getByRole('button', { name: 'Reanudar' })).toBeDisabled()
    await page.evaluate(() => window.forcePairingFault!(false))
    await expect(page.getByText('Partida en pausa', { exact: true })).toBeHidden()
    await expect(guard).toBeVisible()
    await expect(points).toHaveText(before)
  } finally {
    await mobile.close()
  }
})
