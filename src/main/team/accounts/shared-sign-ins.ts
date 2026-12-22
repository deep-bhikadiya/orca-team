// Orca Team: the team's one Claude and one Codex sign-in, which every person's agents use and renew.
// They live in a folder all accounts here can write; the server's own files link to them.
import { randomUUID } from 'node:crypto'
import { constants, watch } from 'node:fs'
import { chmod, copyFile, lstat, mkdir, open, readdir, rename, symlink } from 'node:fs/promises'
import { join } from 'node:path'
import { runAccountCommand } from './account-commands'
import { ORCA_AS, SERVER_HOME, SHARED_SIGN_INS } from './account-launch'

const SIGN_INS = [
  { tool: 'claude', folder: join(SERVER_HOME, '.claude'), file: '.credentials.json' },
  { tool: 'codex', folder: join(SERVER_HOME, '.codex'), file: 'auth.json' }
]

export async function shareSignIns(): Promise<void> {
  await mkdir(SHARED_SIGN_INS, { recursive: true })
  await chmod(SHARED_SIGN_INS, 0o711)
  for (const { tool, folder, file } of SIGN_INS) {
    const shared = join(SHARED_SIGN_INS, tool)
    await mkdir(shared, { recursive: true })
    await chmod(shared, 0o777)
    await mkdir(folder, { recursive: true, mode: 0o700 })
    const link = (): Promise<void> => moveBehindLink(join(folder, file), join(shared, file))
    await link()
    await openToAll(shared)
    // Each tool saves its sign-in for its own account only, and a new sign-in may replace the link.
    onChange(shared, () => openToAll(shared))
    onChange(folder, link, file)
  }
}

/** Moves a sign-in saved in the server's own home to the shared folder and leaves a link behind. */
async function moveBehindLink(own: string, shared: string): Promise<void> {
  const stat = await lstat(own).catch(() => null)
  if (stat?.isSymbolicLink()) {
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

async function openToAll(folder: string): Promise<void> {
  for (const name of await readdir(folder)) {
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

function onChange(folder: string, run: () => Promise<void>, only?: string): void {
  let last = Promise.resolve()
  watch(folder, (_event, name) => {
    if (!only || name === only) {
      last = last
        .then(run)
        .catch((error: unknown) => console.warn('[team] could not share a sign-in:', error))
    }
  }).on('error', (error) => console.warn('[team] stopped watching a sign-in folder:', error))
}
