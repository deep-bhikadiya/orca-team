// Orca Team: new files in a project are open to everyone in it, unless the program that made them asked for
// less, as package managers do: a colleague or a chat could then read them, but not change them. A file that
// only its owner can read stays that way.
import { setTimeout as wait } from 'node:timers/promises'
import { runAccountCommand, type AccountCommand } from './account-commands'
import { ORCA_AS } from './account-launch'

const PYTHON = '/usr/bin/python3'
const WAIT_MS = 3_000
/** How long a look through a folder is good for: this many times as long as it took. */
const REST = 20
const MOST_REST_MS = 10 * 60_000

/** Not what its own owner can't change either, such as Git's objects. */
const READ_ONLY_FOR_OTHERS = ['-perm', '-u+w', '-perm', '-o+r', '!', '-perm', '-o+w']

/**
 * Runs as the files' owner, who may have other projects, while others work in the folder. So it opens each file
 * and folder from the one above, never through a link: a path could lead elsewhere a moment later.
 */
export const OPEN_TO_READERS = `
import os, stat, sys
def open_up(name, above):
    try:
        info = os.stat(name, dir_fd=above, follow_symlinks=False)
        is_folder = stat.S_ISDIR(info.st_mode)
        if not is_folder and not stat.S_ISREG(info.st_mode):
            return
        if info.st_uid != os.getuid() or info.st_mode & 0o206 != 0o204:
            return
        it = os.open(name, os.O_RDONLY | os.O_NOFOLLOW | os.O_NONBLOCK, dir_fd=above)
        try:
            now = os.fstat(it)
            if (now.st_dev, now.st_ino) == (info.st_dev, info.st_ino):
                os.fchmod(it, now.st_mode & 0o777 | (0o077 if now.st_mode & 0o100 else 0o066))
        finally:
            os.close(it)
    except OSError:
        pass
top = os.lstat(sys.argv[1]).st_dev
for at, folders, files, here in os.fwalk(sys.argv[1], onerror=lambda error: None):
    if os.fstat(here).st_dev != top:
        folders[:] = []
        continue
    for name in folders + files:
        open_up(name, here)
`

/** `folder` is a project's, `accounts` are of the people who can enter it. */
export async function openToReaders(
  folder: string,
  projectAccount: number,
  accounts: readonly number[],
  run: AccountCommand = runAccountCommand
): Promise<void> {
  const as = (account: number, program: readonly string[]): Promise<string> =>
    account === process.getuid?.()
      ? run(program[0] ?? '', program.slice(1))
      : run(ORCA_AS, [String(account), '--', ...program])
  const look = [folder, '-xdev', '-mindepth', '1', '(', '-type', 'f', '-o', '-type', 'd', ')']
  const found = await as(projectAccount, [
    '/bin/sh',
    '-c',
    // What is private is not looked into.
    'find "$@" 2>/dev/null || :',
    'sh',
    ...look,
    ...READ_ONLY_FOR_OTHERS,
    '-printf',
    '%U\\n'
  ])
  for (const owner of new Set(found.split('\n').filter(Boolean).map(Number))) {
    if (owner === process.getuid?.() || owner === projectAccount || accounts.includes(owner)) {
      await as(owner, [PYTHON, '-I', '-S', '-c', OPEN_TO_READERS, folder])
    }
  }
}

type Look = { waited: Promise<void>; goodUntil: number }

const looks = new Map<string, Look>()

/** The same before something starts there. A very large project is not waited for to the end, nor looked
 *  through again for every terminal and chat. */
export async function openToReadersSoon(
  folder: string,
  projectAccount: number,
  accounts: readonly number[],
  run?: AccountCommand
): Promise<void> {
  const before = looks.get(folder)
  if (before && performance.now() < before.goodUntil) {
    await before.waited
    return
  }
  const began = performance.now()
  const done = openToReaders(folder, projectAccount, accounts, run)
    .catch((error: unknown) =>
      console.warn(`[team] some files in ${folder} may stay read-only for others:`, error)
    )
    .then(() => {
      const now = performance.now()
      look.goodUntil = now + Math.min((now - began) * REST, MOST_REST_MS)
    })
  const waited = Promise.race([done, wait(WAIT_MS, undefined, { ref: false })])
  const look: Look = { waited, goodUntil: Infinity }
  looks.set(folder, look)
  await waited
}
