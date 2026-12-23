/** How far a running `git clone --progress` is. */
export type CloneProgress = {
  phase: string
  percent: number
  /** Size and speed as Git prints them, while it is downloading. */
  transfer?: string
}

/** The last step in a piece of Git's progress output. */
export function parseCloneProgress(text: string): CloneProgress | null {
  for (const line of text.split(/[\r\n]+/).toReversed()) {
    const match = /^([\w\s]+):\s+(\d+)%(?: \([\d/]+\))?(?:, ([\d.]+ \w+ \| [\d.]+ \w+\/s))?/.exec(
      line
    )
    if (match) {
      const [, phase = '', percent = '0', transfer] = match
      return {
        phase: phase.trim(),
        percent: Number.parseInt(percent, 10),
        ...(transfer ? { transfer } : {})
      }
    }
  }
  return null
}
