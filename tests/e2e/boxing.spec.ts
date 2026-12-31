import { test, expect } from '@playwright/test'

test('boxing starts locally without a camera, responds to controls and resumes', async ({ page }, info) => {
  const errors: string[] = []
  page.on('pageerror', (e) => errors.push(e.message))
  await page.goto('./')
  const camera = page.getByRole('button', { name: 'Cámara ON', exact: true })
  const sport = page.getByRole('button', { name: 'Boxeo', exact: true })
  await expect(sport).toBeVisible()
  if (await camera.isVisible()) await camera.click()
  await sport.click()
  await page.getByRole('button', { name: 'Entrenamiento' }).click()
  await page.getByRole('button', { name: 'Comenzar partida' }).click()
  const hud = page.locator('.ring-hud')
  await expect(hud.locator('section')).toHaveCount(2)
  await expect(hud.locator('.ring-clock')).toContainText('ASALTO 1')
  // Record the transient energy change even on slow software renderers.
  const energy = hud.locator('section').first().locator('.ring-energy i')
  await energy.evaluate((bar) => {
    const observer = new MutationObserver(() => {
      if (parseFloat(bar.style.width) < 100) {
        bar.dataset.spent = 'yes'
        observer.disconnect()
      }
    })
    observer.observe(bar, { attributes: true, attributeFilter: ['style'] })
  })
  await page.getByRole('button', { name: 'Jab', exact: true }).click()
  await expect(energy).toHaveAttribute('data-spent', 'yes')
  await info.attach('boxing', {
    body: await page.getByTestId('match-arena').screenshot(),
    contentType: 'image/png',
  })
  await page.getByRole('button', { name: 'Pausar' }).click()
  await page.getByRole('button', { name: 'Reanudar' }).click()
  await expect(hud).toBeVisible()
  await page.getByRole('button', { name: 'Diagnóstico' }).click()
  const panel = page.getByTestId('boxing-gestures')
  await expect(panel).toContainText('Derecha')
  await expect(panel).toContainText('Izquierda')
  await expect(panel).toContainText('Confianza')
  expect(errors).toEqual([])
})
