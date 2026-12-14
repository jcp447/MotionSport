import { expect, type Page } from '@playwright/test'

async function readPairingCode(page: Page) {
  await page.getByText('Compartir como texto', { exact: true }).click()
  return page.getByRole('textbox', { name: 'Código completo' }).inputValue()
}

export async function pairPhone(consolePage: Page, phone: Page, additional = false) {
  await consolePage.getByRole('button', { name: 'Usar como consola' }).click()
  if (additional) await consolePage.getByRole('button', { name: 'Añadir mando' }).click()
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
