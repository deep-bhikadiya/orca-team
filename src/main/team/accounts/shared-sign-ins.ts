// Orca Team: the team's one Claude and one Codex sign-in, which every person's agents use and renew.
// They live in a folder all accounts here can write; the server's own files link to them.
import { randomUUID } from 'node:crypto'
import { constants, watch, type Stats } from 'node:fs'
import { chmod, copyFile, lstat, mkdir, open, readdir, rename, rm, symlink } from 'node:fs/promises'
import { join } from 'node:path'
import { setTimeout } from 'node:timers/promises'
import { runAccountCommand } from './account-commands'
import { ORCA_AS, SERVER_HOME, SHARED_SIGN_INS } from './account-launch'

const SETTLE_MS = 300
const SIGN_INS = [
  { tool: 'claude', folder: join(SERVER_HOME, '.claude'), file: '.credentials.json' },
  { tool: 'codex', folder: join(SERVER_HOME, '.codex'), file: 'auth.json' }
]

export async function shareSignIns(): Promise<void> {
  await mkdir(SHARED_SIGN_INS, { recursive: true })
  await chmod(SHARED_SIGN_INS, 0o711)
  for (const { tool, folder, file } of SIGN_INS) {
    await mkdir(folder, { recursive: true, mode: 0o700 })
    await shareSignIn(folder, file, join(SHARED_SIGN_INS, tool), true)
  }
}

/** Keeps one sign-in in a shared folder, with a link to it where the server expects the file. */
export async function shareSignIn(
  folder: string,
  file: string,
  shared: string,
  /** Links even before there is a sign-in, so that the first one is shared from the start. */
  always: boolean
): Promise<void> {
  await mkdir(shared, { recursive: true })
  await chmod(shared, 0o777)
  const own = join(folder, file)
  const update = async (signedOutHere: boolean): Promise<void> => {
    if (signedOutHere && !(await settled(own))) {
      // Signed out, or the account was removed: the shared copy must not outlive that.
      await rm(join(shared, file), { force: true })
    }
    await moveBehindLink(own, join(shared, file), always)
  }
  await update(!always)
  await openToAll(shared)
  // Each tool saves its sign-in for its own account only, and a new sign-in may replace the link.
  onFolderChange(shared, () => openToAll(shared))
  onFolderChange(folder, () => update(true), file)
}

/** Moves a sign-in saved in one of the server's folders to the shared one and leaves a link behind. */
async function moveBehindLink(own: string, shared: string, always: boolean): Promise<void> {
  const stat = await settled(own)
  if (stat?.isSymbolicLink() || (!stat && !always)) {
    return
  }
  if (stat) {
    const copy = `${shared}.${randomUUID()}`
    await copyFile(own, copy)
    await chmod(copy, 0o666)
    await rename(copy, shared)
  }
  const link = `${own}.${randomUUID()}`
  await symlink(shared, link)
  await rename(link, own)
}

/** The file once nobody is writing it any more: a half-written sign-in would be lost for good. */
async function settled(path: string): Promise<Stats | null> {
  let before = await lstat(path).catch(() => null)
  while (!before?.isSymbolicLink()) {
    await setTimeout(SETTLE_MS)
    const now = await lstat(path).catch(() => null)
    // Missing twice in a row, so it isn't just being replaced.
    if (!before && !now) {
      return null
    }
    if (
      before &&
      now &&
      now.ino === before.ino &&
      now.size === before.size &&
      now.mtimeMs === before.mtimeMs
    ) {
      return now
    }
    before = now
  }
  return before
}

async function openToAll(folder: string): Promise<void> {
  // The folder goes away with its account.
  for (const name of await readdir(folder).catch(() => [])) {
    const path = join(folder, name)
    const stat = await lstat(path).catch(() => null)
    if (!stat?.isFile() || (stat.mode & 0o066) === 0o066) {
      continue
    }
    // Gone again already, as a lock or a file being replaced often is.
    await (
      stat.uid === process.getuid?.()
        ? openOwnFile(path)
        : runAccountCommand(ORCA_AS, [String(stat.uid), '--', '/bin/chmod', '666', '--', path])
    ).catch(() => {})
  }
}

/** By handle: anyone here can swap the path for a link while this runs. */
async function openOwnFile(path: string): Promise<void> {
  const file = await open(path, constants.O_RDONLY | constants.O_NOFOLLOW)
  await file.chmod(0o666).finally(() => file.close())
}

export function onFolderChange(folder: string, run: () => Promise<void>, only?: string): void {
  let last = Promise.resolve()
  watch(folder, (_event, name) => {
    if (!only || name === only) {
      last = last
        .then(run)
        .catch((error: unknown) => console.warn('[team] could not share a sign-in:', error))
    }
  }).on('error', (error) => console.warn('[team] stopped watching a sign-in folder:', error))
}
