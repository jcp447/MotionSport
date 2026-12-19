import { expect,it } from 'vitest'
import { createGame } from '../src/games/bowling'

it('resolves small changes around the pocket deterministically',async()=>{
  async function shot(aim:number,power:number,spin:number){
    const game=await createGame({sport:'bowling',players:[{id:'one',name:'Sol',color:'#bdf458'}],mode:'quick',difficulty:'normal',doubles:false})
    try{
      game.act(0,{kind:'roll',aim,power,spin,loft:0})
      for(let i=0;i<100;i++){
        game.step(.15)
        const state=game.frame().bowling!
        if(state.phase==='result')return state.knocked
      }
      throw Error('unresolved roll')
    }finally{game.dispose?.()}
  }
  const scores=[]
  for(const power of [.62,.86,1])for(const spin of [-.32,0,.32])for(let i=-3;i<=3;i++)
    scores.push(await shot(i*.045,power,spin))
  expect(await shot(0,.62,-.32)).toBe(scores[3])
  console.log('Pocket',scores.filter(n=>n===10).length,scores.length,scores.join(','))
  expect(new Set(scores).size).toBeGreaterThan(2)
  expect(scores).toContain(10)
},90_000)
