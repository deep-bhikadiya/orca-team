// Orca Team: who may enter a project's folder. Everything in it is open to whoever gets through.
import type { Stats } from 'node:fs'

/** What new files and folders in a project get, whatever the program's umask is. */
export const INHERITED = 'd:u::rwx,d:g::rwx,d:o::rwx'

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
