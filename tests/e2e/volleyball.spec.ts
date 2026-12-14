import { expect,test } from '@playwright/test'
import { pairPhone } from './pairPhone'

test('plays a beach-volleyball point with a score that hides at serve and reports OUT',async ({page})=>{
  const faults: string[]=[]
  page.on('pageerror',error=>faults.push(error.message))
  // Keep the timing assertion independent of software GPU throughput in CI.
  await page.addInitScript(()=>{
    const getContext=HTMLCanvasElement.prototype.getContext
    HTMLCanvasElement.prototype.getContext=function(this:HTMLCanvasElement,type:string,...args:unknown[]){
      return type.startsWith('webgl') ? null : Reflect.apply(getContext,this,[type,...args])
    } as typeof getContext
  })
  await page.goto('./')
  await page.getByRole('button',{name:'Voleibol',exact:true}).click()
  await page.getByLabel('Puntos para ganar').selectOption('5')
  await page.getByRole('button',{name:'Comenzar partida'}).click()
  await page.getByRole('button',{name:'Diagnóstico'}).click()
  const board=page.getByTestId('volleyball-scoreboard')
  await expect(board).toHaveAttribute('data-hidden','false')
  const diagnostic=page.getByTestId('volleyball-player-diagnostic')
  await expect(diagnostic).toHaveAttribute('data-role','serve')
  await expect(diagnostic.getByText('Separación entre balón y superficie')).toBeVisible()
  await expect(diagnostic.getByText('Extensión de hombro a dedos', {exact:false})).toBeVisible()
  await expect(board.getByText('A 5')).toBeVisible()
  for(const width of [1100,390]){
    await page.setViewportSize({width,height:790})
    const columns=await board.locator('.tennis-score-side').evaluateAll(sides=>sides.map(side=>{
      const {x,width,height}=side.getBoundingClientRect()
      return {x,width,height,points:side.querySelector('b')!.getBoundingClientRect().width}
    }))
    expect(columns[0].width).toBeCloseTo(columns[1].width,0)
    expect(columns[0].height).toBe(columns[1].height)
    expect(columns[0].points).toBe(columns[1].points)
  }
  const power=page.getByRole('slider',{name:'Potencia',exact:true})
  const aim=page.getByRole('slider',{name:'Dirección',exact:true})
  await power.press('End')
  await expect(power).toHaveValue('1')
  await aim.press('Home')
  await expect(aim).toHaveValue('-1')
  // Record the transient UI states while the point is played. Reading the
  // diagnostic panel can take longer than the OUT call on a loaded runner.
  await page.evaluate(()=>{
    const watch=(id:string,attr:string,value:string)=>{
      const element=document.querySelector(`[data-testid="${id}"]`)!
      const observer=new MutationObserver(records=>{
        if (element.getAttribute(attr)===value || records.some(record=>record.oldValue===value)) {
          element.setAttribute('data-test-observed','true')
          observer.disconnect()
        }
      })
      observer.observe(element,{attributes:true,attributeFilter:[attr],attributeOldValue:true})
    }
    watch('volleyball-scoreboard','data-hidden','true')
    watch('tennis-bounce-call','data-call','out')
  })
  await page.getByRole('button',{name:'Saque por arriba',exact:true}).click()
  await expect(board).toHaveAttribute('data-test-observed','true')
  await expect(page.getByTestId('volleyball-impact')).toHaveAttribute('data-kind','overhand')
  await expect(page.getByText('Palma en el impacto respecto al centro XYZ', {exact:false})).toBeVisible()
  await expect(page.getByTestId('tennis-bounce-call')).toHaveAttribute('data-test-observed','true')
  await expect(board).toHaveAttribute('data-hidden','false')
  await expect(board.locator('b').last()).toHaveText('1')
  expect(faults).toEqual([])
})

test('puts linked volleyball controllers on the chosen teams and shares two cameras across four phones',async ({page,browser})=>{
  test.setTimeout(120_000)
  const contexts=await Promise.all(Array.from({length:4},()=>browser.newContext({viewport:{width:390,height:844}})))
  try {
    const phones=await Promise.all(contexts.map(context=>context.newPage()))
    for (const phone of phones) await phone.addInitScript(()=>{
      const state=Object.assign(window,{volleyballPulses:[] as number[]})
      Object.defineProperty(navigator,'vibrate',{configurable:true,value:(pulse:number)=>{state.volleyballPulses.push(pulse);return true}})
    })
    const pulses=()=>Promise.all(phones.map(phone=>phone.evaluate(()=> (Reflect.get(window,'volleyballPulses') ?? []) as number[])))
    const names=['Ari','Bailey','Casey','Dani']
    const link=async (i:number)=>{
      await pairPhone(page,phones[i],i>0)
      await phones[i].getByLabel('Alias',{exact:true}).fill(names[i])
      await phones[i].getByRole('button',{name:'Solo táctil'}).click()
    }
    await page.goto('./')
    await link(0)
    await link(1)
    const start=async (allies=false)=>{
      await page.getByRole('button',{name:'Voleibol',exact:true}).click()
      if (allies) await page.getByLabel('Distribución de humanos').selectOption('together')
      await page.getByRole('button',{name:'Comenzar partida'}).click()
    }
    const leave=async ()=>{
      await page.getByRole('button',{name:'Pausar',exact:true}).click()
      await page.getByRole('button',{name:'Salir de la partida'}).click()
    }
    const arena=page.getByTestId('match-arena')
    const score=page.getByTestId('volleyball-scoreboard')
    await start(true)
    await expect(arena).toHaveAttribute('data-court-layout','single')
    await expect(score.locator('b').first()).toHaveText('0')
    await expect(score.getByText('Ari',{exact:true})).toBeVisible()
    await expect(score.getByText('Bailey',{exact:true})).toBeVisible()
    await phones[0].bringToFront()
    await phones[0].getByRole('button',{name:'Ajustes del mando'}).click()
    await phones[0].getByRole('button',{name:'Diagnóstico y sensibilidad'}).click()
    const feedback=phones[0].getByRole('checkbox',{name:'Respuesta al contacto (vibración o destello)'})
    await feedback.uncheck()
    await page.getByRole('button',{name:'Diagnóstico'}).click()
    await phones[0].getByRole('button',{name:'Saque por arriba',exact:true}).click()
    await expect(page.getByTestId('volleyball-impact')).toHaveAttribute('data-kind','overhand')
    expect(await pulses()).toEqual([[],[],[],[]])
    await feedback.check()
    await leave()
    await start()
    await expect(arena).toHaveAttribute('data-court-layout','columns')
    await expect(page.getByRole('region',{name:'Vista de Ari'})).toBeVisible()
    await expect(page.getByRole('region',{name:'Vista de Bailey'})).toBeVisible()
    await leave()
    await link(2)
    await link(3)
    await start()
    await expect(page.getByRole('region',{name:'Vista de Ari / Casey'})).toBeVisible()
    await expect(page.getByRole('region',{name:'Vista de Bailey / Dani'})).toBeVisible()
    await phones[0].bringToFront()
    await phones[0].getByRole('button',{name:'Saque por arriba',exact:true}).click()
    await expect(score).toHaveAttribute('data-hidden','true')
    await page.setViewportSize({width:540,height:800})
    await expect(arena).toHaveAttribute('data-court-layout','stacked')
    await expect(score.locator('b').first()).toHaveText('1')
    await expect.poll(async()=> (await pulses()).map(p=>p.length)).toEqual([1,0,0,0])
    expect([10,14,19,24,28]).toContain((await pulses())[0][0])
  } finally { await Promise.all(contexts.map(context=>context.close())) }
})

test('a linked volleyball controller sends exactly one jump on press while sensors stay active',async ({page,browser,browserName})=>{
  test.setTimeout(90_000)
  const nativeTouch=browserName==='chromium'
  const context=await browser.newContext({viewport:{width:390,height:844},hasTouch:nativeTouch,isMobile:nativeTouch})
  try {
    const phone=await context.newPage()
    await phone.addInitScript(()=>{
      class Permission { static requestPermission() { return Promise.resolve('granted') } }
      for (const sensor of ['DeviceMotionEvent','DeviceOrientationEvent'])
        Object.defineProperty(window,sensor,{configurable:true,value:Permission})
      const state=Object.assign(window,{pitch:0,jumpSends:0,jumpVibrations:0})
      Object.defineProperty(navigator,'vibrate',{configurable:true,value:()=>{state.jumpVibrations++; return true}})
      const send=RTCDataChannel.prototype.send
      RTCDataChannel.prototype.send=function(this:RTCDataChannel,data:Parameters<RTCDataChannel['send']>[0]){
        if (typeof data==='string') {
          const packet=JSON.parse(data)
          if (packet.t==='action' && packet.action.kind==='jump') state.jumpSends++
        }
        Reflect.apply(send,this,[data])
      } as RTCDataChannel['send']
      setInterval(()=>{
        window.dispatchEvent(Object.assign(new Event('deviceorientation'),{alpha:0,beta:state.pitch,gamma:0,absolute:false}))
      },16)
    })
    await page.goto('./')
    await pairPhone(page,phone)
    await phone.getByRole('button',{name:'Activar sensores'}).click()
    await expect(phone.getByText('Calibrado',{exact:true})).toBeVisible()
    await page.getByRole('button',{name:'Voleibol',exact:true}).click()
    await page.getByRole('button',{name:'Comenzar partida'}).click()
    await page.getByRole('button',{name:'Diagnóstico'}).click()
    await phone.bringToFront()
    await phone.getByRole('button',{name:'Ajustes del mando'}).click()
    await phone.getByRole('button',{name:'Diagnóstico y sensibilidad'}).click()
    const orientation=phone.getByText('Orientación relativa', {exact:false})
    await expect(orientation).toBeAttached()
    const beforePose=await orientation.textContent()
    await phone.getByRole('button',{name:'Cerrar ajustes'}).click()
    const jump=phone.getByRole('button',{name:'SALTAR',exact:true})
    await expect(jump).toBeVisible()
    await jump.scrollIntoViewIfNeeded()
    const button=(await jump.boundingBox())!
    expect(button.height).toBeGreaterThan(844*.75)
    expect(button.width).toBeGreaterThan(390*.85)
    const vibrationCount=()=>phone.evaluate(()=>Number(Reflect.get(window,'jumpVibrations')))
    const jumpCount=()=>phone.evaluate(()=>Number(Reflect.get(window,'jumpSends')))
    const before=await vibrationCount()
    await jump.dispatchEvent('pointerdown',{pointerType:'touch',button:0,isPrimary:false})
    expect(await vibrationCount()).toBe(before)
    const cdp=nativeTouch ? await context.newCDPSession(phone) : undefined
    if(cdp) {
      await cdp.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{x:button.x+button.width/2,y:button.y+button.height/2}]})
    } else {
      await jump.hover()
      await phone.mouse.down()
    }
    await expect.poll(jumpCount).toBe(1)
    const player=page.getByTestId('volleyball-player-diagnostic')
    await expect(player).toHaveAttribute('data-jump','serve')
    await expect(page.getByTestId('volleyball-scoreboard')).toHaveAttribute('data-hidden','true')
    await expect(player.getByText('Palma inicial y actual XYZ',{exact:false})).toBeVisible()
    await expect(player.getByText('Activación de palma (reloj de partida)',{exact:false})).toHaveText(/— s/)
    const sentAt=await player.getAttribute('data-jump-at')
    await phone.evaluate(()=>Reflect.set(window,'pitch',24))
    await expect.poll(()=>orientation.textContent()).not.toBe(beforePose)
    expect(await vibrationCount()).toBe(before)
    if(cdp) await cdp.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]})
    else await phone.mouse.up()
    await expect(phone.getByText('Calibrado',{exact:true})).toBeVisible()
    expect(await vibrationCount()).toBe(before)
    expect(await jumpCount()).toBe(1)
    await expect(player).toHaveAttribute('data-jump-at',sentAt!)
  } finally { await context.close() }
})
