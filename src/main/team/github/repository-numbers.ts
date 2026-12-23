// Orca Team: GitHub's own number for a repository's name, as a person's account sees it. A repository keeps
// its number under a new name, and another one can take its old name.
import type { AskGithub } from './github-repository'

const KNOWN_MS = 5 * 60_000
/** Shorter, so that someone who just got access doesn't wait. */
const UNKNOWN_MS = 30_000
const MINUTE_MS = 60_000
/** A project's programs can name anything, and each name costs a call of the person's hourly limit. */
const OTHER_NAMES_A_MINUTE = 10

/** Null: this person can't open it. Undefined: GitHub was not asked or did not say. */
type RepositoryNumber = number | null | undefined
type Asking = { userId: string; token: string }

export class RepositoryNumbers {
  private readonly answers = new Map<string, { until: number; number: Promise<RepositoryNumber> }>()
  /** The last sure answers for names of linked repositories. */
  private readonly last = new Map<string, number>()
  private readonly others = new Map<string, { until: number; count: number }>()

  constructor(
    private readonly ask: AskGithub,
    private readonly now: () => number
  ) {}

  /** While GitHub doesn't answer, a linked name keeps the number it had. */
  ofLinked(name: string, asking: Asking): Promise<RepositoryNumber> {
    const key = keyOf(name, asking)
    return this.once(key, async () => {
      const number = await this.numberOf(name, asking)
      if (number === undefined) {
        return this.last.get(key)
      }
      if (number === null) {
        this.last.delete(key)
      } else {
        this.last.set(key, number)
      }
      return number
    })
  }

  ofOther(name: string, project: string, asking: Asking): Promise<RepositoryNumber> {
    // Kept apart, so that a name nobody asked about yet is asked about as soon as it is linked.
    return this.once(`other ${keyOf(name, asking)}`, async () =>
      this.mayAsk(`${asking.userId} ${project}`) ? this.numberOf(name, asking) : undefined
    )
  }

  private numberOf(name: string, { token }: Asking): Promise<RepositoryNumber> {
    return this.ask(token, name).then(
      (found) => found?.id ?? null,
      () => undefined
    )
  }

  private mayAsk(who: string): boolean {
    dropEnded(this.others, this.now())
    const minute = this.others.get(who) ?? { until: this.now() + MINUTE_MS, count: 0 }
    this.others.set(who, minute)
    minute.count += 1
    return minute.count <= OTHER_NAMES_A_MINUTE
  }

  private once(key: string, find: () => Promise<RepositoryNumber>): Promise<RepositoryNumber> {
    const now = this.now()
    dropEnded(this.answers, now)
    const known = this.answers.get(key)
    if (known) {
      return known.number
    }
    const answer = { until: now + KNOWN_MS, number: find() }
    this.answers.set(key, answer)
    void answer.number.then((number) => {
      answer.until = now + (typeof number === 'number' ? KNOWN_MS : UNKNOWN_MS)
    })
    return answer.number
  }
}

const keyOf = (name: string, { userId }: Asking): string => `${userId} ${name.toLowerCase()}`

function dropEnded(entries: Map<string, { until: number }>, now: number): void {
  for (const [key, { until }] of entries) {
    if (until <= now) {
      entries.delete(key)
    }
  }
}
