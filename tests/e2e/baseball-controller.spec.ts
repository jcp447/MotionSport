import { expect, test } from '@playwright/test'
import { Vector3 } from 'three'
import { flatPhone } from '../../src/motion/grip'
import { pairPhone } from './pairPhone'

declare global {
  interface Window { baseballImu: { drive: number } }
}

test('two baseball phones calibrate in the match and gesture and touch pitches reach the shared scoreboard', async ({ browser, page }) => {
  test.setTimeout(90_000)
  // Keep the pairing and sensor timing independent of headless software rasterization.
  await page.addInitScript(() => {
    const getContext = HTMLCanvasElement.prototype.getContext
    HTMLCanvasElement.prototype.getContext = function(this: HTMLCanvasElement, type: string, ...args: unknown[]) {
      if (type.startsWith('webgl')) return null
      return Reflect.apply(getContext, this, [type, ...args])
    } as typeof getContext
  })
  const contexts = await Promise.all([0, 1].map(() => browser.newContext({ viewport: { width: 390, height: 844 } })))
  try {
    const [batter, pitcher] = await Promise.all(contexts.map(context => context.newPage()))
    const axis = new Vector3(0, -1, 0).applyQuaternion(flatPhone.clone().invert()).toArray()
    for (const phone of [batter, pitcher]) await phone.addInitScript(([x, y, z]) => {
      class Permission { static requestPermission() { return Promise.resolve('granted') } }
      for (const sensor of ['DeviceMotionEvent', 'DeviceOrientationEvent'])
        Object.defineProperty(window, sensor, { configurable: true, value: Permission })
      const imu = window.baseballImu = { drive: 0 }
      setInterval(() => {
        window.dispatchEvent(Object.assign(new Event('deviceorientation'), { alpha: 0, beta: 0, gamma: 0, absolute: false }))
        window.dispatchEvent(Object.assign(new Event('devicemotion'), {
          acceleration: { x: x * imu.drive, y: y * imu.drive, z: z * imu.drive },
          rotationRate: { alpha: 0, beta: 0, gamma: 0 },
        }))
      }, 16)
    }, axis)
    await page.goto('./')
    await pairPhone(page, batter)
    await pairPhone(page, pitcher, true)
    await page.getByRole('button', { name: 'Béisbol', exact: true }).click()
    await page.getByLabel('Entradas').selectOption('1')
    await page.getByRole('button', { name: 'Comenzar partida' }).click()

    await expect(page.getByTestId('match-arena')).toHaveAttribute('data-court-layout', 'single')
    const board = page.getByLabel('Marcador de béisbol')
    await expect(board).toContainText('Entrada 1')
    await expect(batter.getByText('Bateador · sigue el lanzamiento.', { exact: true })).toBeVisible()
    await expect(pitcher.getByText('Lanzador · baja el móvil para lanzar.', { exact: true })).toBeVisible()

    for (const phone of [batter, pitcher]) {
      await phone.getByRole('button', { name: 'Activar sensores' }).click()
      await expect(phone.getByText('Calibrado', { exact: true })).toBeVisible()
    }
    await expect(batter.getByRole('button',{name:'Recalibrar'})).toHaveCount(0)
    await batter.getByRole('button',{name:'Ajustes del mando'}).click()
    await expect(batter.getByRole('button',{name:'Recalibrar'})).toBeVisible()
    await batter.getByRole('button',{name:'Cerrar ajustes'}).click()
    for (const phone of [batter, pitcher]) {
      await expect(phone.getByRole('group', { name: 'Tipo de lanzamiento' })).toHaveCount(0)
      await expect(phone.getByRole('group', { name: 'Zona de lanzamiento' })).toHaveCount(0)
      await expect(phone.getByRole('button', { name: /^(Recta|Curva|Alto · Derecha)$/ })).toHaveCount(0)
    }
    await expect(pitcher.getByRole('button', { name: 'Golpear', exact: true })).toHaveCount(0)
    await expect(pitcher.getByRole('button', { name: 'Lanzar', exact: true })).toHaveCount(0)
    await page.getByRole('button', { name: 'Diagnóstico', exact: true }).click()
    const diagnostics = page.getByTestId('baseball-pitch-diagnostics')
    const drive = (value: number) => pitcher.evaluate(value => { window.baseballImu.drive = value }, value)
    const release = async () => {
      await drive(-7)
      try {
        await expect(diagnostics).toHaveAttribute('data-stage', 'windup')
        await drive(10)
        await expect(diagnostics).toHaveAttribute('data-stage', 'released')
      } finally { await drive(0) }
    }
    await expect(page.getByTestId("start-signal")).toBeHidden()
    await release()
    await expect(board.getByText('S 1', { exact: true })).toBeVisible()
    await expect(diagnostics).toContainText('Potencia')
    await pitcher.getByRole('button', { name: 'Ajustes del mando' }).click()
    await pitcher.getByRole('button', { name: 'Solo táctil' }).click()
    await pitcher.getByRole('button', { name: 'Cerrar ajustes' }).click()
    await expect(pitcher.getByRole('button', { name: /^(Recta|Curva|Alto · Derecha)$/ })).toHaveCount(0)
    const pitchButton = pitcher.getByRole('button', { name: 'Lanzar', exact: true })
    await expect(pitchButton).toBeVisible()
    await pitchButton.click()
    await expect(board.getByText('S 2', { exact: true })).toBeVisible()
  } finally {
    await Promise.all(contexts.map(context => context.close()))
  }
})
