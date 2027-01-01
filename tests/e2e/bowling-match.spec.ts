import { characterCatalog } from '../../src/characters/catalog'
import { expect,test,type Page } from '@playwright/test'
import { pairPhone } from './pairPhone'

async function stableArena(page:Page) {
  await page.addInitScript(()=>{
    const getContext=HTMLCanvasElement.prototype.getContext
    HTMLCanvasElement.prototype.getContext=function(this:HTMLCanvasElement,type:string,...args:unknown[]){
      return type.startsWith('webgl') ? null : Reflect.apply(getContext,this,[type,...args])
    } as typeof getContext
  })
}

test('plays bowling with independent aim, a ten-frame card and a physical gutter',async({page})=>{
  await stableArena(page)
  const faults:string[]=[]
  page.on('pageerror',error=>faults.push(error.message))
  await page.setViewportSize({width:390,height:844})
  await page.goto('./')
  await page.getByRole('button',{name:'Bolos',exact:true}).click()
  await page.getByLabel('Rivales de IA').selectOption('1')
  await page.getByRole('button',{name:'Comenzar partida'}).click()
  await page.getByRole('button',{name:'Diagnóstico'}).click()
  const card=page.getByTestId('bowling-scoreboard')
  await expect(card).toBeVisible()
  expect(await card.getByRole('columnheader').count()).toBe(12)
  const opponent=card.getByRole('rowheader').nth(1)
  await expect(opponent).toBeVisible()
  const opponentName=await opponent.textContent()
  expect(characterCatalog.some(character=>character.name===opponentName)).toBe(true)
  const reading=page.getByTestId('bowling-aim-reading')
  await expect(reading).toHaveText('0.00 m · 0.00°')
  const move=page.getByRole('button',{name:'Mover a la derecha',exact:true})
  await expect(move).toBeEnabled()
  await move.scrollIntoViewIfNeeded()
  await page.mouse.move(...await move.boundingBox().then(box=>[box!.x+15,box!.y+15] as const))
  await page.mouse.down()
  await expect.poll(async()=>parseFloat(await reading.textContent()??'0')).toBeGreaterThan(.07)
  await page.mouse.up()
  await page.getByRole('button',{name:'Girar a la derecha',exact:true}).click()
  await expect(reading).toHaveText(/m · 0.26°/)
  await page.getByRole('slider',{name:'Dirección',exact:true}).press('End')
  const curtain=page.getByTestId('bowling-reset-fade')
  await curtain.evaluate(element=>{
    new MutationObserver(()=>{
      const fade=Number(element.style.opacity)
      if(fade===1) element.dataset.covered='true'
      else if(fade===0 && element.dataset.covered) element.dataset.revealed='true'
    }).observe(element,{attributes:true,attributeFilter:['style']})
  })
  await page.getByRole('button',{name:'Lanzar',exact:true}).click()
  await expect(card).toHaveAttribute('data-hidden','true')
  await expect(card).toHaveAttribute('data-hidden','false')
  await expect(card.locator('tbody tr').first().locator('.bowl-balls').first()).toHaveText('–')
  await expect(curtain).toHaveAttribute('data-covered','true')
  await expect(curtain).toHaveAttribute('data-revealed','true')
  await expect(curtain).toHaveCSS('opacity','0')
  expect(faults).toEqual([])
})

test('links two bowlers to one view and lets only the active phone deliver',async({page,browser})=>{
  test.setTimeout(100_000)
  await stableArena(page)
  const contexts=await Promise.all([0,1].map(()=>browser.newContext({viewport:{width:390,height:844}})))
  try {
    const phones=await Promise.all(contexts.map(ctx=>ctx.newPage()))
    await Promise.all(phones.map(stableArena))
    await page.goto('./')
    for(let i=0;i<2;i++){
      await pairPhone(page,phones[i],i>0)
      await phones[i].getByLabel('Alias',{exact:true}).fill(i===0?'Luz':'Noa')
      await phones[i].getByRole('button',{name:'Solo táctil'}).click()
    }
    await page.getByRole('button',{name:'Bolos',exact:true}).click()
    await page.getByRole('button',{name:'Comenzar partida'}).click()
    const card=page.getByTestId('bowling-scoreboard')
    await expect(card.getByText('Luz')).toBeVisible()
    await expect(card.getByText('Noa')).toBeVisible()
    await expect(page.getByTestId('match-arena')).toHaveAttribute('data-court-layout','single')
    const roll=phones.map(p=>p.getByRole('button',{name:'Lanzar',exact:true}))
    await expect(roll[1]).toBeDisabled()
    await expect(roll[0]).toBeEnabled()
    const activeRow=card.locator('tbody tr[data-active="true"]')
    await expect(activeRow).toContainText('Luz')
    await phones[0].bringToFront()
    // Put both deliveries in the same gutter without relying on pin randomness.
    for(let step=0;step<13;step++) await phones[0].getByRole('button',{name:'Mover a la derecha',exact:true}).click()
    for(let step=0;step<13;step++) await phones[0].getByRole('button',{name:'Girar a la derecha',exact:true}).click()
    for(let i=0;i<2;i++){
      await phones[0].bringToFront()
      await expect(roll[0]).toBeEnabled()
      await roll[0].click()
      // The console drives the simulation. WebKit can suspend a background
      // page while the two controller contexts are still responding.
      await page.bringToFront()
      await expect(card).toHaveAttribute('data-hidden','true')
      await expect(card).toHaveAttribute('data-hidden','false')
      // The card reappears during the result, before the next bowler is ready.
      await expect(activeRow).toContainText(i===0?'Luz':'Noa')
    }
    await expect(roll[1]).toBeEnabled()
    await expect(roll[0]).toBeDisabled()
    await expect(activeRow).toContainText('Noa')
  } finally {await Promise.all(contexts.map(ctx=>ctx.close()))}
})
