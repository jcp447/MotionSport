export type Side = 0 | 1
export const opposite = (side: Side): Side => side === 0 ? 1 : 0

/** A single regulation set, with a seven-point tiebreak at six games all. */
export class TennisScore {
  points: [number, number] = [0, 0]
  games: [number, number] = [0, 0]
  winner: Side | null = null

  get tiebreak() {
    return this.games[0] === 6 && this.games[1] === 6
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
    if (tiebreakWon || (this.games[side] >= 6 && this.games[side] - this.games[other] >= 2)) {
      this.winner = side
    }
  }

  label(side: Side) {
    if (this.tiebreak) return String(this.points[side])
    if (Math.min(...this.points) >= 3) return this.points[side] > this.points[opposite(side)] ? 'AD' : '40'
    return ['0', '15', '30', '40'][Math.min(3, this.points[side])]
  }
}
