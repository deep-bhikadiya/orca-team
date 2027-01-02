// Orca Team: remembers who could reach each project since its account was last cleared. Whoever is missing
// from the people there are now has left, also when they left while the server was off or restarting.
import { readFile } from 'node:fs/promises'
import { isENOENT } from '../../filesystem/local-file-io/filesystem-path-containment'
import type { FolderAccount } from './folder-account-list'
import { replaceFile } from './kept-folders'

/** Stands for people a damaged file no longer names. */
const UNKNOWN = ''

export class ProjectPeople {
  private known: Map<string, readonly string[]> | null = null
  private isDamaged = false
  private saved = ''
  private saving: Promise<void> = Promise.resolve()

  constructor(
    private readonly file: string,
    private readonly peopleFor: (project: string) => readonly string[]
  ) {}

  async projects(): Promise<string[]> {
    return [...(await this.load()).keys()]
  }

  /** The people who had the project and no longer do. */
  async lost(project: string): Promise<string[]> {
    const now = this.peopleFor(project)
    return ((await this.load()).get(project) ?? []).filter((id) => !now.includes(id))
  }

  /** Adds the people there are now. Saved before the project opens to them. */
  async note(...projects: string[]): Promise<void> {
    const known = await this.load()
    for (const project of projects) {
      const before = known.get(project) ?? (this.isDamaged ? [UNKNOWN] : [])
      known.set(project, [...new Set([...before, ...this.peopleFor(project)])])
    }
    await this.save(known)
  }

  /** Nothing of these people is left in the project's account. */
  async cleared(project: string, lost: readonly string[]): Promise<void> {
    const known = await this.load()
    known.set(
      project,
      (known.get(project) ?? []).filter((id) => !lost.includes(id))
    )
    await this.save(known)
  }

  /** One that never comes back. */
  async forget(project: string): Promise<void> {
    const known = await this.load()
    known.delete(project)
    await this.save(known)
  }

  private async save(known: ReadonlyMap<string, readonly string[]>): Promise<void> {
    const saving = this.saving.then(async () => {
      const text = JSON.stringify(Object.fromEntries(known))
      if (text !== this.saved) {
        await replaceFile(this.file, text)
        this.saved = text
      }
    })
    this.saving = saving.catch(() => {})
    await saving
  }

  private async load(): Promise<Map<string, readonly string[]>> {
    if (!this.known) {
      const saved = await readPeople(this.file)
      if (!saved && !this.known) {
        this.isDamaged = true
        console.warn(
          `[team] ${this.file} can't be read, so every project's account is cleared once`
        )
      }
      // Another call may have been first.
      this.known ??= saved ?? new Map()
    }
    return this.known
  }
}

/** The same for each folder by its path, closed ones too. */
export class FolderPeople extends ProjectPeople {
  private readonly accounts: Map<string, number>

  constructor(file: string, peopleFor: (account: number) => readonly string[]) {
    const accounts = new Map<string, number>()
    super(file, (folder) => {
      const account = accounts.get(folder)
      return account === undefined ? [] : peopleFor(account)
    })
    this.accounts = accounts
  }

  /** Those noted before are noted again, for whoever has got their project since. */
  noteFolders(folders: readonly FolderAccount[] = []): Promise<void> {
    for (const { path, account } of folders) {
      this.accounts.set(path, account)
    }
    return this.note(...this.accounts.keys())
  }
}

/** Null for a damaged file. */
async function readPeople(file: string): Promise<Map<string, readonly string[]> | null> {
  try {
    const saved: unknown = JSON.parse(await readFile(file, 'utf8'))
    const entries = typeof saved === 'object' && saved !== null ? Object.entries(saved) : [null]
    return entries.every(isEntry) ? new Map(entries) : null
  } catch (error) {
    return isENOENT(error) ? new Map() : null
  }
}

const isEntry = (entry: unknown): entry is [string, string[]] =>
  Array.isArray(entry) &&
  Array.isArray(entry[1]) &&
  entry[1].every((id: unknown) => typeof id === 'string')
