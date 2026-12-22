// Orca Team: with people's own accounts on, Git works in a project under the project's account, which can
// write only there. A new worktree goes beside the project, so the server readies the place for it.
import { chmodSync, existsSync, mkdirSync, readdirSync, statSync } from 'node:fs'
import { basename, dirname, isAbsolute, join } from 'node:path'
import { runProcessSync } from '@orca/process-host'
import {
  folderAccountOf,
  readFolderAccounts,
  realPath,
  type FolderAccounts
} from '@orca/process-host/folder-accounts'
import { SETFACL } from './account-commands'
import { ORCA_AS, PROJECT_ROOTS, areTeamAccountsEnabled } from './account-launch'
import { gateEntries } from './folder-gate'

/** Call before Git runs. Does nothing for any command but one that makes or moves a worktree. */
export function readyWorktreePlace(args: readonly string[], cwd: string | undefined): void {
  const at = args.indexOf('worktree')
  const verb = args[at + 1]
  if (at === -1 || !cwd || (verb !== 'add' && verb !== 'move') || !areTeamAccountsEnabled()) {
    return
  }
  const accounts = readFolderAccounts()
  const project = accounts && folderAccountOf(cwd, accounts)
  const paths = args.slice(at + 2).filter((arg) => isAbsolute(arg))
  const target = verb === 'add' ? paths[0] : paths.at(-1)
  if (!accounts || !project || !target) {
    return
  }
  const parent = dirname(target)
  if (!openToAccount(parent, project.account) || verb === 'move' || existsSync(target)) {
    return
  }
  // Closed to everyone else from its first moment; its people are let in once it is listed.
  command(ORCA_AS, [String(project.account), '--', '/bin/mkdir', '-m', '700', '--', target])
  command(ORCA_AS, [
    String(project.account),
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
export function openToAccount(parent: string, account: number): boolean {
  const accounts = readFolderAccounts()
  if (!accounts) {
    return false
  }
  mkdirSync(parent, { recursive: true, mode: 0o711 })
  const real = realPath(parent)
  if (
    folderAccountOf(real, accounts) ||
    !PROJECT_ROOTS.some((root) => real.startsWith(`${root}/`)) ||
    statSync(real).uid !== process.getuid?.()
  ) {
    return false
  }
  chmodSync(real, isShared(real, account, accounts) ? 0o1711 : 0o711)
  command(SETFACL, ['-m', `u:${account}:rwx,g::---,m::rwx,o::--x`, '--', real])
  return true
}

function isShared(parent: string, account: number, accounts: FolderAccounts): boolean {
  return readdirSync(parent).some((name) => {
    const path = join(parent, name)
    const owner = folderAccountOf(path, accounts)
    return owner !== undefined && owner.account !== account && basename(owner.path) === name
  })
}

function command(program: string, args: string[]): void {
  const { code, stderr } = runProcessSync({ program, args })
  if (code !== 0) {
    throw new Error(`${basename(program)} failed (${code}): ${stderr.trim()}`)
  }
}
