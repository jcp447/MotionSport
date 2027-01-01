import { expect,it } from 'vitest'
import { createGame } from '../src/games/bowling'

it('resolves small changes around the pocket deterministically',async()=>{
  async function shot(aim:number,power:number,spin:number,shift=0){
    const game=await createGame({sport:'bowling',players:[{id:'one',name:'Sol',color:'#bdf458'}],mode:'quick',difficulty:'normal',doubles:false})
    try{
      for(let i=0;i<Math.abs(shift);i++)
        game.act(0,{kind:'bowl-shift',power:0,aim:Math.sign(shift),spin:0})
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
  // Compare identical speeds on a centre line and mirrored pocket entries.
  // Nine boards of offset plus moderate spin, aimed from empty-lane traces.
  const deliveries = [[.67,.0214],[.75,.0079],[.83,-.0019],[.92,-.0495]]
  let centre = 0
  for(const [power] of deliveries) centre += Number(await shot(0,power,0) === 10)
  for(const side of [-1,1]) {
    let pocket = 0
    for(const [power,aim] of deliveries)
      pocket += Number(await shot(side*aim,power,-side*.34,side*9) === 10)
    expect(pocket).toBeGreaterThan(centre)
  }
},150_000)
