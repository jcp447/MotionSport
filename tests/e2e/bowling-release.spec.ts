import { expect, test } from '@playwright/test'

declare global {
  interface Window { bowlingTestAcceleration: number }
}

test('the mobile bowling controller rolls only on a timed release', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await page.addInitScript(() => {
    Object.defineProperty(window, 'DeviceMotionEvent', {
      configurable: true, value: class { static requestPermission() { return Promise.resolve('granted') } }
    })
    window.bowlingTestAcceleration = 0
    setInterval(() => {
      const a = window.bowlingTestAcceleration
      const event = Object.assign(new Event('devicemotion'), {
        acceleration: { x: 0, y: 0, z: a },
        accelerationIncludingGravity: { x: 0, y: 9.81, z: a },
        rotationRate: { beta: 0, gamma: 0, alpha: a * 8 },
      })
      window.dispatchEvent(event)
    }, 17)
  })
  await page.goto('./#controller')
  await page.getByLabel('Probar controles de').selectOption('bowling')
  await page.getByRole('button', { name: 'Activar sensores' }).click()
  const grip = page.getByRole('button', { name: 'Mantén para sujetar la bola' })
  await expect(grip).toBeEnabled()
  const log = page.locator('.ctrl-action-log')
  await grip.click()
  await expect(page.getByText('Suelta el botón durante el balanceo para lanzar.')).toBeVisible()

  await grip.hover()
  await page.mouse.down()
  await expect(page.getByRole('button', { name: 'Balancea y suelta' })).toBeVisible()
  await page.evaluate(() => new Promise<void>(resolve => {
    window.bowlingTestAcceleration = 17
    setTimeout(resolve, 120)
  }))
  await expect(log).toHaveText('Acciona un botón o realiza un gesto.')
  await page.mouse.up()
  await page.evaluate(() => { window.bowlingTestAcceleration = 0 })
  await expect(log).toContainText(/Lanzar · \d+% · Local/)
})

test('rejects a backwards release after the shared flat calibration', async ({page})=>{
  await page.addInitScript(()=>{
    class Permission {static requestPermission(){return Promise.resolve('granted')}}
    for(const name of ['DeviceMotionEvent','DeviceOrientationEvent'])
      Object.defineProperty(window,name,{configurable:true,value:Permission})
    window.bowlingTestAcceleration=0
    setInterval(()=>{
      const a=window.bowlingTestAcceleration
      window.dispatchEvent(Object.assign(new Event('deviceorientation'),{alpha:0,beta:0,gamma:0}))
      window.dispatchEvent(Object.assign(new Event('devicemotion'),{
        acceleration:{x:0,y:a,z:0},accelerationIncludingGravity:{x:0,y:a,z:9.81},
        rotationRate:{alpha:0,beta:0,gamma:0}
      }))
    },17)
  })
  await page.goto('./#controller')
  await page.getByLabel('Probar controles de').selectOption('bowling')
  await page.getByRole('button',{name:'Activar sensores'}).click()
  const grip=page.getByRole('button',{name:'Mantén para sujetar la bola'})
  await expect(grip).toBeEnabled()
  const log=page.locator('.ctrl-action-log')
  const roll=async(value:number)=>{
    await grip.hover()
    await page.mouse.down()
    await page.evaluate(a=>new Promise<void>(resolve=>{
      window.bowlingTestAcceleration=a
      setTimeout(resolve,150)
    }),value)
    await page.mouse.up()
    await page.evaluate(()=>{window.bowlingTestAcceleration=0})
  }
  await roll(-13)
  await expect(log).not.toContainText('Lanzar')
  await expect(page.getByText('Suelta el botón durante el balanceo para lanzar.')).toBeVisible()
  await roll(13)
  await expect(log).toContainText(/Lanzar · \d+% · Local/)
})
