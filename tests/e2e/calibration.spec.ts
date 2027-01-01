import { expect,test } from '@playwright/test'

// Run the actual game, camera pipeline and input gate with repeatable 13 Hz joints.
test('a live arena freezes until calibrated and counts in again after a sustained loss',async({page,browserName})=>{
  test.skip(browserName!=='chromium','Synthetic camera and worker')
  await page.addInitScript(()=>{
    const canvas=document.createElement('canvas')
    canvas.width=320;canvas.height=240
    const ctx=canvas.getContext('2d')!
    setInterval(()=>ctx.fillRect(0,0,320,240),60)
    Object.defineProperty(navigator,'mediaDevices',{value:{getUserMedia:async()=>canvas.captureStream(16)}})
    const get=HTMLCanvasElement.prototype.getContext
    HTMLCanvasElement.prototype.getContext=new Proxy(get,{apply(target,self,args){
      return args[0].startsWith('webgl')?null:Reflect.apply(target,self,args)
    }})
    class Poses {
      onmessage?:(e:{data:unknown})=>void
      postMessage({image,time}:{image?:ImageBitmap;time:number}){
        if(!image){this.onmessage?.({data:{ready:true,delegate:'CPU'}});return}
        image.close()
        const state=document.body.dataset.signal
        const world=Array.from({length:33},()=>({x:0,y:0,z:0,visibility:.99}))
        for(let i=0;i<2;i++)for(const [j,x,y] of [[11,.18,-.5],[13,.28,-.35],[15,.34,i&&state==='up'?-.98:-.22],[23,.11,0],[25,.11,.4],[27,.11,.8]]){
          world[j+i]={...world[j],x:i?-x:x,y}
        }
        const body={world,image:world.map(p=>({...p,x:.5+p.x*.4,y:.56+p.y*.4}))}
        setTimeout(()=>this.onmessage?.({data:{time,inference:1,people:state?[body]:[]}}),8)
      }
      terminate(){}
    }
    const original=window.Worker
    window.Worker=new Proxy(original,{construct(target,args){
      return String(args[0]).endsWith('body/pose.js')?new Poses():Reflect.construct(target,args)
    }})
  })
  await page.goto('./')
  await page.getByRole('button',{name:'Boxeo',exact:true}).click()
  await page.getByRole('button',{name:'Comenzar partida'}).click()
  const gate=page.getByTestId('start-signal'),clock=page.getByRole('timer'),jab=page.getByRole('button',{name:'Jab',exact:true})
  const signal=(state:string)=>page.evaluate(value=>document.body.dataset.signal=value,state)
  await expect(gate).toContainText('Levanta')
  await expect(jab).toBeDisabled()
  const initial=await clock.getAttribute('aria-label')
  // Observe each actual DOM transition. Exponential locator retries can
  // otherwise skip an entire digit on a busy software renderer.
  const countIn=async (frozen:string|null)=>{
    const seen=await page.evaluate(()=>new Promise<{text:string;clock:string|null;disabled:boolean}[]>(resolve=>{
      const observed:{text:string;clock:string|null;disabled:boolean}[]=[]
      const observer=new MutationObserver(()=>{
        const text=document.querySelector('[data-testid=start-signal] strong')?.textContent
        if(!text||observed.at(-1)?.text===text)return
        const jab=[...document.querySelectorAll('button')].find(btn=>btn.textContent==='Jab')
        observed.push({text,clock:document.querySelector('[role=timer]')!.getAttribute('aria-label'),disabled:!!jab?.disabled})
        if(text==='¡YA!'){observer.disconnect();resolve(observed)}
      })
      observer.observe(document.querySelector('[data-testid=match-arena]')!,{subtree:true,childList:true})
      document.body.dataset.signal='up'
    }))
    expect(seen).toEqual(['3','2','1','¡YA!'].map(text=>({text,clock:frozen,disabled:true})))
  }
  await countIn(initial)
  await expect(jab).toBeEnabled()
  await signal('down')
  await expect(clock).not.toHaveAttribute('aria-label',initial!)
  await signal('')
  await page.waitForTimeout(330)
  await expect(jab).toBeEnabled()
  await expect(gate).toContainText('Seguimiento perdido')
  const before=await clock.getAttribute('aria-label')
  await signal('down')
  await expect(gate).toContainText('Levanta')
  await countIn(before)
  await expect(jab).toBeEnabled()
  await expect(clock).not.toHaveAttribute('aria-label',before!)
})
