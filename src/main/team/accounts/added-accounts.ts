// Orca Team: the Claude and Codex accounts that were added in Orca. Orca keeps each in its own data
// folder, which people's accounts can't open, so only the sign-in moves to the shared folder. Settings
// and conversations stay in each person's home, whichever account is selected.
import { lstat, mkdir, readdir, rm } from 'node:fs/promises'
import { join } from 'node:path'
import { ADDED_ACCOUNTS, sharedSignIn, type AiTool } from './added-account-launch'
import { setRepairedCodexAccounts } from './home-repair'
import { onFolderChange, shareSignIn } from './shared-sign-ins'

const FILES: Record<AiTool, string> = { claude: '.credentials.json', codex: 'auth.json' }

export class AddedAccounts {
  private readonly codex = new Set<string>()
  private readonly known = new Set<string>()

  constructor(
    private readonly userDataPath: string,
    /** Codex keeps its sign-in in its home, so each person needs one for each account. */
    private readonly onCodexAdded: () => Promise<void>
  ) {
    setRepairedCodexAccounts(() => this.codexIds())
  }

  codexIds(): readonly string[] {
    return [...this.codex]
  }

  async share(): Promise<void> {
    for (const tool of ['claude', 'codex'] as const) {
      const root = join(this.userDataPath, ADDED_ACCOUNTS[tool])
      await mkdir(root, { recursive: true, mode: 0o700 })
      const look = async (): Promise<void> => {
        const ids = await readdir(root)
        for (const id of ids) {
          await this.shareOne(tool, id, join(root, id))
        }
        await this.forget(tool, ids)
      }
      onFolderChange(root, look)
      await look()
    }
  }

  private async shareOne(tool: AiTool, id: string, folder: string): Promise<void> {
    const shared = sharedSignIn(tool, id)
    if (!shared || this.known.has(folder)) {
      return
    }
    const home = join(folder, 'home')
    if (!(await isFolder(home))) {
      // Orca makes the home itself, a moment after the folder.
      if (await isFolder(folder)) {
        this.known.add(folder)
        onFolderChange(folder, async () => {
          if (this.known.delete(folder)) {
            await this.shareOne(tool, id, folder)
          }
        })
      }
      return
    }
    this.known.add(folder)
    await shareSignIn(home, FILES[tool], shared, false)
    if (tool === 'codex') {
      this.codex.add(id)
      await this.onCodexAdded()
    }
  }

  /** A removed account's sign-in must not stay behind for anyone. */
  private async forget(tool: AiTool, ids: readonly string[]): Promise<void> {
    const root = join(this.userDataPath, ADDED_ACCOUNTS[tool])
    for (const folder of this.known) {
      const id = folder.startsWith(`${root}/`) ? folder.slice(root.length + 1) : null
      const shared = id && !ids.includes(id) ? sharedSignIn(tool, id) : null
      if (id && shared) {
        this.known.delete(folder)
        this.codex.delete(id)
        await rm(shared, { recursive: true, force: true })
      }
    }
  }
}

async function isFolder(path: string): Promise<boolean> {
  return (await lstat(path).catch(() => null))?.isDirectory() ?? false
}
