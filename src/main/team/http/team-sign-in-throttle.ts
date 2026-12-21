// Orca Team: limits failed sign-in attempts per client address and per email.
const WINDOW_MS = 15 * 60_000
const MAX_FAILURES = 10
const MAX_TRACKED_KEYS = 10_000

export class TeamSignInThrottle {
  private readonly failures = new Map<string, number[]>()

  constructor(private readonly now: () => number = Date.now) {}

  isBlocked(keys: readonly string[]): boolean {
    return keys.some((key) => this.recent(key).length >= MAX_FAILURES)
  }

  recordFailure(keys: readonly string[]): void {
    for (const key of keys) {
      if (!this.failures.has(key) && this.failures.size >= MAX_TRACKED_KEYS) {
        const oldest = this.failures.keys().next().value
        if (oldest !== undefined) {
          this.failures.delete(oldest)
        }
      }
      this.failures.set(key, [...this.recent(key), this.now()])
    }
  }

  clear(keys: readonly string[]): void {
    for (const key of keys) {
      this.failures.delete(key)
    }
  }

  private recent(key: string): number[] {
    const cutoff = this.now() - WINDOW_MS
    return (this.failures.get(key) ?? []).filter((at) => at > cutoff)
  }
}
