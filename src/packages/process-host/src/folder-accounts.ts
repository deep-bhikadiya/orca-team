import { readFileSync, realpathSync, statSync } from 'node:fs'
import { basename, dirname, join, resolve } from 'node:path'
import type { ProcessSpec } from './process-spec'

/** Folders whose programs run under an account of their own, which is all those programs can reach. */
export type FolderAccounts = {
  /** Starts a program under another account: `<helper> <account> -- <program> [args]`. */
  helper: string
  folders: {
    path: string
    account: number
    env: Record<string, string>
    /** Used only where the program would get the variable anyway. */
    replacedEnv: Record<string, string>
  }[]
}

/** Where the server lists them. Every process and thread that starts programs reads the same file. */
export function folderAccountsFile(env: NodeJS.ProcessEnv = process.env): string | null {
  return process.platform === 'linux' && env.ORCA_TEAM_ACCOUNTS === '1' && env.ORCA_USER_DATA_PATH
    ? join(env.ORCA_USER_DATA_PATH, 'orca-team', 'folder-accounts.json')
    : null
}

let read: { stamp: string; accounts: FolderAccounts } | null = null

/** The list as it is now; null before the server first writes it, when no one but the server can put
 *  files in a project. An unreadable list throws: nothing starts rather than start with too many rights. */
export function readFolderAccounts(): FolderAccounts | null {
  const file = folderAccountsFile()
  if (!file) {
    return null
  }
  const stat = statSync(file, { throwIfNoEntry: false })
  if (!stat) {
    return null
  }
  const stamp = `${stat.ino}:${stat.mtimeMs}:${stat.size}`
  if (read?.stamp !== stamp) {
    // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: only this server writes the file.
    read = { stamp, accounts: JSON.parse(readFileSync(file, 'utf8')) as FolderAccounts }
  }
  return read.accounts
}

/** The spec as the account of the folder it runs in; unchanged where no folder has one. */
export function underFolderAccount(
  spec: ProcessSpec,
  accounts: FolderAccounts | null = readFolderAccounts()
): ProcessSpec {
  if (!accounts || startsUnderAccount(spec, accounts.helper)) {
    return spec
  }
  const folder = workingFolders(spec)
    .map((path) => folderAccountOf(path, accounts))
    .find((entry) => entry !== undefined)
  if (!folder) {
    return spec
  }
  const env: NodeJS.ProcessEnv = {}
  for (const [key, value] of Object.entries({ ...(spec.env ?? process.env), ...folder.env })) {
    if (!key.startsWith('ORCA_TEAM_') && key !== 'GH_CONFIG_DIR') {
      env[key] = folder.replacedEnv[key] ?? value
    }
  }
  return {
    ...spec,
    program: accounts.helper,
    args: [String(folder.account), '--', spec.program, ...(spec.args ?? [])],
    env
  }
}

/** Already under someone's account, by itself or through Orca's own process owner. Only the place where
 *  the program is named counts: a file in a project can have any name. */
function startsUnderAccount({ program, args = [] }: ProcessSpec, helper: string): boolean {
  return (
    program === helper ||
    (basename(program) === 'orca-provider-exec' && args[args.indexOf('--') + 1] === helper)
  )
}

type FolderEntry = FolderAccounts['folders'][number]

/** By how the path is written, else by where it leads: a link that someone made in one project must never
 *  give Git the account of the project it points to. */
export function folderAccountOf(path: string, accounts: FolderAccounts): FolderEntry | undefined {
  return innermost(resolve(path), accounts) ?? innermost(realPath(path), accounts)
}

function innermost(path: string, { folders }: FolderAccounts): FolderEntry | undefined {
  let found: FolderEntry | undefined
  for (const entry of folders) {
    const holds = path === entry.path || path.startsWith(`${entry.path}/`)
    if (holds && entry.path.length > (found?.path.length ?? 0)) {
      found = entry
    }
  }
  return found
}

/** Where the program works: its folder, and those git is pointed at. */
function workingFolders(spec: ProcessSpec): string[] {
  const from = String(spec.cwd ?? process.cwd())
  const folders = [from]
  const args = basename(spec.program) === 'git' ? (spec.args ?? []) : []
  for (const [at, arg] of args.entries()) {
    const path =
      /^--(?:git-dir|work-tree)=(.+)$/.exec(arg)?.[1] ??
      (['-C', '--git-dir', '--work-tree'].includes(arg) ? args[at + 1] : undefined)
    if (path) {
      folders.push(resolve(from, path))
    }
  }
  return folders
}

/** Through links, for as much of the path as exists. */
export function realPath(path: string): string {
  try {
    return realpathSync(path)
  } catch {
    const above = dirname(path)
    return above === path ? path : join(realPath(above), basename(path))
  }
}
