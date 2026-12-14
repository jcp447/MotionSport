import { expect,test,type Page } from '@playwright/test'
import { pairPhone } from './pairPhone'

async function openStudio(page:Page) {
  await page.getByRole('button',{name:/Mi personaje/}).click()
  const dialog=page.getByRole('dialog',{name:'Mi personaje'})
  await expect(dialog).toBeVisible()
  return dialog
}

test('creates, saves, reloads and deletes a mobile character',async({page})=>{
  await page.setViewportSize({width:390,height:844})
  await page.goto('./#controller')
  let studio=await openStudio(page)
  await studio.getByLabel('Catálogo').selectOption({label:'Celia'})
  await studio.getByLabel('Nombre del personaje').fill('Bitácora')
  await studio.getByLabel('Mano dominante').selectOption('left')
  await studio.getByText('Cabeza y pelo',{exact:true}).click()
  await studio.getByLabel('Forma de cabeza').selectOption({label:'Cuadrada'})
  await studio.getByLabel('Peinado').selectOption({label:'Coleta'})
  await studio.getByRole('button',{name:'Guardar y usar'}).click()
  await expect(studio.getByRole('status').filter({hasText:'Guardado'})).toBeVisible()
  await expect.poll(async()=>page.evaluate(()=>{
    const saved=JSON.parse(localStorage.getItem('motionsport:characters')!)
    return saved.profiles.find((p:{key:string})=>p.key===saved.selected).hand
  })).toBe('left')
  await page.reload()
  studio=await openStudio(page)
  await expect(studio.getByLabel('Nombre del personaje')).toHaveValue('Bitácora')
  await expect(studio.getByLabel('Mano dominante')).toHaveValue('left')
  await studio.getByRole('button',{name:'Crear personaje aleatorio'}).click()
  await studio.getByRole('button',{name:'Restablecer'}).click()
  await studio.getByText('Cabeza y pelo',{exact:true}).click()
  await expect(studio.getByLabel('Forma de cabeza')).toHaveValue('0')
  await studio.getByRole('button',{name:'Eliminar',exact:true}).click()
  await studio.getByRole('button',{name:'Confirmar eliminación'}).click()
  await expect(studio.getByRole('status').filter({hasText:'eliminado'})).toBeVisible()
  await studio.getByRole('button',{name:'Jugar con un personaje del catálogo'}).click()
  await expect(studio).toBeHidden()
  const assignment=page.getByRole('button',{name:/Mi personaje/}).locator('small')
  const automatic=await assignment.innerText()
  await page.reload()
  await expect(assignment).toHaveText(automatic)
})

test('links two distinct saved profiles and snapshots them for the match',async({page,browser})=>{
  test.setTimeout(100_000)
  const first=await browser.newContext({viewport:{width:393,height:873}})
  const second=await browser.newContext({viewport:{width:375,height:812}})
  try {
    const ana=await first.newPage(), leo=await second.newPage()
    for(const [phone,catalog,name] of [[ana,'Maia','Maia local'],[leo,'Dante','Dante local']] as const) {
      await phone.goto('./#controller')
      const studio=await openStudio(phone)
      await studio.getByLabel('Catálogo').selectOption({label:catalog})
      await studio.getByLabel('Nombre del personaje').fill(name)
      await studio.getByRole('button',{name:'Guardar y usar'}).click()
    }
    await page.goto('./')
    await pairPhone(page,ana)
    await pairPhone(page,leo,true)
    await page.getByRole('button',{name:'Tenis',exact:true}).click()
    const lineup=page.locator('.lineup')
    await expect(lineup).toContainText('Maia local')
    await expect(lineup).toContainText('Dante local')
    const lineupPortraits=lineup.locator('img.character-portrait')
    await expect(lineupPortraits).toHaveCount(2)
    for(const entry of await lineupPortraits.all()) await expect(entry).toHaveAttribute('src',/^data:image\/png/ )
    const profilePictures=await lineup.locator('img.character-portrait').evaluateAll(nodes=>nodes.map(node=>(node as HTMLImageElement).src))
    expect(profilePictures[0]).not.toBe(profilePictures[1])
    await page.getByRole('button',{name:'Comenzar partida'}).click()
    const scoreboard=page.getByTestId('tennis-scoreboard')
    await expect(scoreboard).toContainText('Maia local')
    await expect(scoreboard).toContainText('Dante local')
    const onCourt=await scoreboard.locator('img.character-portrait').evaluateAll(nodes=>nodes.map(node=>(node as HTMLImageElement).src))
    expect(onCourt.sort()).toEqual(profilePictures.sort())
    await ana.getByRole('button',{name:'Ajustes del mando'}).click()
    await ana.getByRole('button',{name:'Perfil de jugador'}).click()
    await ana.getByLabel('Alias',{exact:true}).fill('Cambio en sala')
    await expect(scoreboard).toContainText('Maia local')
  } finally { await first.close();await second.close() }
})
