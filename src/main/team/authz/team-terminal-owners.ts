// Orca Team: whose each terminal is, and who else may use it. A terminal that has to start again gets a new
// handle, so its pane remembers the last one and with it whose it is.
export type TerminalLevel = 'view' | 'control'

export type OwnedTerminal = {
  handle: string
  userId: string
  /** The pane's own id, which it keeps when it moves to another tab. */
  leafId?: string | null
  /** The project it was started in, for when the terminal is gone. */
  projectId?: string | null
  /** Its pane was another person's before. */
  wasAnothers?: boolean
}

export type StartedTerminal = {
  handle: string
  userId: string
  leafId?: string
  projectId?: string
  replace?: boolean
  /** Its pane was another person's before, which the store can't tell when that start was never written. */
  wasAnothers?: boolean
}

export class TeamTerminalOwners {
  private readonly owners = new Map<string, OwnedTerminal>()
  private readonly lastInPane = new Map<string, string>()
  /** `${userId}\n${handle}` → the access an admin gave to someone else's terminal. */
  private readonly grants = new Map<string, TerminalLevel>()
  /** Noted here and not yet seen in the store, which may have answered before it was written. */
  private readonly unsaved = new Map<string, StartedTerminal>()

  /** `owners`: oldest first. */
  load(
    owners: readonly OwnedTerminal[],
    grants: readonly { userId: string; agentSessionId: string; level: TerminalLevel }[]
  ): void {
    this.owners.clear()
    this.lastInPane.clear()
    this.grants.clear()
    const saved = new Map(owners.map((terminal) => [terminal.handle, terminal]))
    for (const terminal of owners) {
      this.owners.set(terminal.handle, terminal)
      if (terminal.leafId) {
        this.lastInPane.set(terminal.leafId, terminal.handle)
      }
    }
    for (const { userId, agentSessionId, level } of grants) {
      this.grants.set(`${userId}\n${agentSessionId}`, level)
    }
    for (const started of this.unsaved.values()) {
      const { handle, userId, leafId, replace } = started
      const found = saved.get(handle)
      const isSaved = replace ? found?.userId === userId : found !== undefined
      if (isSaved && (!leafId || found?.leafId === leafId)) {
        this.unsaved.delete(handle)
      } else {
        this.note(started)
      }
    }
  }

  /** The first person noted for a terminal stays its person, unless `replace`. One that starts again in its
   *  pane stays shared as it was, but not when it becomes another person's. Answers with what the store has to
   *  know of it. */
  note(input: StartedTerminal): StartedTerminal {
    const { handle, userId, leafId, projectId, replace } = input
    const before = leafId && (this.lastInPane.get(leafId) ?? handle)
    const last = before ? this.owners.get(before) : undefined
    const person = last?.userId
    const known = this.owners.get(handle)
    const wasAnothers =
      input.wasAnothers || (last ? last.wasAnothers || person !== userId : known?.wasAnothers)
    const started = wasAnothers ? { ...input, wasAnothers } : input
    if (replace || !known) {
      this.owners.set(handle, {
        handle,
        userId,
        leafId: leafId ?? known?.leafId,
        projectId: projectId ?? known?.projectId,
        wasAnothers
      })
      this.unsaved.set(handle, started)
    }
    if (!leafId) {
      return started
    }
    for (const earlier of this.unsaved.values()) {
      // It must not come back over this one when the store is read again.
      if (earlier.leafId === leafId && earlier.handle !== handle) {
        this.unsaved.delete(earlier.handle)
      }
    }
    this.lastInPane.set(leafId, handle)
    if (!before || !person || (person === userId && before === handle)) {
      return started
    }
    const shared = (terminal: string) =>
      [...this.grants].flatMap(([key, level]) => {
        const [grantee, granted] = key.split('\n')
        return granted === terminal ? [[grantee, level] as const] : []
      })
    shared(handle).forEach(([grantee]) => this.grants.delete(`${grantee}\n${handle}`))
    if (person === userId) {
      shared(before).forEach(([grantee, level]) => this.grants.set(`${grantee}\n${handle}`, level))
    }
    return started
  }

  /** What the store may not know yet. */
  unsavedStarts(): StartedTerminal[] {
    return [...this.unsaved.values()]
  }

  ownerOf(handle: string): string | undefined {
    return this.owners.get(handle)?.userId
  }

  /** Where a terminal was started, also when it is gone. */
  placeOf(handle: string): Pick<OwnedTerminal, 'leafId' | 'projectId' | 'wasAnothers'> {
    return this.owners.get(handle) ?? {}
  }

  /** The terminal a pane has or last had. */
  inPane(leafId: string): string | undefined {
    return this.lastInPane.get(leafId)
  }

  granted(userId: string, handle: string): TerminalLevel | undefined {
    return this.grants.get(`${userId}\n${handle}`)
  }

  grantsOf(userId: string): string[] {
    return [...this.grants]
      .filter(([key]) => key.startsWith(`${userId}\n`))
      .map(([key, level]) => `${key} ${level}`)
  }
}
