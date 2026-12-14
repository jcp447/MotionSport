import {expect,test} from '@playwright/test'
import {pairPhone} from './pairPhone'

test('linked bowling keeps the arm at rest until motion and cancels an interrupted grip',async({page,browser})=>{
  test.setTimeout(105_000)
  await page.addInitScript(()=>{
    const get=HTMLCanvasElement.prototype.getContext
    HTMLCanvasElement.prototype.getContext=function(this:HTMLCanvasElement,type:string,...args:unknown[]){
      return type.startsWith('webgl') ? null : Reflect.apply(get,this,[type,...args])
    } as typeof get
  })
  const context=await browser.newContext({viewport:{width:390,height:844}})
  try {
    const phone=await context.newPage()
    await phone.addInitScript(()=>{
      class Permission {static requestPermission(){return Promise.resolve('granted')}}
      for(const name of ['DeviceMotionEvent','DeviceOrientationEvent']) Object.defineProperty(window,name,{configurable:true,value:Permission})
      const state=Object.assign(window,{bowlAccel:0, releases:0, vibrates:0})
      Object.defineProperty(navigator,'vibrate',{configurable:true,value:()=>{state.vibrates++;return true}})
      const send=RTCDataChannel.prototype.send
      RTCDataChannel.prototype.send=function(this:RTCDataChannel,data:string|Blob|ArrayBuffer|ArrayBufferView<ArrayBuffer>){
        if(typeof data==='string'){
          const packet=JSON.parse(data)
          if(packet.t==='action' && packet.action.kind==='roll') state.releases++
        }
        return Reflect.apply(send,this,[data])
      }
      setInterval(()=>{
        const y=state.bowlAccel
        window.dispatchEvent(Object.assign(new Event('deviceorientation'),{alpha:0,beta:0,gamma:0}))
        window.dispatchEvent(Object.assign(new Event('devicemotion'),{
          acceleration:{x:0,y,z:0},accelerationIncludingGravity:{x:0,y,z:9.81},
          rotationRate:{alpha:0,beta:0,gamma:0}
        }))
      },17)
    })
    await page.goto('./')
    await pairPhone(page,phone)
    await page.getByRole('button',{name:'Bolos',exact:true}).click()
    await page.getByRole('button',{name:'Comenzar partida'}).click()
    await page.getByRole('button',{name:'Diagnóstico'}).click()
    await phone.bringToFront()
    await phone.getByRole('button',{name:'Activar sensores'}).click()
    const grip=phone.getByRole('button',{name:/Mantén para sujetar la bola/})
    await expect(grip).toBeEnabled()
    await expect(phone.getByRole('button',{name:'Mover a la izquierda'})).toBeVisible()
    await expect(phone.getByRole('button',{name:'Girar a la derecha'})).toBeVisible()
    await expect(phone.getByRole('button',{name:'Recalibrar'})).toHaveCount(0)
    await phone.getByRole('button',{name:'Ajustes del mando'}).click()
    await expect(phone.getByRole('button',{name:'Recalibrar'})).toBeVisible()
    await phone.getByRole('button',{name:'Cerrar ajustes'}).click()
    const size=await grip.evaluate(el=>el.getBoundingClientRect().height/innerHeight)
    expect(size).toBeCloseTo(.75,1)
    const phase=page.getByTestId('bowling-phase')
    const board=page.getByTestId('bowling-scoreboard')
    await grip.hover()
    await phone.mouse.down()
    await expect(phase).toHaveText('grip')
    await expect(board).toHaveAttribute('data-hidden','false')
    await phone.evaluate(()=>Reflect.set(window,'bowlAccel',-12))
    await expect(phase).toHaveText('backswing')
    await phone.evaluate(()=>Reflect.set(window,'bowlAccel',17))
    await expect(phase).toHaveText('forward')
    await phone.locator('.ctrl-bowl-grip').dispatchEvent('pointercancel')
    await phone.mouse.up()
    await phone.evaluate(()=>Reflect.set(window,'bowlAccel',0))
    await expect(phase).toHaveText('aim')
    expect(await phone.evaluate(()=>Reflect.get(window,'releases'))).toBe(0)
    await grip.hover()
    await phone.mouse.down()
    await expect(phase).toHaveText('grip')
    await phone.evaluate(()=>Reflect.set(window,'bowlAccel',-12))
    await expect(phase).toHaveText('backswing')
    await phone.evaluate(()=>Reflect.set(window,'bowlAccel',17))
    await expect(phase).toHaveText('forward')
    await phone.mouse.up()
    await phone.evaluate(()=>Reflect.set(window,'bowlAccel',0))
    await expect(phase).toHaveText('rolling')
    expect(await phone.evaluate(()=>Reflect.get(window,'releases'))).toBe(1)
    expect(await phone.evaluate(()=>Reflect.get(window,'vibrates'))).toBe(1)
    await expect(board).toHaveAttribute('data-hidden','false')
    await expect(board.locator('.bowl-balls').first()).toHaveText(/[0-9X–]/)
  } finally {await context.close()}
})
