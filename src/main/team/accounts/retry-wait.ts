// Orca Team: when to try again what failed. A folder that can never be opened is not walked through every few
// seconds, and the log says only once why.

const FIRST_MS = 15_000
const LAST_MS = 10 * 60_000

export class RetryWait {
  private readonly failing = new Map<string, string>()
  private situation = ''
  private wait = 0
  private timer: NodeJS.Timeout | null = null

  constructor(private readonly again: () => void) {}

  failed(what: string, error: unknown): void {
    const reason = reasonOf(error)
    if (this.failing.get(what) !== reason) {
      this.failing.set(what, reason)
      this.startOver()
      console.warn(`[team] ${what}, retrying:`, error)
    }
    if (!this.timer) {
      this.schedule()
    }
  }

  worked(what: string): void {
    if (this.failing.delete(what) && this.failing.size === 0) {
      this.cancel()
      this.wait = 0
    }
  }

  /** What the work depends on. Once that is different, it may well succeed. */
  given(situation: string): void {
    if (this.situation !== situation) {
      this.situation = situation
      this.startOver()
    }
  }

  private startOver(): void {
    this.wait = 0
    if (this.timer) {
      this.cancel()
      this.schedule()
    }
  }

  private schedule(): void {
    this.wait = this.wait === 0 ? FIRST_MS : Math.min(this.wait * 2, LAST_MS)
    this.timer = setTimeout(() => {
      this.timer = null
      this.again()
    }, this.wait).unref()
  }

  private cancel(): void {
    clearTimeout(this.timer ?? undefined)
    this.timer = null
  }
}

/** An `AggregateError` alone only says how many there were. Random names of temporary files don't count. */
function reasonOf(error: unknown): string {
  return error instanceof AggregateError
    ? [error.message, ...error.errors.map(reasonOf)].join('\n')
    : String(error).replaceAll(/[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}/g, '')
}
