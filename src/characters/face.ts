import type { TennisExpression } from '../core/tennisEvents'
import { hairColors, irisColors, kitColors, lipColors, skinColors, type Traits } from './profile'

export const expressions: readonly TennisExpression[] = ['ready','focus','happy','frustrated','surprised','celebrate','defeat']
export const tileSize = 128
function ellipse(c:CanvasRenderingContext2D,x:number,y:number,rx:number,ry:number,fill:string) {
  c.beginPath(); c.ellipse(x,y,Math.max(.5,rx),Math.max(.5,ry),0,0,Math.PI*2); c.fillStyle=fill; c.fill()
}
function curve(c:CanvasRenderingContext2D,x:number,y:number,w:number,h:number,color:string,weight:number) {
  c.beginPath(); c.moveTo(x-w,y); c.quadraticCurveTo(x,y+h,x+w,y); c.strokeStyle=color; c.lineWidth=weight; c.stroke()
}

export function paintFace(c:CanvasRenderingContext2D,p:Traits,expression:TennisExpression,blink=false) {
  const pleased=expression==='happy'||expression==='celebrate'
  const frown=expression==='frustrated'||expression==='defeat'
  const focus=expression==='focus'
  const surprised=expression==='surprised'
  const y=49+p.eyeY*1.35
  const gap=20+p.eyeGap*1.07
  const variant=p.eyes
  const eyeX=[7.1,7.3,8.2,8.8,9.3,8.2,5.5,8.5][variant]
  const eyeY=[7.2,6.1,3.8,4.7,4.5,5.9,5.4,6.3][variant]
  const scale=1+p.eyeSize*.054
  const lip=lipColors[p.mouthColor], brow=hairColors[p.browColor], fur=hairColors[p.beardColor]
  const mouthY=96+p.mouthY*1.27
  const mouthWidth=(p.mouth===2?10:17)*(1+p.mouthSize*.055)
  c.lineCap=c.lineJoin='round'
  if(p.beard) {
    c.save(); c.translate(64,92+p.detailY*.7); c.scale(1+p.detailSize*.054,1+p.detailSize*.054)
    c.fillStyle=fur
    if(p.beard===3) {
      c.beginPath(); c.moveTo(-12,10); c.quadraticCurveTo(0,20,12,10); c.quadraticCurveTo(10,30,0,29); c.quadraticCurveTo(-10,30,-12,10); c.fill()
    } else if(p.beard===4) {
      for(const side of [-1,1]) ellipse(c,side*45,-15,4.2,13,fur)
    } else {
      c.beginPath(); c.moveTo(-42,p.beard===2?-24:-12); c.quadraticCurveTo(-30,13,-13,15); c.quadraticCurveTo(0,21,13,15)
      c.quadraticCurveTo(30,13,42,p.beard===2?-24:-12); c.quadraticCurveTo(41,36,0,35)
      c.quadraticCurveTo(-41,36,-42,p.beard===2?-24:-12); c.fill()
    }
    c.restore()
  }
  for(const side of [-1,1]) {
    const x=64+side*gap
    if(p.makeup || pleased) ellipse(c,64+side*35,72,8,3.7,p.makeup===2?'rgba(181,57,98,.38)':'rgba(190,72,93,.25)')
    if(p.freckles) for(let i=0;i<4;i++) ellipse(c,64+side*(29+i*3.7),73+(i%2)*2.8,1.05,1,'rgba(95,49,42,.62)')
    if(p.wrinkles) curve(c,x,y+11,5,3,'rgba(101,65,57,.44)',1.15)
    c.save(); c.translate(x,y)
    c.rotate(side*(p.eyeTilt*.061+(focus?.12:frown?-.10:variant===5?.23:0)))
    const rx=eyeX*scale, ry=eyeY*scale*(surprised?1.26:focus?.84:1)
    if(blink||expression==='celebrate') {
      curve(c,0,0,rx,expression==='celebrate'?-7:1.6,'#262029',2.45)
    } else {
      c.save()
      c.beginPath()
      if(variant===3||variant===5||variant===7) {
        c.moveTo(-rx,0); c.quadraticCurveTo(-rx*.28,-ry*1.75,rx,-ry*.13); c.quadraticCurveTo(rx*.48,ry*1.45,-rx,0)
      } else c.ellipse(0,0,rx,ry,0,0,Math.PI*2)
      c.fillStyle='#fffbeb'; c.fill(); c.clip()
      ellipse(c,side*-.65,.4,ry*.80,ry*1.02,irisColors[p.eyeColor])
      ellipse(c,side*-.65,.4,ry*.51,ry*.68,'#231d24')
      if(ry>4.8) ellipse(c,-1.4,-1.7,1.15,1.1,'#fff9e6')
      c.restore()
      curve(c,0,-ry*.48,rx*.94,-ry*.82,p.makeup===2?'#492c46':'#33272b',1.72)
    }
    c.restore()
    c.save()
    c.translate(64+side*(gap+p.browGap*.9),y-13+p.browY*1.25+(surprised?-4:focus?1.5:0))
    c.rotate(side*(p.browTilt*.055+(focus||frown?.23:p.brows===2?-.25:0)))
    const w=([9.5,10,10,10,7,13][p.brows])*(1+p.browSize*.073)
    const weight=3.0+p.browWeight*.45
    if(p.brows===3) {
      c.beginPath(); c.moveTo(-w,1); c.lineTo(-side*w*.17,-4); c.lineTo(w,0)
      c.lineWidth=weight;c.strokeStyle=brow;c.stroke()
    } else curve(c,0,0,w,p.brows===1?-6:-1,brow,weight)
    c.restore()
  }
  if(p.mole) ellipse(c,p.mole===1?98:29,78+p.detailY,1.75+p.detailSize*.13,1.65,'#5a3934')
  if(p.moustache) {
    for(const side of [-1,1]) {
      c.save(); c.translate(64+side*(7+p.detailSize*.4),83+p.detailY*.9); c.rotate(side*(p.moustache===2?.35:.15))
      ellipse(c,0,0,(p.moustache===3?10:7)+p.detailSize*.45,p.moustache===1?2:3.5,fur)
      c.restore()
    }
  }
  if(surprised||p.mouth===3&&!frown&&!pleased) {
    ellipse(c,64,mouthY,mouthWidth*.62,surprised?9:5.5,lip)
    ellipse(c,64,mouthY+2.5,mouthWidth*.40,2.1,'#c47675')
  } else if(pleased || p.mouth===7&&!frown&&!focus) {
    c.beginPath();c.moveTo(64-mouthWidth,mouthY-3);c.quadraticCurveTo(64,mouthY+2,64+mouthWidth,mouthY-3)
    c.quadraticCurveTo(64,mouthY+19,64-mouthWidth,mouthY-3);c.fillStyle=lip;c.fill()
    c.save();c.clip();c.fillStyle='#fff9e7';c.fillRect(64-mouthWidth,mouthY-4,mouthWidth*2,7);c.restore()
  } else {
    const bend=frown||p.mouth===5?-6:p.mouth===0?10:p.mouth===4?0:3
    if(p.mouth===6&&!frown) ellipse(c,64,mouthY+1,mouthWidth*.78,4,lip)
    curve(c,64,mouthY,mouthWidth,bend,lip,p.mouth===6?2.3:2.9)
  }
  if(p.glasses) {
    const frame=kitColors[p.glassesColor], lens=['transparent','rgba(95,149,186,.14)','rgba(167,125,58,.21)','rgba(65,49,64,.28)'][p.lens]
    const g=[0,1.0,1.06,1.04,1.0,1.20,.84][p.glasses]*(1+p.glassesSize*.032)
    const w=(p.glasses===2?17:15)*g, h=(p.glasses===3?10.3:13.6)*g
    const gy=y+p.glassesY*.86
    c.lineWidth=2.7;c.strokeStyle=frame;c.fillStyle=lens
    for(const side of [-1,1]) {
      c.beginPath()
      if(p.glasses===3||p.glasses===4) c.roundRect(64+side*gap-w,gy-h,w*2,h*2,4.1)
      else c.ellipse(64+side*gap,gy,w,h,0,0,Math.PI*2)
      c.fill();c.stroke()
    }
    c.beginPath();c.moveTo(64-gap+w-1,gy-1);c.quadraticCurveTo(64,gy-5,64+gap-w+1,gy-1);c.stroke()
  }
}

export function faceAtlas(p:Traits) {
  const map=document.createElement('canvas')
  map.width=tileSize*4; map.height=tileSize*2
  const c=map.getContext('2d')!
  for(let i=0;i<8;i++) {
    c.save();c.translate((i%4)*tileSize,Math.floor(i/4)*tileSize)
    paintFace(c,p,expressions[i]??'ready',i===7)
    c.restore()
  }
  return map
}

/** Lightweight portrait for the HUD and for browsers without WebGL. */
export function paintPortrait(canvas:HTMLCanvasElement,p:Traits) {
  const c=canvas.getContext('2d')
  if(!c) return
  const size=canvas.width
  const hair=hairColors[p.hairColor], skin=skinColors[p.skin]
  c.clearRect(0,0,size,size);c.save();c.scale(size/128,size/128)
  const width=[38,42,35,39,41,38,40,38,41][p.head]
  ellipse(c,64,126,37,21,kitColors[p.shirt])
  if([6,7,8,9,12].includes(p.hair)) ellipse(c,64,63,width+3,p.hair===7||p.hair===8?53:43,hair)
  if(p.ears) for(const side of [-1,1]) ellipse(c,64+side*width*.97,65,p.ears===1?5:6.5,10,skin)
  c.beginPath();c.moveTo(64,15)
  c.bezierCurveTo(64-width*1.26,14,64-width*1.20,75,64-width*(.66+p.jaw*.03),95)
  c.quadraticCurveTo(64,125,64+width*(.66+p.jaw*.03),95)
  c.bezierCurveTo(64+width*1.20,75,64+width*1.26,14,64,15);c.fillStyle=skin;c.fill()
  if(p.hair) {
    c.fillStyle=hair;c.beginPath();c.moveTo(64-width,55);c.bezierCurveTo(64-width-9,0,64+width+7,-2,64+width,54)
    if(p.hair===11) c.quadraticCurveTo(64,35,64-width,55)
    else if(p.hair===3) c.quadraticCurveTo(59,50,73,30)
    else c.quadraticCurveTo(67,p.hair===10?13:25,64-width,55)
    c.fill()
  }
  ellipse(c,64,73+p.noseY*.7,3.4+p.noseSize*.22,3,'rgba(116,66,50,.29)')
  c.translate(12,13);c.scale(.81,.81);paintFace(c,p,'ready');c.restore()
}
