import {useEffect,useLayoutEffect,useState,useSyncExternalStore} from 'react'
import type {Lang,Player} from '../core/types'
import type {HostRoom,PeerInfo} from '../net/host'
import './matchGate.css'

export function missingPlayer(players:Player[],peers:readonly PeerInfo[]) {
  for(const player of players){
    if(player.id==='local'||player.id==='camera-2') continue
    const peer=peers.find(p=>p.id===player.id)
    if(!peer?.connected||!peer.calibrated)return {name:player.name,offline:!peer?.connected}
  }
}

export function countdownAt(ms:number){
  return ms<3000?3-Math.floor(ms/1000):ms<3480?0:null
}

// Neither closing a menu nor a single handset reporting ready releases the engine.
// A new loss cancels the countdown. A normal menu pause doesn't require calibration.
export function useMatchGate(room:HostRoom,players:Player[],cameraPending:boolean,loaded:boolean,manual:boolean,finished:boolean) {
  const peers=useSyncExternalStore(room.subscribe,room.getSnapshot)
  const missing=missingPlayer(players,peers)
  const waiting=!loaded||cameraPending||!!missing
  const [digit,setDigit]=useState<number|null>(3)
  useLayoutEffect(()=>{
    if(waiting&&!finished)setDigit(3)
  },[waiting,finished])
  const counting=!finished&&!waiting&&!manual&&digit!==null
  useEffect(()=>{
    if(!counting)return
    let start=performance.now()
    const tick=()=>{
      if(document.hidden){start=performance.now();setDigit(3);return}
      setDigit(countdownAt(performance.now()-start))
    }
    const reset=()=>{start=performance.now();setDigit(3)}
    reset()
    const id=setInterval(tick,40)
    document.addEventListener('visibilitychange',reset)
    return ()=>{clearInterval(id);document.removeEventListener('visibilitychange',reset)}
  },[counting])
  return {missing,waiting,paused:manual||(!finished&&(waiting||digit!==null)),digit:counting?digit:null}
}

export function StartSignal({gate,lang,prompt}:{gate:ReturnType<typeof useMatchGate>,lang:Lang,prompt?:string}){
  const es=lang==='es'
  const {digit,missing}=gate
  const phone=missing&&missing.name+' · '+(missing.offline?(es?'Reconecta el mando':'Reconnect controller'):
    (es?'Calibra el móvil en plano o elige Solo táctil':'Calibrate the phone flat or choose Touch only'))
  if(!phone&&!prompt&&digit===null)return null
  return <div className="start-signal" role="status" data-testid="start-signal">
    {digit!==null?<strong key={digit}>{digit||(es?'¡YA!':'GO!')}</strong>:
      <div><b>{es?'Preparando la partida':'Getting ready'}</b>
      {prompt&&<span>{prompt}</span>}{phone&&<span>{phone}</span>}</div>}
  </div>
}
