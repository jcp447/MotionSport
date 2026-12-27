import {table as dimensions} from '../core/table'
import {elevation,grove} from '../core/linksCourse'
import { PlaneGeometry, CircleGeometry, Shape, ShapeGeometry } from 'three'
import { bowlingLane } from '../core/bowling'
import { baseballBaseRoute, baseballBoard, baseballFenceHalfWidth, baseballFenceHeight, baseballFenceZ, baseballPlateZ, baseballMoundZ, baseballInfieldDirt } from '../core/baseballField'
import { bowlingPinGeometry } from './bowlingEquipment'
import { beachCourt, beachStands } from '../core/volleyball'
import type { Vec3 } from '../motion/types'
import type { SportId } from '../core/types'
import { stadiumRing } from '../games/tennisCourt'
import { netEnd, netTop, tennisSeatPitch, tennisPaint, tennisFrame } from './tennisAppearance'
import { Shapes, seeded } from './shapes'

export const arenas = {
  tennis: { width: 5.485, depth: 11.885, sky: '#294846', court: tennisPaint, under: '#80a998', net: 0.914 },
  badminton: { width: 3.05, depth: 6.7, sky: '#cce4d8', court: '#419381', under: '#75b3a5', net: 1.55 },
  pingpong: { width: dimensions.half, depth: dimensions.end, sky: '#b5e7ee', court: '#2766ac', under: '#6cad79', net: dimensions.net },
  volleyball: { width: beachCourt.width, depth: beachCourt.depth, sky: '#a4cdd1', court: '#e2ba81', under: '#e0b67c', net: beachCourt.net },
  bowling: { width: bowlingLane.halfWidth, depth: 10, sky: '#3a565a', court: '#d8ab73', under: '#395e60', net: 0 },
  golf: { width: 6, depth: 12, sky: '#c9ebe1', court: '#79af6e', under: '#94bc7c', net: 0 },
  sword: { width: 4.12, depth: 4.12, sky: '#8dd8f6', court: '#b1dcd3', under: '#188cbb', net: 0 },
  boxing: { width: 3.2, depth: 3.2, sky: '#121a30', court: '#57a8b7', under: '#1f3450', net: 0 },
  baseball: { width: baseballFenceHalfWidth, depth: 54, sky: '#abcde0', court: '#78ae69', under: '#82ae78', net: 0 },
} as const

const white = '#fffae2'
const pine = '#315f54'
const bark = '#77694e'
const ink = '#204a48'
const lime = '#dcf774'
const coral = '#ec805e'

function stripe(s: Shapes, x1: number, z1: number, x2: number, z2: number, color = white, y = 0.018, width = 0.055) {
  s.segment([x1, y, z1], [x2, y, z2], width / 2, color, width / 2, 5)
}

function rectangle(s: Shapes, w: number, d: number, color: string, y: number, width: number) {
  for (const sign of [-1, 1]) {
    stripe(s, -w, sign * d, w, sign * d, color, y, width)
    stripe(s, sign * w, -d, sign * w, d, color, y, width)
  }
}

function net(s: Shapes, w: number, h: number, y: number, fabric: string, bottom: number) {
  const end = w + .22
  for (const side of [-1, 1]) {
    s.cylinder([side * end, (y + h) / 2, 0], .055, .074, y + h + .09, ink)
    s.orb([side * end, y + h + .04, 0], [.074, .085, .074], lime)
  }
  const pitch = h > 1 ? .23 : .19
  for (let x = -w; x <= w + .01; x += pitch) {
    s.box([x, y + (h + bottom) / 2, 0], [.013, h - bottom, .014], fabric)
  }
  for (let v = bottom; v < h; v += pitch) {
    s.box([0, y + v, 0], [2 * end, .016, .016], fabric)
  }
  s.box([0, y + h, 0], [2 * end, .066, .047], white)
}

export function tennisNet(s: Shapes) {
  const netColor = '#344b46'
  s.finish = 'hard'
  for (const x of [-netEnd, netEnd]) {
    const top = netTop(x)
    s.cylinder([x,top/2,0],.065,.078,top,ink)
    s.orb([x,top,0],[.075,.055,.075],lime,8)
  }
  s.finish = 'fabric'
  const mesh = .018
  for (let x = -netEnd+.085; x < netEnd; x += .17)
    s.box([x,(netTop(x)+.055)/2,0],[mesh,netTop(x)-.055,mesh],netColor)
  for (const side of [-1,1]) {
    const edge = side*netEnd
    for (let column=0;column<10;column++) {
      const x = edge*column/10, next = edge*(column+1)/10
      const height = netTop(x), nextHeight = netTop(next)
      for (let i=1; i<=7; i++) {
        const t = i/8
        s.segment([x,height*t,0],[next,nextHeight*t,0],.008,netColor,.008,4)
      }
      const rise = nextHeight-height, run = next-x
      s.box([(x+next)/2,(height+nextHeight)/2-.025,0],
        [Math.hypot(run,rise)+.001,.072,.048],white,Math.atan(rise/run))
    }
  }
  s.box([0,.44,0],[.042,.90,.048],white)
}

export function beachNetLines(line: (a: [number,number,number],b: [number,number,number]) => void) {
  const {width:w,net:h,meshBottom}=beachCourt
  for (let i=0;i<=44;i++) {
    const x=-w+i*w/22
    line([x,meshBottom,0],[x,h,0])
  }
  for (let i=0;i<=8;i++) {
    const y=meshBottom+i*(h-meshBottom)/8
    for (let j=0;j<16;j++) line([-w+j*w/8,y,0],[-w+(j+1)*w/8,y,0])
  }
}

function beachNet(s: Shapes) {
  const {width:w,net:h,post,meshBottom,antenna}=beachCourt
  s.finish='hard'
  beachNetLines((a,b)=>s.segment(a,b,.009,'#264842',.009,4))
  for (let i=0;i<16;i++) {
    const x=-w+(i+.5)*w/8
    for (const z of [-.018,.018]) s.box([x,h-.028,z],[w/8,.056,.031],'#f4faf0')
    s.box([x,meshBottom,0],[w/8,.036,.031],'#eef2dc')
  }
  for (const side of [-1,1]) {
    const x=side*post
    s.cylinder([x,h/2,0],.053,.066,h+.05,'#263f47',10)
    s.finish='fabric'
    s.cylinder([x,.72,0],.164,.185,1.44,'#239e98',12)
    s.finish='hard'
    s.segment([side*w,h,0],[x,h,0],.019,'#f3edc8',.019,5)
    s.box([side*w,(h+meshBottom)/2,0],[.086,h-meshBottom,.048],'#f1f0d8')
    for(let i=0;i<8;i++) s.cylinder([side*w,h+(i+.5)*antenna/8,0],.017,.017,antenna/8+.003,i%2?'#fff5dc':'#da593d',7)
  }
}

function beachSurface(s: Shapes) {
  const {width:w,depth:d}=beachCourt
  s.finish='clay'
  s.box([0,-.055,0],[52,.11,115],'#e0b67c')
  s.box([0,-.02,0],[2*w,.042,2*d],'#e9c18a')
  s.finish='smooth'
  rectangle(s,w,d,'#258986',.002,.066)
}

const tennisStands=stadiumRing.map((point,index)=>[point,stadiumRing[(index+1)%stadiumRing.length]] as const)
function courtStands(s: Shapes, crowd: Shapes, beach=false) {
  const random = seeded(51091)
  const shirts = ['#b2c877','#ef9579','#e4c876','#82b2b1','#b7c1dc','#b0c2ae']
  const tones = ['#d3a476','#8b6045','#b18059','#eac2a0']
  const hair = ['#4e4235','#51463a','#2e3531','#795e44']
  const rail = '#254e46', step = '#627f74'
  for (const [[x,z],[nx,nz]] of beach ? beachStands : tennisStands) {
    const dx = nx-x, dz = nz-z, wide = Math.hypot(dx,dz)
    const midX = (x+nx)/2, midZ = (z+nz)/2
    const yaw = -Math.atan2(dz,dx)
    const section = new Shapes(true), fans = new Shapes(true)
    section.finish = 'hard'
    section.box([0,.54,-.20],[wide+.38,1.08,.46],rail)
    section.box([0,1.10,-.18],[wide+.31,.09,.50],'#d2d7a4')
    for (let j=0; j<8; j++) {
      const depth = .80+j*.86, y = 1.20+j*.62
      section.box([0,y/2,-depth],[wide+.60,y,.96],step)
      section.box([0,y-.045,-depth+.29],[wide+.58,.105,.17],'#aab49b')
      const seats = Math.floor((wide-.32)/tennisSeatPitch)
      for (let n=0; n<seats; n++) {
        const col = ((n+.5)/seats-.5)*wide + (random()-.5)*.11
        const rise = .33+random()*.12
        const shirt = shirts[Math.floor(random()*shirts.length)]
        const distant = j >= 1
        fans.finish = 'fabric'
        if (distant) fans.card([col,y+rise*.42,-depth-.01],[.34,rise],shirt)
        else fans.box([col,y+rise*.42,-depth-.12],[.34,rise,.23],shirt)
        fans.finish = 'skin'
        fans.spectatorHead([col,y+rise+.12,-depth-.14],tones[Math.floor(random()*tones.length)],hair[Math.floor(random()*hair.length)],distant)
      }
    }
    section.box([0,6.27,-7.16],[wide+.58,.18,.24],rail)
    section.box([0,8.35,-7.7],[wide+3.1,4.0,.38],'#3e5b55')
    section.box([0,10.45,-7.38],[wide+3.2,.37,1.14],'#293f3c')
    section.box([0,7.23,-7.47],[wide+2.7,.12,.17],'#c4cfa7')
    for (let col=-wide/2+.24; col<wide/2; col+=4.5)
      section.box([col,8.55,-7.48],[.19,3.72,.24],'#6c8275')
    s.append(section,yaw,midX,midZ)
    crowd.append(fans,yaw,midX,midZ)
  }
}

function trees(s: Shapes, x: number, z: number, height: number, conifer: boolean, shade: number) {
  const textured = s.finish !== 'smooth'
  if (textured) s.finish = 'wood'
  s.cylinder([x, height * .22, z], height * .045, height * .065, height * .45, bark, 7)
  if (textured) s.finish = 'leaves'
  const hues = ['#7baa79', '#538b77', '#8cae75', '#669e86']
  if (conifer) {
    s.cylinder([x, height * .57, z], 0, height * .26, height * .51, hues[shade], 7)
    s.cylinder([x, height * .78, z], 0, height * .215, height * .56, hues[(shade + 1) % 4], 7)
  } else {
    s.rock([x, height * .67, z], [height * .3, height * .41, height * .3], hues[shade], 1)
    s.rock([x + height * .19, height * .52, z], [height * .21, height * .25, height * .19], hues[(shade + 1) % 4])
  }
}

function landscape(s: Shapes, sport: SportId) {
  const random = seeded(7321)
  s.box([0, -.62, 1], [155, 1, 150], arenas[sport].under)
  for (let i = 0; i < 13; i++) {
    const x = -75 + i * 12
    s.rock([x, -2.4, -38 - random() * 12], [12 + random() * 14, 6 + random() * 9, 12], i % 2 ? '#a4bf9e' : '#9ebdae', 1)
  }
  for (let i = 0; i < 28; i++) {
    const x = -33 + i * 2.5
    trees(s, x, (sport === 'baseball' ? -28 : -20) - random() * 6, 3 + random() * 5, i % 3 !== 2, i % 4)
  }
  for (const side of [-1, 1]) {
    for (let i = 0; i < 7; i++) {
      const x = side * ((sport === 'baseball' ? 19 : 13) + random() * 7), z = -16 + i*4, height = 3.3 + random()*3
      trees(s,x,z,height,i % 2 === 0,i % 4)
    }
  }
  s.finish = 'smooth'
  for (let i = 0; i < 6; i++) {
    const x = -40 + i * 16
    s.orb([x, 13 + random() * 4, -54], [4, .8, 1.1], '#edf4da')
    s.orb([x + 2.3, 13.7 + random() * 3, -54.4], [2.4, .9, 1], '#edf4da')
  }
}

function clubBoard(s: Shapes, x: number, z: number, width: number) {
  s.box([x, .52, z], [width, 1.04, .18], ink)
  s.box([x, 1.06, z], [width, .065, .22], pine)
  for (const side of [-1, 1]) {
    const offset = side * width * .27
    for (let i = 0; i < 3; i++) {
      s.box([x + offset + i * .24, .52, z + .11], [.14, .52 - i * .045, .026], i === 2 ? white : lime, -.42)
    }
  }
}

function stands(s: Shapes, people: Shapes, x: number, z: number, count: number, tennis = false) {
  const rand = seeded(1338 + count)
  const shirts = tennis ? ['#a7c7a2','#578b87','#c7977d','#cbd4b2','#537b83','#d6ae6e'] : [lime, '#5797a3', '#f39b78', '#d4dfca', '#365e67', '#e3b25a']
  const skin = ['#d39b70', '#a16b4e', '#e6b897', '#895c46']
  const width = count * .86
  if (tennis) s.finish = 'hard'
  for (let row = 0; row < 3; row++) {
    const rz = z - row * .82
    const base = (row + 1) * .43
    s.box([x, base / 2, rz], [width, base, .88], row % 2 ? '#b7c8b3' : '#cad4bd')
    s.box([x, base + .045, rz + .1], [width + .1, .09, .53], '#718c7f')
    for (let col = 0; col < count; col++) {
      if (rand() > .83) continue
      const px = x - width / 2 + (col + .5) * .86
      const height = .7 + rand() * .28
      if (tennis) people.finish = 'fabric'
      people.cylinder([px, base + height * .35, rz + .11], .17, .205, height * .56, shirts[Math.floor(rand() * shirts.length)], 7)
      if (tennis) people.finish = 'skin'
      people.orb([px, base + height * .76, rz + .09], [.155, .17, .15], skin[Math.floor(rand() * skin.length)], 7)
      if (col % 3 !== 2) people.orb([px, base + height * .84, rz + .06], [.159, .105, .159], '#4c4a3e', 7)
    }
  }
  clubBoard(s, x, z + .71, width)
}

function court(s: Shapes, sport: 'tennis' | 'badminton' | 'pingpong' | 'volleyball') {
  const { width: w, depth: d, court: color, net: h } = arenas[sport]
  const table = sport === 'pingpong'
  const y = table ? dimensions.top : 0
  if (table) {
    s.box([0, -.055, 0], [10, .1, 13], '#5ab394')
    s.box([0, y-.048, 0], [w * 2, .096, d * 2], ink)
    s.box([0, y-.012, 0], [w * 2, .024, d * 2], color)
    for (const sign of [-1,1]) {
      const x=.72*sign
      for (const z of [-1.25,1.25]) s.box([x,.43,z],[.074,.86,.074],ink)
      s.box([x,.27,0],[.055,.052,2.52],pine)
      s.box([0,y+.001,sign*(d-.012)],[w*2,.002,.024],white)
      s.box([sign*(w-.012),y+.001,0],[.024,.002,d*2],white)
      s.cylinder([sign*(w+.085),y+.094,0],.014,.016,h+.045,ink)
      s.box([sign*4.6,.37,0],[.09,.75,9.5],'#19456d')
    }
    s.box([0,y+.001,0],[.009,.002,d*2],white)
    for(let i=-21;i<=21;i++)s.box([i*.048,y+h/2,0],[.004,h,.006],ink)
    for(let i=1;i<5;i++)s.box([0,y+i*.04,0],[2*w+.17,.004,.006],ink)
    s.box([0,y+h,0],[2*w+.17,.017,.017],white)
    return
  } else {
    const margin = sport === 'tennis' ? 3.1 : 1.4
    if (sport === 'tennis') s.finish = 'hard'
    s.box([0, sport === 'tennis' ? -.087 : -.075, 0], [w * 2 + 2 * margin, .15, d * 2 + 2 * margin], sport === 'tennis' ? tennisFrame : color)
    if (sport === 'tennis') {
      s.finish = 'clay'
      s.box([0,-.015,0],[w*2,.03,d*2],color)
      s.finish = 'smooth'
      // Flat paint geometry sits inside the court surface depth tolerance.
      const paint = (x1: number,z1: number,x2: number,z2: number) => {
        s.box([(x1+x2)/2,.001,(z1+z2)/2],[Math.max(.092,Math.abs(x2-x1)),.0005,Math.max(.092,Math.abs(z2-z1))],white)
      }
      for (const side of [-1,1]) {
        paint(-w,side*d,w,side*d)
        paint(side*w,-d,side*w,d)
        paint(side*4.115,-d,side*4.115,d)
        paint(-4.115,side*6.4,4.115,side*6.4)
        paint(0,side*d,0,side*(d-.28))
      }
      paint(0,-6.4,0,6.4)
    } else if (sport === 'badminton') {
      for (const side of [-1, 1]) {
        stripe(s, side * 2.59, -d, side * 2.59, d)
        stripe(s, -w, side * 1.98, w, side * 1.98)
        stripe(s, -w, side * 5.94, w, side * 5.94)
        stripe(s, 0, side * 1.98, 0, side * d)
      }
    } else {
      for (const side of [-1, 1]) stripe(s, -w, side * 3, w, side * 3, '#fcfae5')
      const rand = seeded(615)
      for (let i = 0; i < 75; i++) {
        const x = (rand() * 2 - 1) * (w + 1.3)
        const z = (rand() * 2 - 1) * (d + 1.1)
        s.box([x, .006, z], [.06 + rand() * .13, .01, .032], '#dcb780')
      }
    }
  }
  if (sport !== 'tennis') rectangle(s, w, d, white, y + .019, table ? .046 : .075)
  if (sport !== 'tennis') net(s, w, h, y, sport === 'volleyball' ? '#b5a87b' : '#5a7770', sport === 'volleyball' ? 1.4 : sport === 'badminton' ? .86 : .045)
}

// Tidecourt: a brass-rimmed training deck above a turquoise lagoon.
function swordCourt(s:Shapes,crowd:Shapes,deck:Shapes){
  const rng=seeded(181), ink='#173a52', brass='#ffc55c'
  s.box([0,-3.3,0],[144,.1,144],'#24bace')
  for(let i=0;i<122;i++)s.box([rng()*48-24,-3.241,rng()*48-24],[.2+rng()*2,.01,.095],i%2?'#8be2e4':'#54c7d4')
  deck.cylinder([0,-1.9,0],2.65,1.9,3.55,ink,64)
  deck.cylinder([0,-.165,0],3.16,3.08,.305,ink,96)
  deck.cylinder([0,-.022,0],3.12,3.12,.044,arenas.sword.court,96)
  for(const [r,t,c] of [[3.06,.072,brass],[2.91,.042,ink],[2.6,.015,white],[1.56,.014,white],[.5,.023,ink]] as const)
    deck.loop([0,.003,0],r,t,c,[1,1,.12],[-Math.PI/2,0,0])
  for(let i=0;i<48;i++){
    const a=i*Math.PI/24,x=Math.sin(a),z=Math.cos(a)
    deck.segment([x*2.83,.006,z*2.83],[x*(i%4?2.75:2.52),.006,z*(i%4?2.75:2.52)],.017,ink)
    if(i%6===0){
      const rock=new Shapes(),fans=new Shapes()
      rock.cylinder([0,-1.8,0],3.47,2.52,3.57,ink,8)
      stands(rock,fans,0,0,7)
      for(const sign of [-1,1]){
        rock.cylinder([sign*2.88,1.95,-.85],.042,.085,4,brass)
        rock.box([sign*2.61,3.05,-.85],[.51,1.62,.02],i%12?'#ed5a44':'#15719b')
        rock.box([sign*2.61,3.31,-.82],[.28,.28,.02],white,.785)
        rock.box([sign*2.61,2.42,-.82],[.51,.06,.02],brass)
      }
      s.append(rock,a,-x*13.8,-z*13.8);crowd.append(fans,a,-x*13.8,-z*13.8)
    }
    const h=3+rng()*7
    s.cylinder([x*26,h/2-3.3,z*26],2,5,h,'#4e9199',7)
    s.orb([x*26,h-3.3,z*26],[2.5,1.12,2.5],'#69b593',8)
    if(i%3===0)s.orb([x*33,8+rng()*4,z*33],[5,.77,4],'#fffae8',10)
  }
  for(const sign of [-1,1]){
    s.box([0,.005,sign*.84],[.86,.008,.075],sign>0?'#f84a4c':'#2876ef')
    s.segment([.28*sign,.009,-.28],[-.28*sign,.009,.28],.036,ink)
  }
}

function boxing(s: Shapes, crowd: Shapes) {
  const w = arenas.boxing.width, rng = seeded(734), navy='#192943'
  s.box([0,-.23,0],[7.38,.46,7.38],navy)
  s.box([0,-.032,0],[7.26,.072,7.26],arenas.boxing.court)
  for(const r of [.88,1.04])s.loop([0,.007,0],r,.012,'#8aced3',[1,1,.28],[-Math.PI/2,0,0])
  for(const x of [-w,w])for(const z of [-w,w]){
    const color=x*z>0?'#eb3746':'#3463ec'
    s.cylinder([x,.86,z],.086,.096,1.72,navy)
    s.box([x*.974,1.03,z*.974],[.32,1.21,.32],color)
    for(const y of [.5,1.45,1.52])s.box([x*.974,y,z*.974],[.33,.034,.33],white)
  }
  const fans=['#4a70ad','#309c9f','#ba4852','#8a6ac0','#d3ac69','#627793','#38476a']
  const skins=['#dfad84','#a26a54','#784339','#ebc49c']
  for(let k=0;k<4;k++){
    const wall=new Shapes(),seats=new Shapes()
    for(const [j,color] of ['#3256b5','#ecf6f2','#faf8ea','#e83547'].entries()){
      const y=.43+.312*j
      wall.segment([-w,y,-w],[w,y,-w],.027,color)
      for(const x of [-1.66,1.66])wall.segment([x,y-.048,-w],[x,y+.048,-w],.03,navy)
    }
    for(const x of [-1.66,1.66])wall.box([x,.90,-w],[.044,1,.036],navy)
    wall.box([0,.008,-3],[6,.005,.028],'#bce3de')
    wall.box([0,.14,-4.23],[8.52,.46,.24],navy)
    wall.box([0,.371,-4.23],[8.52,.023,.24],k%2?'#ee5346':'#4ccfcd')
    for(let row=0;row<5;row++){
      const z=4.8+row*.76,y=.25+.456*row
      wall.box([0,y-.27,-z],[z*2,.54,.79],'#263450')
      for(let x=-z+.38;x<z-.16;x+=.6){
        if(Math.abs(x)<.32)continue
        const height=y+rng()*.135
        seats.cylinder([x,height+.19,-z],.15,.18,.365,fans[Math.floor(rng()*fans.length)],6)
        seats.spectatorHead([x,height+.52,-z],skins[Math.floor(rng()*skins.length)],rng()<.82?'#241d30':'#b9794c')
      }
    }
    wall.box([0,2.52,-8.65],[17.4,6,.45],'#111930')
    for(const y of [2.98,3.54])wall.box([0,y,-8.41],[17,.037,.045],k%2?'#ff6462':'#58ebdc')
    for(let i=-6;i<=6;i++){
      wall.box([i*1.25,3.26,-8.4],[.053,.4,.06],i%3?'#3a638b':'#b7ee65',-.56)
      wall.box([i*1.25+.15,3.26,-8.4],[.053,.4,.06],'#69d7ce',-.56)
      wall.box([i*1.25,3.99,-8.26],[.86,.24,.1],white)
    }
    s.append(wall,k*Math.PI/2)
    crowd.append(seats,k*Math.PI/2)
  }
}

function bowling(s: Shapes) {
  const {halfWidth:w,spacing,deckEnd,pitEnd,pitDepth,gutterDepth,gutterWidth,dividerWidth,foulLine,apronEnd,headPin,pinSpacing,pinRowDepth}=bowlingLane
  const bodyWidth=7*spacing
  const length=foulLine-deckEnd, center=(foulLine+deckEnd)*.5
  const dark='#142d33', trim='#44746e'
  s.box([0,-.69,0],[bodyWidth+1.6,.25,32],'#214149')
  s.box([0,5.1,0],[bodyWidth+1,.22,31],'#1b3c41')
  for(let z=-10;z<15;z+=4.5) {
    s.box([0,4.92,z],[bodyWidth,.15,.25],'#52706c')
    for(let i=-3;i<=3;i++) s.box([i*spacing,4.81,z],[1.08,.04,.22],'#fff4d5')
  }
  for(const x of [-bodyWidth*.5-.40,bodyWidth*.5+.40]) {
    s.box([x,2.4,.4],[.18,4.9,29],'#37606a')
    s.box([x,1.66,.4],[.194,.14,29],'#639a91')
  }
  s.box([0,2.80,pitEnd-.30],[bodyWidth+1,3.8,.26],'#61847b')
  s.box([0,3.54,pitEnd+.02],[bodyWidth,.11,.13],'#b4d2a7')
  const random=seeded(451)
  const distantPin=bowlingPinGeometry(9)
  const plankColors=['#cf9b66','#dfb580','#d6a771','#e5b982','#d0a06f']
  s.finish='wood'
  s.box([0,-.06,(foulLine+apronEnd)*.5],[bodyWidth,.12,apronEnd-foulLine],'#c19874')
  for(let lane=-3;lane<=3;lane++) {
    const x=lane*spacing
    const planks=24
    s.finish='wood'
    for(let i=0;i<planks;i++) {
      const px=x-w+(i+.5)*(2*w/planks)
      const cut=deckEnd+length*(.23+.72*random())
      const color=plankColors[Math.floor(random()*plankColors.length)]
      s.box([px,-.014,(cut+deckEnd)*.5],[2*w/planks,.028,cut-deckEnd],color)
      s.box([px,-.014,(cut+foulLine)*.5],[2*w/planks,.028,foulLine-cut],plankColors[Math.floor(random()*plankColors.length)])
    }
    s.finish='smooth'
    for(const sign of [-1,1]) {
      const between=(deckEnd+foulLine)*.5, run=foulLine-deckEnd
      s.box([x+sign*(w+gutterWidth*.5),-gutterDepth-.027,between],[gutterWidth,.054,run],dark)
      s.box([x+sign*(w-.016),-gutterDepth*.5,between],[.024,gutterDepth,run],'#947350')
      if(sign===1||lane===-3) {
        const rail=x+sign*(w+gutterWidth+dividerWidth*.5)
        s.box([rail,.055,between],[dividerWidth,.19,run],trim)
        s.box([rail,.153,between],[dividerWidth*.58,.010,run],'#b6b387')
        s.box([rail,.29,(pitEnd+headPin+.72)*.5],[dividerWidth,1.90,headPin+.72-pitEnd],dark)
        s.box([rail,.15,12.58],[.25,.30,.8],trim)
      }
    }
    s.box([x,-.275,deckEnd+.016],[2*w,.55,.033],'#514136')
    s.box([x,-pitDepth-.036,(deckEnd+pitEnd)*.5],[2*(w+gutterWidth),.072,deckEnd-pitEnd],'#101f25')
    s.box([x,.32,pitEnd-.09],[2*(w+gutterWidth),1.25,.18],'#18252b')
    s.box([x,.985,(deckEnd+pitEnd)*.5],[spacing-.05,.36,deckEnd-pitEnd+.16],dark)
    s.box([x,1.32,deckEnd+.18],[spacing-.04,.64,.48],trim)
    s.box([x,1.43,deckEnd+.43],[1.42,.107,.04],lane===0?'#d6ef9e':'#8abab0')
    s.box([x,1.04,deckEnd+.42],[1.69,.055,.039],'#c4c6a1')
    s.box([x,.004,foulLine],[2*w,.004,.041],ink)
    for(let marker=-3;marker<=3;marker++) {
      const px=x+marker*w*.24, z=5.03+Math.abs(marker)*.19
      stripe(s,px-.020,z+.045,px,z-.035,pine,.005,.009)
      stripe(s,px+.020,z+.045,px,z-.035,pine,.005,.009)
      s.cylinder([px,.003,foulLine+1.64],.012,.012,.003,'#355e55',8)
    }
    if(lane!==0) {
      for(let row=0;row<4;row++) for(let col=0;col<=row;col++) {
        const px=x+(col-row/2)*pinSpacing,pz=headPin-row*pinRowDepth
        s.geometry(distantPin.clone().translate(px,0,pz),white)
        for(const y of [.2785,.3005]) s.cylinder([px,y,pz],.0228,.0232,.012,'#b73349',9)
      }
    }
  }
  distantPin.dispose()
}

function golf(s: Shapes) {
  // The actual ground mesh follows the same gradient used by the ball.
  const mesh=new PlaneGeometry(19,28,95,140).rotateX(-Math.PI/2).translate(0,0,-2)
  const pos=mesh.attributes.position
  for(let i=0;i<pos.count;i++)pos.setY(i,elevation(pos.getX(i),pos.getZ(i)))
  mesh.computeVertexNormals()
  s.geometry(mesh,'#689750')
  for(let row=0;row<28;row++){
    const strip=new PlaneGeometry(9,1,45,5).rotateX(-Math.PI/2).translate(0,0,row-15.5)
    const v=strip.attributes.position
    for(let i=0;i<v.count;i++)v.setY(i,.006+elevation(v.getX(i),v.getZ(i)))
    strip.computeVertexNormals()
    s.geometry(strip,row%2?'#8dc460':'#85b95b')
  }
  for(const [x,z] of grove)trees(s,x,z,3.8,false,2)
  for(const water of [true,false]){
    const shape=water?new CircleGeometry(1,60).scale(1.94,1.62,1):new PlaneGeometry(3,4,12,16)
    shape.rotateX(-Math.PI/2).translate(water?-2.85:3.5,0,water?.4:0)
    const v=shape.attributes.position
    for(let i=0;i<v.count;i++)v.setY(i,water?.295:elevation(v.getX(i),v.getZ(i))+.018)
    s.geometry(shape,water?'#41b6ce':'#ebce8a')
  }
}

function baseball(s: Shapes, crowd: Shapes) {
  const dirtColor = '#cf9867'
  const turfColor = '#80b85c'
  const fenceWidth = baseballFenceHalfWidth
  const chalk = (ax: number, az: number, bx: number, bz: number, width: number, color = white, y = .023) => {
    const strip = new Shapes(true)
    strip.finish = color === dirtColor ? 'clay' : 'smooth'
    strip.box([0, y, 0], [Math.hypot(bx - ax, bz - az), .003, width], color)
    s.append(strip, Math.atan2(az - bz, bx - ax), (ax + bx) / 2, (az + bz) / 2)
  }
  const oval = (z: number, rx: number, rz: number, y: number, paint: string) =>
    s.geometry(new CircleGeometry(1, 64).rotateX(-Math.PI / 2).scale(rx, 1, rz).translate(0, y, z), paint)
  s.finish = 'turf'
  s.box([0, -.055, -19], [150, .11, 110], turfColor)
  for (let row = 0; row < 12; row++) {
    for (let col = 0; col < 18; col++) {
      s.box([(col - 8.5) * 5, .002, 2.7 - row * 5], [5, .004, 5],
        (row + col) % 2 ? '#8cbe60' : '#7fb557')
    }
  }
  s.finish = 'clay'
  const { z, radiusX, radiusZ, innerX, innerZ } = baseballInfieldDirt
  oval(z, radiusX, radiusZ, .007, dirtColor)
  s.finish = 'turf'
  oval(z, innerX, innerZ, .011, turfColor)
  s.finish = 'clay'
  oval(baseballPlateZ - .18, 2.2, 1.94, .016, dirtColor)
  oval(baseballMoundZ, 1.35, 1.12, .016, '#bd855b')
  s.finish = 'smooth'
  s.box([0, .027, baseballMoundZ + .12], [.54, .02, .16], white)
  const plate = new Shape()
  plate.moveTo(-.18, -.12)
  plate.lineTo(.18, -.12)
  plate.lineTo(.18, .04)
  plate.lineTo(0, .20)
  plate.lineTo(-.18, .04)
  plate.closePath()
  s.geometry(new ShapeGeometry(plate).rotateX(-Math.PI / 2).translate(0, .028, baseballPlateZ), white)
  for (const [x, z] of baseballBaseRoute.slice(1, 4)) {
    const bag = new Shapes(true)
    bag.box([0, .036, 0], [.35, .055, .35], white)
    s.append(bag, Math.PI / 4, x, z)
  }
  for (const side of [-1, 1]) {
    const foulZ = baseballFenceZ(fenceWidth)
    const [baseX, baseZ] = baseballBaseRoute[1]
    chalk(side * 1.3, baseballPlateZ - 1.3, side * baseX, baseZ, 1.25, dirtColor, .018)
    chalk(0, baseballPlateZ, side * fenceWidth, foulZ, .075)
    const x = side * .69
    for (const edge of [-1, 1]) {
      chalk(x + edge * .36, 5.38, x + edge * .36, 6.65, .043)
      chalk(x - .36, 6.015 + edge * .635, x + .36, 6.015 + edge * .635, .043)
    }
    s.cylinder([side * fenceWidth, 3.2, foulZ], .064, .088, 6.4, '#eac35d', 10)
    const shelter = new Shapes(true)
    shelter.box([0, .56, -.55], [5.2, 1.12, .21], '#415e62')
    shelter.box([0, 1.34, 0], [5.3, .18, 1.65], '#36545b')
    shelter.box([0, .28, -.41], [4.85, .17, .50], '#9fac9b')
    for (const end of [-1, 1]) shelter.box([end * 2.48, .63, .63], [.12, 1.26, .12], '#47666a')
    s.append(shelter, -side * Math.PI * .22, side * 15, -3)
  }

  const random = seeded(22407)
  const shirts = ['#d3df72', '#e58776', '#76b4bb', '#eec28d', '#a5b7cd', '#738389']
  const skins = ['#d39b70', '#a16b4e', '#e6b897', '#895c46']
  const bays = 36
  // Continue both decks along the foul lines, sharing the corner at each pole.
  const sides = 14
  const joint = (i: number) => {
    const x = (2 * i / bays - 1) * fenceWidth
    if (i >= 0 && i <= bays) return [x, baseballFenceZ(x)]
    const t = Math.max(-i, i - bays) / sides
    return [Math.sign(x) * (fenceWidth - t * (fenceWidth - 7)), baseballFenceZ(fenceWidth) + t * 48]
  }
  for (let bay = -sides; bay < bays + sides; bay++) {
    const [x, z1] = joint(bay), [next, z2] = joint(bay + 1)
    const width = Math.hypot(next - x, z2 - z1)
    const rotation = Math.atan2(z1 - z2, next - x)
    const panel = new Shapes(true)
    const people = new Shapes(true)
    panel.finish = 'clay'
    panel.box([0, .006, .91], [width + .12, .010, 2.13], '#b98b67')
    panel.finish = 'hard'
    panel.box([0, baseballFenceHeight / 2, -.09], [width + .03, baseballFenceHeight, .30], bay % 2 ? '#335d59' : '#3a6660')
    panel.box([0, baseballFenceHeight - .07, .008], [width + .08, .14, .29], '#c3c981')
    panel.box([0, .56, -2.4], [width + .19, 1.12, 4.65], '#4c6667')
    panel.box([0, 1.16, -2.55], [width + .20, .14, 4.4], '#a4b7a9')
    const seats = bay < 0 || bay >= bays ? 3 : 5
    for (let tier = 0; tier < 3; tier++) {
      const deck = 2.64 + tier * 4.2
      const front = -4.1 - tier * 6.4
      panel.box([0, deck - 1.3, front - 4.68], [width + 1.4, 3.3, .32], '#1f3944')
      panel.box([0, deck - .54, front + .15], [width + .86, .32, .52], '#214553')
      panel.box([0, deck - .31, front + .42], [width + .88, .11, .13], bay % 4 ? '#57c1ae' : '#e3b46e')
      if (tier === 2) {
        panel.box([0, deck + 3.35, front - 2], [width + 1.65, .26, 6.8], '#284f5b')
        panel.box([0, deck + 3.25, front + 1.4], [width + 1.6, .16, .15], '#e3efdf')
        panel.box([0, deck + 2.75, front - 4.6], [.19, 1.12, .19], '#406575')
      }
      panel.box([0, deck - .29, front - 2.30], [width + .65, .57, 5.15], '#405d64')
      panel.box([0, deck + .21, front + .17], [width + .48, .43, .22], '#88a7a5')
      for (let row = 0; row < 6; row++) {
        const ground = deck + row * .38
        const seatZ = front - .37 - row * .74
        panel.box([0, (ground + deck) / 2 -.047, seatZ], [width + .44, ground - deck + .14, .79],
          row % 2 ? '#6d888d' : '#5a777e')
        for (let seat = 0; seat < seats; seat++) {
          if (random() < .13) continue
          const seatX = width * ((seat + .64) / (seats + .8) - .5) + (random() - .5) * .10
          const headY = ground + .59 + random() * .13
          people.card([seatX, headY - .29, seatZ + .12], [.30, .32], shirts[Math.floor(random() * shirts.length)])
          people.spectatorHead([seatX, headY, seatZ + .13], skins[Math.floor(random() * skins.length)], '#463c36', true)
        }
      }
      panel.box([0, deck + 2.40, front - 4.74], [width + .7, .23, .36], '#acc3bf')
    }
    s.append(panel, rotation, (x + next) / 2, (z1 + z2) / 2)
    crowd.append(people, rotation, (x + next) / 2, (z1 + z2) / 2)
  }
  // Radial stair towers bridge the widening gap behind each foul pole.
  for (const side of [-1, 1]) {
    for (let slice = 0; slice < 9; slice++) {
      const tower = new Shapes(true)
      for (let tier = 0; tier < 3; tier++) {
        const radius = 4.1 + tier * 6.4
        const height = 2.64 + tier * 4.2
        tower.box([0, height / 2, -radius - 3.2], [(radius + 6.4) * .21, height, 6.5], '#294855')
        tower.box([0, height - .3, -radius], [radius * .22, .15, .25], '#66b6ac')
        for (let row = 0; row < 6; row++) {
          const r = radius + .5 + row * .88
          tower.box([0, height + row * .19, -r], [(r + .5) * .21, .22 + row * .38, .91], '#5a777e')
        }
      }
      tower.box([0,14.39,-18.9],[4.65,.26,7.1],'#284f5b')
      s.append(tower, -side * (.73 + (slice + .5) * .20), side * fenceWidth, baseballFenceZ(fenceWidth))
    }
  }
  s.finish = 'hard'
  const board = baseballBoard
  s.box([board.x, board.y, board.z - .23], [board.width + .65, board.height + .54, .44], '#324c55')
  s.box([board.x, board.y + board.height / 2 + .20, board.z - .095], [board.width + .32, .14, .21], lime)
  for (const side of [-1, 1]) {
    const backstop = new Shapes(true)
    backstop.box([0, 1.1, 0], [22, 2.2, .28], '#264c52')
    for (let row = 0; row < 9; row++) {
      backstop.box([0, 1.55 + row * .42, -.6 - row * .85], [22, 1.6, .88], '#577784')
      backstop.box([0, 2.36 + row * .42, -.45 - row * .85], [22, .1, .6], '#a6c5ba')
    }
    s.append(backstop, side * Math.PI * .90, side * 10, 15)
    s.box([side * 3.55, board.y / 2, board.z - .34], [.39, board.y, .52], '#40595a')
    s.cylinder([side * 26, 9.5, baseballFenceZ(26) - 13.8], .10, .22, 19, '#57757a', 8)
    s.box([side * 26, 19, baseballFenceZ(26) - 13.8], [2.85, .55, .50], '#516b71')
    for (let lamp = -2; lamp <= 2; lamp++)
      s.box([side * 26 + lamp * .49, 19, baseballFenceZ(26) - 13.52], [.38, .32, .057], '#f0efcf')
  }
}

export function buildArena(sport: SportId) {
  const stadium = sport === 'tennis' || sport === 'volleyball'
  const scenery = new Shapes(stadium || sport === 'bowling' || sport === 'baseball')
  const crowd = new Shapes(stadium || sport === 'bowling' || sport === 'baseball')
  const shadowTrees: Vec3[] = []
  const platform=sport==="sword"?new Shapes():undefined
  const courtNet = stadium ? new Shapes(true) : undefined
  if (courtNet) (sport === 'volleyball' ? beachNet : tennisNet)(courtNet)
  if (sport === 'tennis') {
    scenery.finish = 'hard'
    scenery.box([0,-.31,0],[86,.40,100],'#608479')
    court(scenery,'tennis')
    courtStands(scenery,crowd)
    for (const [x,z] of stadiumRing) shadowTrees.push({x,y:.50,z})
  } else if (sport === 'volleyball') {
    beachSurface(scenery)
    courtStands(scenery,crowd,true)
    for (const [[x,z]] of beachStands) shadowTrees.push({x,y:.50,z},{x,y:.50,z:-z})
  } else if (sport === 'bowling') {
    bowling(scenery)
  } else if (sport === 'baseball') {
    baseball(scenery, crowd)
  } else if(sport==='sword'){
    swordCourt(scenery,crowd,platform!)
  } else if(sport==='boxing'){
    boxing(scenery,crowd)
  } else {
    landscape(scenery,sport)
    switch (sport) {
      case 'golf': golf(scenery); break
      default: court(scenery,sport)
    }
    if (sport !== 'golf') {
      const z = -arenas[sport].depth - 3.2
      const seats = 8
      stands(scenery,crowd,-seats*.45-.6,z,seats)
      stands(scenery,crowd,seats*.45+.6,z,seats)
    }
  }
  return { scenery, crowd, courtNet, shadowTrees, platform }
}
