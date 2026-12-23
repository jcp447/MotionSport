import { describe,expect,it } from 'vitest'
import { Material,Vector3 } from 'three'
import { characterCatalog,randomAppearance } from '../src/characters/catalog'
import { appearance,bodyType,fields,normalizeAppearance,readTraits,updateTrait } from '../src/characters/profile'
import { readLibrary,saveCharacter,writeLibrary } from '../src/characters/library'
import { makeOpponentPicker } from '../src/games/courtRoster'
import { loadGame } from '../src/core/loadGame'
import type { Entity,GameConfig,SportId } from '../src/core/types'
import { normalizeProfile,readPacket } from '../src/net/wire'
import { Athlete } from '../src/render/actors'
import { solveArm } from '../src/motion/arm'
import { volleyballHands } from '../src/motion/volleyballHands'
import { bowlingArm } from '../src/motion/bowlingArm'

const config:GameConfig={sport:'tennis',players:[{id:'local',name:'Luz',color:'#ca775f',character:characterCatalog[0].character}],
  mode:'quick',difficulty:'normal',doubles:false,bowlingCpu:1}

describe('character data',()=>{
  it('keeps 32 named identities distinct and generates valid combinations',()=>{
    expect(new Set(characterCatalog.map(p=>p.name)).size).toBe(32)
    expect(new Set(characterCatalog.map(p=>JSON.stringify(p.character.d))).size).toBe(32)
    for(const entry of characterCatalog) expect(normalizeAppearance(entry.character)).toEqual(entry.character)
    const random=Array.from({length:240},()=>randomAppearance())
    expect(random.every(p=>normalizeAppearance(p)?.d.length===Object.keys(fields).length)).toBe(true)
    expect(new Set(random.map(p=>JSON.stringify(p))).size).toBe(240)
  })
  it('shuffles opponents while rejecting occupied appearances and names',()=>{
    const pick=makeOpponentPicker()
    const first=pick(config,4)
    const next=pick(config,4)
    expect(first).toHaveLength(3)
    expect(new Set([...first,...next].map(p=>p.id)).size).toBe(6)
    expect([...first,...next].every(p=>p.name!=='Luz'&&p.id!==config.players[0].character?.id)).toBe(true)
  })
  it('round-trips an appearance independently of pose and tolerates legacy peers',()=>{
    const edited=updateTrait(appearance({body:1}), 'height',4)
    const profile=normalizeProfile('Sol','#336644',true,bodyType(edited),edited)
    const hello=JSON.stringify({t:'hello',key:'a'.repeat(32),profile,poseVersion:1})
    expect(hello.length).toBeLessThan(350)
    expect(readPacket(hello)).toMatchObject({t:'hello',profile:{character:edited,calibrated:true}})
    expect(readPacket(JSON.stringify({t:'profile',profile:{ ...profile, character:{v:99,d:edited.d} }})))
      .toEqual({t:'profile',profile:{name:'Sol',color:'#336644',calibrated:true,avatar:'woman'}})
    expect(readPacket(JSON.stringify({t:'profile',profile:{ ...profile, character:{v:1,d:[...edited.d.slice(0,-1),-70]} }})))
      .toEqual({t:'profile',profile:{name:'Sol',color:'#336644',calibrated:true,avatar:'woman'}})
    expect(readTraits(edited).height).toBe(4)
  })
  it('saves, overwrites and restores profiles including handedness',()=>{
    const data=new Map<string,string>()
    const previous=Object.getOwnPropertyDescriptor(globalThis,'localStorage')
    Object.defineProperty(globalThis,'localStorage',{configurable:true,value:{getItem:(key:string)=>data.get(key),setItem:(k:string,v:string)=>data.set(k,v)}})
    try {
      const first=saveCharacter(readLibrary(),{name:'Sol',hand:'left',character:appearance({eyes:6})},'first')
      const second=saveCharacter(first,{name:'Mina',hand:'right',character:appearance({hair:11})},'second')
      const edited=saveCharacter(second,{name:'Sol 2',hand:'left',character:appearance({nose:7})},'first')
      expect(edited.profiles).toHaveLength(2)
      expect(writeLibrary(edited)).toBe(true)
      expect(readLibrary()).toEqual(edited)
      expect(readLibrary().profiles.find(p=>p.key==='first')?.hand).toBe('left')
    } finally {
      if(previous) Object.defineProperty(globalThis,'localStorage',previous)
      else Reflect.deleteProperty(globalThis,'localStorage')
    }
  })
})

it.each(['tennis','volleyball','bowling','golf','baseball','boxing','badminton','pingpong'] as SportId[])(
  'uses the same custom profile in %s and catalogue identities for opponents',async(sport)=>{
    const game=await loadGame({...config,sport})
    try {
      const frame=game.frame()
      expect(frame.entities.some(e=>e.kind==='player'&&e.character===config.players[0].character)).toBe(true)
      expect(frame.scores.every(s=>!s.label.includes('CPU'))).toBe(true)
      if(sport!=='bowling'&&sport!=='golf') expect(frame.entities.some(e=>e.kind==='player'&&e.character?.id&&e.faceKey!=='Luz')).toBe(true)
    } finally { game.dispose?.() }
  })

it.each(['tennis','volleyball','bowling'] as const)('keeps every physical grip anchor fixed under height and build changes in %s',sport=>{
  const zero={x:0,y:0,z:0}
  const arm=solveArm({hand:'right',q:{...zero,w:1},omega:zero,acceleration:zero,epoch:0,time:0})
  const e:Entity={kind:'player',id:'p0',x:0,y:.04,z:3,yaw:Math.PI,
    arm:sport==='bowling'?bowlingArm('right',-.42,.15):arm,hands:sport==='volleyball'?volleyballHands('ready',.11):undefined}
  const material=new Material()
  const tiny=new Athlete(sport,{...e,character:appearance({height:-4,build:-4})},material)
  const tall=new Athlete(sport,{...e,character:appearance({height:4,build:4})},material)
  const names=sport==='tennis'?['tracked-hand','tracked-racket']:sport==='bowling'?['bowling-grip-hand']:['volleyball-left-hand','volleyball-right-hand']
  for(const a of [tiny,tall]) {a.update(e,1/60,.2,false);a.updateMatrixWorld(true)}
  for(const name of names) {
    const loc=(a:Athlete)=>a.getObjectByName(name)!.getWorldPosition(new Vector3())
    expect(loc(tiny).distanceTo(loc(tall))).toBeLessThan(1e-8)
  }
  for(const actor of [tiny,tall]){
    const forearms=actor.children.filter(n=>n.name==='kit-fore')
    const upper=actor.children.filter(n=>n.name==='kit-upper')
    expect(forearms).toHaveLength(2)
    for(const [i,fore] of forearms.entries()){
      expect(upper[i].position.distanceTo(fore.position)).toBeCloseTo(.365,6)
      expect(fore.scale.y).toBeCloseTo(.345,6)
    }
    for(const name of names.filter(n=>n!=='tracked-racket')){
      const grip=actor.getObjectByName(name)!.getWorldPosition(new Vector3())
      expect(Math.min(...forearms.map(n=>n.localToWorld(new Vector3(0,1,0)).distanceTo(grip)))).toBeLessThan(1e-6)
    }
  }
  expect(tall.getObjectByName('character-head')!.position.y-tiny.getObjectByName('character-head')!.position.y).toBeGreaterThan(.1)
  tiny.disposeModel();tall.disposeModel();material.dispose()
})

it('migrates the v1 prefix and transmits new uniform choices without changing older traits',()=>{
 const old=appearance({skin:5,height:-2,beard:2,lens:3},'ms-legacy')
 const data=old.d.slice(0,Object.keys(fields).indexOf('footwear'))
 const migrated=normalizeAppearance({v:1,d:data,id:old.id})!
 expect(migrated.d.slice(0,data.length)).toEqual(data)
 expect(migrated.id).toBe(old.id)
 const edited=updateTrait(updateTrait(migrated,'accessory',3),'footwear',6)
 expect(normalizeAppearance(JSON.parse(JSON.stringify(edited)))).toEqual(edited)
})

it('keeps both baseball grips and the bat fixed across body types',async()=>{
  const game=await loadGame({...config,sport:'baseball'})
  const material=new Material()
  try {
    const batter=game.frame().entities.find(e=>e.id==='batter')!
    expect(batter.hands).toHaveLength(2)
    const poses=[-4,4].map(size=>{
      const actor=new Athlete('baseball',{...batter,character:appearance({height:size,build:size})},material)
      actor.update(batter,1/60,.2,false)
      actor.updateMatrixWorld(true)
      const wrists=actor.children.filter(n=>n.name==='kit-fore').map(n=>n.localToWorld(new Vector3(0,1,0)))
      const hands=actor.children.filter(n=>n.name==='baseball-floating-hand').map(n=>n.getWorldPosition(new Vector3()))
      expect(hands).toHaveLength(2)
      for(const grip of hands) expect(Math.min(...wrists.map(w=>w.distanceTo(grip)))).toBeLessThan(1e-6)
      const bat=actor.getObjectByName('tracked-baseball-bat')!.matrixWorld.toArray()
      actor.disposeModel()
      return [...bat,...hands.flatMap(h=>h.toArray())]
    })
    expect(poses[0]).toEqual(poses[1])
  } finally { game.dispose?.(); material.dispose() }
})
