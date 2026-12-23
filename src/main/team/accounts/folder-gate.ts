// Orca Team: who may enter a project's folder. Everything in it is open to whoever gets through.
import type { Stats } from 'node:fs'
import { SETFACL, type AccountCommand } from './account-commands'
import { ORCA_AS } from './account-launch'

const FIND = '/usr/bin/find'

/** What new files and folders in a project get, whatever the program's umask is. */
const INHERITED = 'd:u::rwx,d:g::rwx,d:o::rwx'

/** The access list of a project's top folder. A folder its project's account made is the account's own,
 *  so the server is named too. */
export function gateEntries(accounts: readonly number[], owner?: number): string {
  const server = process.getuid?.()
  const named = new Set(owner === undefined || server === undefined ? [] : [server])
  for (const account of accounts) {
    named.add(account)
  }
  const people = [...named].map((uid) => `u:${uid}:rwx,`).join('')
  return `u::rwx,${people}g::---,o::---,m::rwx,${INHERITED}`
}

/** Tells a folder from one made later at the same place: the disk gives a removed folder's number out again. */
export const folderIdentity = ({ ino, birthtimeMs }: Pick<Stats, 'ino' | 'birthtimeMs'>): string =>
  `${ino}@${birthtimeMs}`

/** Files made in an open folder get its access by themselves. The server's own older ones need this, and
 *  those of a worktree that a project's agent made: its account can open them, but private ones stay so. */
export function openInside(path: string, owner: number, run: AccountCommand): Promise<string> {
  const isServers = owner === process.getuid?.()
  const [file, ...before] = isServers ? [FIND] : [ORCA_AS, String(owner), '--', FIND]
  return run(file, [
    ...before,
    path,
    '-xdev',
    '-mindepth',
    '1',
    '-user',
    String(owner),
    ...(isServers ? [] : ['-perm', '-g+r', '!', '-perm', '-o+rw']),
    '(',
    '-type',
    'd',
    '-exec',
    SETFACL,
    '-m',
    `u::rwx,g::rwx,o::rwx,${INHERITED}`,
    '--',
    '{}',
    '+',
    '-o',
    '-type',
    'f',
    '-exec',
    '/bin/chmod',
    'u+rw,go+rwX',
    '--',
    '{}',
    '+',
    ')'
  ])
}
