import { expect, test } from '@playwright/test'

test('the tennis scoreboard opens between points and an out serve marks the bounce briefly', async ({page}) => {
  await page.setViewportSize({width:768,height:850})
  await page.goto('./')
  await page.getByRole('button',{name:'Tenis',exact:true}).click()
  await page.getByRole('button',{name:'Comenzar partida'}).click()
  const board = page.getByTestId('tennis-scoreboard')
  const call = page.getByTestId('tennis-bounce-call')
  await expect(board).toBeVisible()
  for (const team of [0,1]) {
    await expect(page.getByTestId('tennis-games-'+team).locator('i[data-won="false"]')).toHaveCount(6)
    await expect(page.getByTestId('tennis-points-'+team)).toHaveText('0')
  }

  await page.getByLabel('Dirección',{exact:true}).fill('-1')
  await page.getByRole('button',{name:'Saque',exact:true}).click()
  await expect(board).toHaveAttribute('data-hidden','true')
  await expect(call.getByText('OUT',{exact:true})).toBeVisible()
  const anchor = await call.evaluate(el => [parseFloat(el.style.left),parseFloat(el.style.top)])
  expect(anchor.every(v=>Number.isFinite(v) && v>0 && v<100)).toBe(true)
  await expect(board).toBeVisible()
  await expect(page.getByTestId('tennis-points-0')).toHaveText('0')
  await expect(call).toBeHidden()
})
