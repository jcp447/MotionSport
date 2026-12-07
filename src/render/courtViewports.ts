import type { GameConfig } from '../core/types'

export type CourtViewport = { x: number; y: number; width: number; height: number }

/** Canvas coordinates, starting at the upper left. Both views share one drawing buffer. */
export function courtViewports(width: number, height: number, split: boolean): CourtViewport[] {
  if (!split) return [{x:0,y:0,width,height}]
  if (width >= height) {
    const left = Math.floor(width/2)
    return [{x:0,y:0,width:left,height}, {x:left,y:0,width:width-left,height}]
  }
  const top = Math.floor(height/2)
  return [{x:0,y:0,width,height:top}, {x:0,y:top,width,height:height-top}]
}

export function usesSplitTennis(config: GameConfig, peers: readonly {id: string; connected: boolean}[]) {
  return config.sport === 'tennis' && config.mode !== 'training' && !config.doubles
    && config.players.length === 2 && config.players.every(player =>
      player.id !== 'local' && peers.some(peer=>peer.id === player.id && peer.connected))
}
