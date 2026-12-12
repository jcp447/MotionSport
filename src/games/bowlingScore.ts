/** Ten-pin rules including the final frame's fill balls. */
export class BowlingCard {
  readonly frames: number[][] = [[]]

  get done() {
    return this.frames.length === 10 && this.frameEnded(this.frames[9], 9)
  }

  private frameEnded(frame: number[], index: number) {
    if (index < 9) return frame[0] === 10 || frame.length === 2
    if (frame.length < 2) return false
    return frame.length >= (frame[0] + frame[1] >= 10 ? 3 : 2)
  }

  standing(): number {
    if (this.done) return 0
    const current = this.frames[this.frames.length - 1]
    if (!current.length) return 10
    if (this.frames.length < 10 || current.length === 1) return current[0] === 10 ? 10 : 10 - current[0]
    if (current[0] === 10 && current[1] < 10) return 10 - current[1]
    return 10
  }

  add(knocked: number) {
    if (this.done || !Number.isInteger(knocked) || knocked < 0 || knocked > this.standing()) {
      throw new RangeError('Illegal bowling delivery')
    }
    const index = this.frames.length - 1
    const current = this.frames[index]
    current.push(knocked)
    const ended = this.frameEnded(current, index)
    if (ended && index < 9) this.frames.push([])
    return { ended, newRack: !this.done && this.standing() === 10 }
  }

  /** Unresolved strike/spare bonuses keep their score blank until earned. */
  cumulative(): Array<number | null> {
    const all = this.frames.flat()
    let offset = 0
    let total = 0
    return this.frames.map((frame, index) => {
      const start = offset
      offset += frame.length
      if (!this.frameEnded(frame, index)) return null
      const bonus = index === 9 ? 0 : frame[0] === 10 ? 2 : frame[0] + frame[1] === 10 ? 1 : 0
      if (all.length < offset + bonus) return null
      total += all.slice(start, offset + bonus).reduce((a, b) => a + b, 0)
      return total
    })
  }

  get total() {
    return this.cumulative().reduce<number>((last, n) => n ?? last, 0)
  }
}

/** Fill-ball symbols depend on the rack before that delivery. */
export function bowlingSymbols(frame: number[], index: number, foul: ReadonlySet<string> = new Set()) {
  return frame.map((pins,ball)=>{
    const previous = frame[ball-1]
    if (foul.has(index + ':' + ball)) return 'F'
    const fresh = ball===0 || index===9 && previous===10 || index===9 && ball===2 && frame[0]!==10
    if (fresh && pins===10) return 'X'
    if (!fresh && previous+pins===10) return '/'
    return pins===0 ? '–' : String(pins)
  })
}
