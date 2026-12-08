import { expect, test } from '@playwright/test'
import { readFileSync } from 'node:fs'

const voice = JSON.parse(readFileSync(new URL('../../src/audio/tennisVoiceClips.json',import.meta.url),'utf8')) as
  {es: Record<string,number[]>}

declare global {
  interface Window {
    tennisSounds: {kind:'effect'|'voice'; at:number; offset:number; duration:number}[]
    tennisAudioSink?: OfflineAudioContext
  }
}

test('loads the offline announcer and schedules the strike, two bounces and point call',async ({page,browserName},info)=>{
  await page.addInitScript(useOfflineSink=>{
    // Let this serve bounce twice so the same point call is tested in every run.
    Math.random = () => .025
    // Headless Firefox in Linux can leave its hardware clock suspended even
    // after a trusted click. Use its native offline renderer for that project.
    if (useOfflineSink) {
      class TestAudioSink extends OfflineAudioContext {
        private readonly started = performance.now()
        constructor() {
          super(2,44100*30,44100)
          window.tennisAudioSink = this
        }
        get currentTime() { return (performance.now()-this.started)/1000 }
        get state(): AudioContextState { return 'running' }
        resume() { return Promise.resolve() }
      }
      window.AudioContext = TestAudioSink as unknown as typeof AudioContext
    }
    const getContext = HTMLCanvasElement.prototype.getContext
    HTMLCanvasElement.prototype.getContext = function(this:HTMLCanvasElement,kind:string,...args:unknown[]) {
      return kind.startsWith('webgl') ? null : Reflect.apply(getContext,this,[kind,...args])
    } as typeof getContext
    window.tennisSounds = []
    const start = AudioBufferSourceNode.prototype.start
    AudioBufferSourceNode.prototype.start = function(at?:number, offset?:number, duration?:number) {
      if (duration && this.buffer) {
        window.tennisSounds.push({kind:this.buffer.duration<=3 ? 'effect' : 'voice',at:at??0,offset:offset??0,duration})
      }
      Reflect.apply(start,this,arguments)
    }
  },browserName==='firefox')
  await page.goto('./')
  await page.getByRole('button',{name:'Tenis',exact:true}).click()
  const voiceFile = page.waitForResponse(response=>response.url().endsWith('/audio/tennis-es.mp3'))
  await page.getByRole('button',{name:'Comenzar partida'}).click()
  expect((await voiceFile).ok()).toBe(true)
  await expect.poll(()=>page.evaluate(()=>window.tennisSounds.some(s=>s.kind==='voice' && s.offset===0))).toBe(true)
  await page.getByRole('button',{name:'Saque',exact:true}).click()
  await expect(page.getByTestId('tennis-bounce-call').getByText('2nd Bounce',{exact:true})).toBeVisible()
  await expect.poll(async()=>page.evaluate(()=>window.tennisSounds.filter(s=>s.kind==='effect').length)).toBeGreaterThanOrEqual(4)
  const [bounceCall,point] = [voice.es.doubleBounce[0],voice.es['score-1-0'][0]]
  await expect.poll(()=>page.evaluate(expected=>window.tennisSounds.filter(s=>s.kind==='voice' && expected.includes(s.offset)).length,[bounceCall,point])).toBe(2).catch(async error=>{
    await info.attach('scheduled audio', {body:JSON.stringify(await page.evaluate(()=>window.tennisSounds)),contentType:'application/json'})
    throw error
  })
  const seen = await page.evaluate(()=>window.tennisSounds)
  const bounce = seen.find(event=>event.offset===bounceCall)!
  const score = seen.find(event=>event.offset===point)!
  expect(score.at).toBeGreaterThanOrEqual(bounce.at+bounce.duration)
  await page.getByRole('button',{name:'Pausar'}).click()
  await page.getByRole('slider',{name:'Locutor'}).fill('0')
  await expect(page.getByRole('slider',{name:'Locutor'})).toHaveValue('0')
  await expect(page.getByRole('slider',{name:'Efectos'})).toHaveValue('78')
  await expect(page.getByRole('slider',{name:'Ambiente'})).toHaveValue('19')
  if (browserName==='firefox') {
    const peak = await page.evaluate(async ()=>{
      const sample = (await window.tennisAudioSink!.startRendering()).getChannelData(0)
      return sample.reduce((peak,value)=>Math.max(peak,Math.abs(value)),0)
    })
    expect(peak).toBeGreaterThan(.03)
  }
})
