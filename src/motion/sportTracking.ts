import { isPoseSport } from '../core/volleyball'

export const supportsMotionTracking = (sport: string | null) =>
  isPoseSport(sport) || sport === 'baseball' || sport === 'sword' || sport === 'boxing' || sport === 'golf' || sport === 'pingpong' || sport === 'dance'
