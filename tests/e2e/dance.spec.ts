import { expect, test } from '@playwright/test'

test('dance catalogue, four camera seats and controller requirement', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto('./')
  await page.getByRole('button', { name: 'Baile', exact: true }).click()
  await expect(page.locator('.tracks article')).toHaveCount(3)
  await page.locator('.d-options select').first().selectOption('camera')
  await page.locator('.d-options select').last().selectOption('4')
  await expect(page.locator('.d-roster input')).toHaveCount(4)
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(390)
  await page.getByLabel('Filtrar', { exact: true }).selectOption('3')
  await expect(page.locator('.d-go')).toContainText('Supernova')
  await expect(page.getByLabel('Guía 4')).toHaveValue('3')
  await page.getByLabel('Bailarines en escena').selectOption('3')
  await expect(page.getByLabel('Guía 4')).toHaveValue('0')
  await page.getByLabel('Guía 4').selectOption('2')
  await expect(page.getByLabel('Guía 4')).toHaveValue('2')
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(390)
  await page.locator('.d-options select').first().selectOption('hybrid')
  await expect(page.locator('.d-go')).toBeDisabled()
})

import { pairPhone } from './pairPhone'
test('a paired handset can calibrate, enter the dance stream and return to the lobby', async ({
  browser,
  page,
  browserName,
}) => {
  test.skip(browserName !== 'chromium', 'WebRTC with simulated motion')
  const phone = await browser.newPage({ viewport: { width: 390, height: 844 } })
  try {
    await phone.addInitScript(() => {
      class Permission {
        static requestPermission() {
          return Promise.resolve('granted')
        }
      }
      for (const sensor of ['DeviceMotionEvent', 'DeviceOrientationEvent'])
        Object.defineProperty(window, sensor, { configurable: true, value: Permission })
      setInterval(() => {
        window.dispatchEvent(
          Object.assign(new Event('deviceorientation'), { alpha: 0, beta: 0, gamma: 0, absolute: false }),
        )
        window.dispatchEvent(
          Object.assign(new Event('devicemotion'), {
            acceleration: { x: 0, y: 0, z: 0 },
            rotationRate: { alpha: 0, beta: 0, gamma: 0 },
          }),
        )
      }, 16)
    })
    await page.goto('./')
    await pairPhone(page, phone)
    await phone.getByRole('button', { name: 'Activar sensores' }).click()
    await page.getByRole('button', { name: 'Baile', exact: true }).click()
    await page.locator('.d-options select').first().selectOption('phone')
    await page.locator('.d-go').click()
    await expect(phone.getByText('Baile', { exact: true }).first()).toBeVisible()
    await expect(page.locator('.d-time')).toContainText(/0:0[2-9]/)
    await expect(page.locator('.d-hud')).not.toContainText('⚠')
    await page.getByRole('button', { name: 'Pausa', exact: true }).click()
    await page.getByRole('button', { name: 'Salir', exact: true }).click()
    await expect(page.locator('.tracks')).toBeVisible()
  } finally {
    await phone.close()
  }
})
