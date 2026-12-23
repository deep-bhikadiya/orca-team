// Orca Team: remembers every folder that ever got a project's account, also once Orca no longer lists it.
// Its files can still be an agent's work, so nothing may ever start there with the server's own rights.
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises'
import { dirname } from 'node:path'
import { isPathInsideOrEqual } from '../../../shared/file-access/cross-platform-path'
import { isENOENT } from '../../filesystem/local-file-io/filesystem-path-containment'

export type KeptFolder = {
  path: string
  account: number
  /** Null where only the list of accounts was left to go by. */
  project: string | null
  /** The people who had the project when it was last listed. */
  hadAccess: string[]
  /** The server owns the folder itself, so on a shelf no other account can move it. */
  ownedByServer: boolean
}

/** The folders with an account: what is listed now and all from before, the deepest first. A folder that
 *  opens takes over what is in it. */
export function mergeKept(
  kept: readonly KeptFolder[],
  opening: readonly KeptFolder[],
  closed: readonly KeptFolder[]
): KeptFolder[] {
  const byPath = new Map<string, KeptFolder>()
  for (const folder of [...kept, ...closed]) {
    if (!opening.some(({ path }) => isPathInsideOrEqual(path, folder.path))) {
      byPath.set(folder.path, folder)
    }
  }
  for (const folder of opening) {
    byPath.set(folder.path, folder)
  }
  return [...byPath.values()].toSorted((a, b) => b.path.length - a.path.length)
}

export class KeptFolders {
  private known: KeptFolder[] | null = null
  private saved = ''
  private isDamaged = false

  /** `listed` are the folders on the list that every program of the server reads. */
  constructor(
    private readonly file: string,
    private readonly listed: () => Promise<{ path: string; account: number }[]>
  ) {}

  /** Throws when neither the file nor the list can be read: then no shorter list may replace them. */
  async load(): Promise<KeptFolder[]> {
    if (this.known && !this.isDamaged) {
      return this.known
    }
    const saved = await readKept(this.file)
    const listed = this.known
      ? []
      : await this.listed().catch((error: unknown) => {
          if (!Array.isArray(saved)) {
            throw error
          }
          console.warn('[team] the list of folder accounts is made again:', error)
          return []
        })
    // Another call may have been first.
    if (this.known && !this.isDamaged) {
      return this.known
    }
    if (saved === 'damaged' && !this.isDamaged) {
      console.warn(
        `[team] ${this.file} can't be read, so every folder keeps the account it has now. Repair or delete the file.`
      )
    }
    this.isDamaged = saved === 'damaged'
    const own = Array.isArray(saved) ? saved : []
    const others =
      this.known ??
      listed.map((entry) => ({ ...entry, project: null, hadAccess: [], ownedByServer: false }))
    this.known = [...own, ...others.filter(({ path }) => !own.some((entry) => entry.path === path))]
    return this.known
  }

  async keep(folders: KeptFolder[]): Promise<void> {
    const text = JSON.stringify(folders)
    // A damaged file may still tell a person who had access; it is left for them to repair.
    if (!this.isDamaged && text !== this.saved) {
      await replaceFile(this.file, text)
      this.saved = text
    }
    this.known = folders
  }
}

/** Whole or not at all, and for the server only. */
export async function replaceFile(file: string, text: string): Promise<void> {
  await mkdir(dirname(file), { recursive: true, mode: 0o700 })
  await writeFile(`${file}.new`, text, { mode: 0o600 })
  await rename(`${file}.new`, file)
}

async function readKept(file: string): Promise<KeptFolder[] | 'missing' | 'damaged'> {
  try {
    const rows: unknown = JSON.parse(await readFile(file, 'utf8'))
    return Array.isArray(rows) && rows.every(isKeptFolder) ? rows : 'damaged'
  } catch (error) {
    return isENOENT(error) ? 'missing' : 'damaged'
  }
}

function isKeptFolder(row: unknown): row is KeptFolder {
  return (
    typeof row === 'object' &&
    row !== null &&
    'path' in row &&
    typeof row.path === 'string' &&
    'account' in row &&
    typeof row.account === 'number' &&
    'project' in row &&
    (row.project === null || typeof row.project === 'string') &&
    'hadAccess' in row &&
    Array.isArray(row.hadAccess) &&
    row.hadAccess.every((id) => typeof id === 'string') &&
    'ownedByServer' in row &&
    typeof row.ownedByServer === 'boolean'
  )
}
