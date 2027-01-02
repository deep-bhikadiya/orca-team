import { lstatSync, readFileSync, realpathSync, statSync, type Stats } from 'node:fs'
import { basename, delimiter, dirname, join, resolve } from 'node:path'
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
    /** What goes before a program that Orca runs there, after the helper's own arguments. */
    view?: string[]
  }[]
  /** The same for people's terminals and for chats, by account; null for those who see everything. */
  views?: Record<string, string[] | null>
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

/** The spec as the account of the folder it runs in, or of whoever made that folder when the server doesn't
 *  know it yet. A folder of the server's own leaves it as the server. */
export function underFolderAccount(
  spec: ProcessSpec,
  accounts: FolderAccounts | null = readFolderAccounts()
): ProcessSpec {
  if (!accounts || startsUnderAccount(spec, accounts.helper)) {
    return spec
  }
  const folders = workingFolders(spec)
  const folder =
    firstOf(folders, (path) => folderAccountOf(path, accounts)) ??
    firstOf(folders, (path) => unlistedAccountOf(path, accounts))
  return folder ? asAccount(spec, folder, accounts.helper) : withoutPlantedGit(spec, folders)
}

function firstOf<T>(paths: string[], find: (path: string) => T | undefined): T | undefined {
  for (const path of paths) {
    const found = find(path)
    if (found !== undefined) {
      return found
    }
  }
  return undefined
}

/** Everyone in the project can read what its programs are given: a Git hook of theirs is enough. Agents that
 *  Orca runs come with an account already, and get the sign-ins there. */
const SERVER_ONLY_ENV: ReadonlySet<string> = new Set([
  'GH_CONFIG_DIR',
  'GH_TOKEN',
  'GITHUB_TOKEN',
  'GH_ENTERPRISE_TOKEN',
  'GITHUB_ENTERPRISE_TOKEN',
  'ANTHROPIC_API_KEY',
  'ANTHROPIC_BASE_URL',
  'CLAUDE_CODE_OAUTH_TOKEN',
  'CLAUDE_SECURESTORAGE_CONFIG_DIR',
  'OPENAI_API_KEY',
  'OPENAI_BASE_URL',
  'CODEX_API_KEY'
])

function asAccount(spec: ProcessSpec, folder: FolderEntry, helper: string): ProcessSpec {
  const env: NodeJS.ProcessEnv = {}
  for (const [key, value] of Object.entries({ ...(spec.env ?? process.env), ...folder.env })) {
    if (!key.startsWith('ORCA_TEAM_') && !SERVER_ONLY_ENV.has(key)) {
      env[key] = folder.replacedEnv[key] ?? value
    }
  }
  return {
    ...spec,
    program: helper,
    args: [
      String(folder.account),
      '--',
      // With the server's own process gone, nothing else could end what is in the view.
      ...(folder.view ? [...folder.view, '--die-with-parent', '--'] : []),
      spec.program,
      ...(spec.args ?? [])
    ],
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

/** For a folder on no list: a project's agent can make one beside the project, or be the owner of the
 *  repository that a folder's `.git` leads to. The server's own rights must not run what is in there. */
function unlistedAccountOf(path: string, accounts: FolderAccounts): FolderEntry | undefined {
  const repository = repositoryOf(path)
  const listed = repository && folderAccountOf(repository, accounts)
  if (listed) {
    return listed
  }
  const maker = makerOf(path) ?? (repository && makerOf(repository))
  if (!maker) {
    return undefined
  }
  const known = accounts.folders.find(({ account }) => account === maker)
  if (!known) {
    throw new Error(
      `Nothing can be started in ${path}: it belongs to account ${maker}, which is not a project's.`
    )
  }
  return known
}

/** The account that `orca-as` could run something as; undefined for the server's and the system's files. */
const personOf = (found: Stats | undefined): number | undefined =>
  found && found.uid > 20_000 && found.uid < 60_000 ? found.uid : undefined

/** Who made the folder or anything above it, both as it is written and where it leads: a link of theirs
 *  could lead elsewhere a moment later. */
function makerOf(path: string): number | undefined {
  return firstOf([resolve(path), realPath(path)], (start) =>
    firstOf(upwards(start), (at) => personOf(onDisk(at)))
  )
}

/** The repository Git would find from a folder, looking only where no one else could have put one. */
function repositoryOf(path: string): string | undefined {
  const start = realPath(path)
  const shared = sharedAbove(start)
  for (const at of upwards(start)) {
    if (at === shared || (at === start && isShared(at))) {
      return undefined
    }
    const git = join(at, '.git')
    const found = onDisk(git)
    if (found) {
      // One that is not the server's is never read: it could be a pipe that nobody writes to.
      const leadsTo =
        found.isFile() && personOf(found) === undefined
          ? /^gitdir: (.+)/.exec(readFileSync(git, 'utf8'))?.[1]
          : undefined
      return leadsTo ? resolve(at, leadsTo) : git
    }
  }
  return undefined
}

/** Keeps Git from using a repository that others could put in a folder they share, such as the one that
 *  holds everyone's projects. Not decided by looking for one: it could appear a moment later. */
function withoutPlantedGit(spec: ProcessSpec, folders: string[]): ProcessSpec {
  const real = folders.map(realPath)
  const ceilings = real.map(sharedAbove).filter((path) => path !== undefined)
  const startsShared =
    ['git', 'gh'].includes(basename(spec.program)) && isShared(real.at(-1) ?? '/')
  if (ceilings.length === 0 && !startsShared) {
    return spec
  }
  const env = { ...(spec.env ?? process.env) }
  if (ceilings.length > 0) {
    env.GIT_CEILING_DIRECTORIES = [env.GIT_CEILING_DIRECTORIES, ...new Set(ceilings)]
      .filter(Boolean)
      .join(delimiter)
  }
  if (startsShared) {
    // Git looks in the folder it starts in whatever the ceiling is. This makes it find no repository.
    env.GIT_DIR = '/dev/null'
  }
  return { ...spec, env }
}

const sharedAbove = (path: string): string | undefined => upwards(path).slice(1).find(isShared)

/** With an access list, the group's rights are the most that anyone on the list can have. */
function isShared(path: string): boolean {
  const found = onDisk(path)
  return found !== undefined && found.isDirectory() && (found.mode & 0o022) !== 0
}

/** The path and every folder above it. */
function upwards(path: string): string[] {
  const above = dirname(path)
  return above === path ? [path] : [path, ...upwards(above)]
}

/** Undefined also where the server can't look: it can't start anything there either. */
function onDisk(path: string): Stats | undefined {
  try {
    return lstatSync(path, { throwIfNoEntry: false })
  } catch {
    return undefined
  }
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
