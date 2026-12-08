import type { GameFrame } from '../core/types'

export type Side = 0 | 1
export const opposite = (side: Side): Side => side === 0 ? 1 : 0

/** A set with a two-game margin and a seven-point tiebreak, or one regular game. */
export class TennisScore {
  readonly target: number
  constructor(target = 6) {
    this.target = Number.isInteger(target) && target >= 1 && target <= 6 ? target : 6
  }
  points: [number, number] = [0, 0]
  games: [number, number] = [0, 0]
  winner: Side | null = null

  get tiebreak() {
    return this.target > 1 && this.games.every(games => games === this.target)
  }

  get pointNumber() {
    return this.points[0] + this.points[1]
  }

  server(slots: 2 | 4) {
    const games = this.games[0] + this.games[1]
    const change = this.tiebreak ? Math.floor((this.pointNumber + 1) / 2) : 0
    return (games + change) % slots
  }

  award(side: Side) {
    if (this.winner !== null) return
    const other = opposite(side)
    this.points[side]++
    const needed = this.tiebreak ? 7 : 4
    if (this.points[side] < needed || this.points[side] - this.points[other] < 2) return
    const tiebreakWon = this.tiebreak
    this.games[side]++
    this.points = [0, 0]
    if (tiebreakWon || (this.games[side] >= this.target && this.games[side] - this.games[other] >= (this.target === 1 ? 1 : 2))) {
      this.winner = side
    }
  }

  get matchPoint() {
    return ([0,1] as Side[]).some(side=>{
      const points = this.points[side]+1, other = opposite(side)
      const winsSet = this.tiebreak || (this.games[side]+1 >= this.target
        && this.games[side]+1-this.games[other] >= (this.target === 1 ? 1 : 2))
      return winsSet && points >= (this.tiebreak ? 7 : 4) && points-this.points[other] >= 2
    })
  }

  label(side: Side) {
    if (this.tiebreak) return String(this.points[side])
    if (Math.min(...this.points) >= 3) return this.points[side] > this.points[opposite(side)] ? 'AD' : '40'
    return ['0', '15', '30', '40'][Math.min(3, this.points[side])]
  }
}

/** Tennis calls read the server's score first. Only the tiebreak uses cardinal scores. */
export function tennisScoreClips(score: TennisScore, servingSide: Side) {
  const receiver = opposite(servingSide)
  const serverPoints = score.points[servingSide], receiverPoints = score.points[receiver]
  if (score.tiebreak) {
    const number = (points: number) => points<=100 ? ['number-'+points] : [...String(points)].map(n=>'number-'+n)
    if (serverPoints === receiverPoints) return [...number(serverPoints),'all']
    return [...number(serverPoints),'versus',...number(receiverPoints)]
  }
  if (serverPoints >= 3 && receiverPoints >= 3) {
    if (serverPoints === receiverPoints) return ['deuce']
    return [serverPoints>receiverPoints ? 'advServer' : 'advReceiver']
  }
  return ['score-'+Math.min(3,serverPoints)+'-'+Math.min(3,receiverPoints)]
}

export function tennisResultWon(frame: GameFrame, slot: number) {
  const side = frame.tennis?.presentation?.winner
  return side !== undefined ? side === slot%2 : frame.winner !== undefined && frame.winner >= 0 && frame.winner%2 === slot%2
}
