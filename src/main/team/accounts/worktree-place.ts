// Orca Team: with people's own accounts on, Git works in a project under the project's account, which can
// write only there. A new worktree goes beside the project, so the server readies the place for it.
import { chmod, lstat, mkdir, readdir, stat } from 'node:fs/promises'
import { dirname, isAbsolute, join } from 'node:path'
import {
  folderAccountOf,
  readFolderAccounts,
  realPath,
  type FolderAccounts
} from '@orca/process-host/folder-accounts'
import { isPathInsideOrEqual } from '#shared/file-access/cross-platform-path'
import { SETFACL, runAccountCommand } from './account-commands'
import {
  CLOSED_SHELVES,
  ORCA_AS,
  PROJECT_ROOTS,
  PROJECT_SHELVES,
  areTeamAccountsEnabled
} from './account-launch'
import { gateEntries } from './folder-gate'

/** What to wait for before Git runs: nothing for any command but one that makes or moves a worktree. */
export function pendingWorktreePlace(
  args: readonly string[],
  cwd: string | undefined
): Promise<void> | undefined {
  const at = args.indexOf('worktree')
  const verb = args[at + 1]
  if (at === -1 || !cwd || (verb !== 'add' && verb !== 'move') || !areTeamAccountsEnabled()) {
    return undefined
  }
  const paths = args.slice(at + 2).filter((arg) => isAbsolute(arg))
  const target = verb === 'add' ? paths[0] : paths.at(-1)
  return target ? readyPlace(cwd, target, verb === 'add') : undefined
}

async function readyPlace(cwd: string, target: string, isNew: boolean): Promise<void> {
  const accounts = readFolderAccounts()
  const project = accounts && folderAccountOf(cwd, accounts)
  if (!project || !(await openToAccount(dirname(target), project.account))) {
    return
  }
  if (!isNew || (await lstat(target).catch(() => null))) {
    return
  }
  // Closed to everyone else from its first moment; its people are let in once it is listed.
  const own = String(project.account)
  await runAccountCommand(ORCA_AS, [own, '--', '/bin/mkdir', '-m', '700', '--', target])
  await runAccountCommand(ORCA_AS, [
    own,
    '--',
    SETFACL,
    '--set',
    gateEntries([], project.account),
    '--',
    target
  ])
}

/** Lets a project's account make worktrees in `parent`, a folder the server made for them. Where several
 *  projects keep theirs, each can rename or remove only its own. Says whether it is such a folder. */
export async function openToAccount(parent: string, account: number): Promise<boolean> {
  const accounts = readFolderAccounts()
  if (!accounts || isInClosedShelf(realPath(parent))) {
    return false
  }
  await mkdir(parent, { recursive: true, mode: 0o711 })
  const real = realPath(parent)
  // Again: a link may have been put there in the meantime.
  if (
    isInClosedShelf(real) ||
    folderAccountOf(real, accounts) ||
    !PROJECT_ROOTS.some((root) => real.startsWith(`${root}/`)) ||
    (await stat(real)).uid !== process.getuid?.()
  ) {
    return false
  }
  const shared = PROJECT_SHELVES.includes(real) || (await isShared(real, account, accounts))
  await chmod(real, shared ? 0o1711 : 0o711)
  await runAccountCommand(SETFACL, [
    '-m',
    `u:${account}:rwx,g::---,m::rwx,o::--x,${closedToOthers()}`,
    '--',
    real
  ])
  return true
}

const isInClosedShelf = (path: string): boolean =>
  CLOSED_SHELVES.some((shelf) => isPathInsideOrEqual(shelf, path))

/** What an agent makes here with its own `git worktree add` is closed to everyone but the project's account,
 *  which owns it, and the server, until the server opens it to the project's people. */
const closedToOthers = (): string =>
  `d:u::rwx,d:u:${process.getuid?.()}:rwx,d:g::---,d:o::---,d:m::rwx`

async function isShared(
  parent: string,
  account: number,
  accounts: FolderAccounts
): Promise<boolean> {
  return (await readdir(parent)).some((name) => {
    const owner = folderAccountOf(join(parent, name), accounts)
    return owner?.account !== account
  })
}
