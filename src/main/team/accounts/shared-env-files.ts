// Orca Team: agents often make a `.env` file private, with `chmod 600`. The project's folder keeps everyone else out
// already, so that only shuts out the people who have the project, and Orca's editor. So the ones that a project's
// chats made open to its people. A file that a person made private stays theirs.
import { setTimeout as wait } from 'node:timers/promises'
import {
  getStructuredAgentSessionHost,
  onStructuredAgentSessionHostChanged
} from '../../native-chat/agent-session-wire/host/structured-agent-session-registry'
import { runAccountCommand, type AccountCommand } from './account-commands'
import { ORCA_AS } from './account-launch'
import { setReadyFolder } from './ready-folder'
import type { TeamAccounts } from './team-accounts'
import type { TeamProjectFolders } from './team-project-folders'

const PYTHON = '/usr/bin/python3'
const WAIT_MS = 1_000

/**
 * Runs as the project's account, so it changes nothing of anyone else's. People work in the folder meanwhile, so
 * it opens each file from the folder above, never through a link: a path could lead elsewhere a moment later.
 */
export const OPEN_ENV_FILES = `
import os, stat, sys
def open_up(name, above):
    try:
        info = os.stat(name, dir_fd=above, follow_symlinks=False)
        owners = info.st_mode & 0o600
        wanted = info.st_mode & 0o777 | owners >> 3 | owners >> 6
        if not stat.S_ISREG(info.st_mode) or info.st_uid != os.getuid() or wanted == info.st_mode & 0o777:
            return
        it = os.open(name, os.O_RDONLY | os.O_NOFOLLOW | os.O_NONBLOCK, dir_fd=above)
        try:
            now = os.fstat(it)
            if (now.st_dev, now.st_ino, now.st_mode) == (info.st_dev, info.st_ino, info.st_mode):
                os.fchmod(it, wanted)
        finally:
            os.close(it)
    except OSError:
        pass
top = os.lstat(sys.argv[1]).st_dev
for at, folders, files, here in os.fwalk(sys.argv[1], onerror=lambda error: None):
    if os.fstat(here).st_dev != top:
        folders[:] = []
        continue
    folders[:] = [name for name in folders if name not in ('.git', 'node_modules')]
    for name in files:
        if name.startswith('.env'):
            open_up(name, here)
`

const looks = new Map<string, Promise<void>>()
const nextLooks = new Map<string, Promise<void>>()

/** Opens the `.env` files that the project's account made private in `folder`. There is one look at a time in
 *  each folder: whoever asks during one gets the next, as that one may be past their file already. */
export function openEnvFiles(
  folder: string,
  projectAccount: number,
  run: AccountCommand = runAccountCommand
): Promise<void> {
  const planned = nextLooks.get(folder)
  if (planned) {
    return planned
  }
  const next = (looks.get(folder) ?? Promise.resolve()).then(async () => {
    nextLooks.delete(folder)
    const program = [PYTHON, '-I', '-S', '-c', OPEN_ENV_FILES, folder]
    const look = run(ORCA_AS, [String(projectAccount), '--', ...program]).then(
      () => {},
      (error: unknown) =>
        console.warn(`[team] .env files in ${folder} may stay closed to its people:`, error)
    )
    looks.set(folder, look)
    await look
    if (looks.get(folder) === look) {
      looks.delete(folder)
    }
  })
  nextLooks.set(folder, next)
  return next
}

const chatFolders = new Map<string, string>()

/** Called as a chat's agent starts. */
export function noteChatFolder(sessionId: string, folder: string): void {
  chatFolders.set(sessionId, folder)
}

type Accounts = Pick<TeamAccounts, 'accountOfProject' | 'readyFolder'> & {
  folders: Pick<TeamProjectFolders, 'openAround'>
}

/** Readies a project's folder for whatever starts in it. Its chats' `.env` files open then, and whenever an agent
 *  stops, also to ask something: people who already have a terminal there open the file next. */
export function readyProjectFolders(accounts: Accounts, run?: AccountCommand): () => void {
  const lookThrough = async (folder: string): Promise<void> => {
    const open = await accounts.folders.openAround(folder)
    const account = open && accounts.accountOfProject(open.project)
    if (open && account !== undefined) {
      await openEnvFiles(open.path, account, run)
    }
  }
  setReadyFolder(async (folder, account) => {
    await accounts.readyFolder(folder, account)
    // A very large project is not waited for to the end.
    await Promise.race([lookThrough(folder), wait(WAIT_MS, undefined, { ref: false })])
  })
  return afterTurns((folder) => void lookThrough(folder))
}

/** Calls `look` with a chat's folder each time its agent stops. */
function afterTurns(look: (folder: string) => void): () => void {
  const running = new Set<string>()
  const stopped = (sessionId: string): void => {
    const folder = chatFolders.get(sessionId)
    if (running.delete(sessionId) && folder !== undefined) {
      look(folder)
    }
  }
  const follow = (): (() => void) | undefined => {
    running.clear()
    return getStructuredAgentSessionHost()?.subscribeTurnCompletions({
      id: 'team-env-files',
      emit: () => {},
      onObserved: (sessionId, isRunning) =>
        isRunning ? void running.add(sessionId) : stopped(sessionId),
      onClosed: (sessionId) => {
        stopped(sessionId)
        chatFolders.delete(sessionId)
      }
    })
  }
  let unfollow = follow()
  const stopHost = onStructuredAgentSessionHostChanged(() => {
    unfollow?.()
    unfollow = follow()
  })
  return () => {
    stopHost()
    unfollow?.()
  }
}
