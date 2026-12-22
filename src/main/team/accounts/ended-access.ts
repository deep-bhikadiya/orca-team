// Orca Team: ends what people still have running where their access has ended. A closed folder refuses
// newcomers only: a program already working in it, or holding one of its files open, would go on.
import { ORCA_AS } from './account-launch'
import { runAccountCommand, type AccountCommand } from './account-commands'
import type { EndedFolder } from './team-project-folders'

const PYTHON = '/usr/bin/python3'

/**
 * Runs as the account itself, so it can end nothing else. A program counts as using a folder through its
 * working folder, open files or mapped files; what can't be read, or is being handed over, counts too.
 * Repeats until two passes in a row find nothing, because a program may start another while this looks.
 */
const STOP_IN_FOLDERS = `
import os, signal, sys, time
me, folders, work = os.getuid(), sys.argv[1:], set()
def inside(path):
    return next((f for f in folders if path == f or path.startswith(f + '/')), None)
def account(pid):
    with open(f'/proc/{pid}/status') as status:
        fields = dict(line.split(':', 1) for line in status)
    return int(fields['Uid'].split()[0]), int(fields['PPid']), fields['State'].strip()[0]
def left_behind(pid):
    while True:
        uid, parent, _ = account(pid)
        if uid != me:
            return pid == 1
        pid = parent
def uses(pid):
    if not folders:
        return '/' if left_behind(pid) else None
    for task in os.listdir(f'/proc/{pid}/task'):
        at = f'/proc/{pid}/task/{task}'
        found = inside(os.readlink(at + '/cwd')) or inside(os.readlink(at + '/root'))
        if found:
            return found
        for fd in os.listdir(at + '/fd'):
            try:
                target = os.readlink(f'{at}/fd/{fd}')
                if inside(target):
                    return inside(target)
                if target.startswith('socket:'):
                    with open(f'{at}/fdinfo/{fd}') as info:
                        if any(l.startswith('scm_fds:') and int(l.split()[1]) for l in info):
                            return '/'
            except FileNotFoundError:
                pass
    with open(f'/proc/{pid}/maps', errors='surrogateescape') as maps:
        mapped = (inside(line.rstrip('\\n').split(None, 5)[5]) for line in maps if '/' in line)
        return next(filter(None, mapped), None)
def note(pid, folder):
    try:
        with open(f'/proc/{pid}/environ', 'rb') as env:
            for entry in env.read().split(b'\\0'):
                key, _, value = entry.partition(b'=')
                if key in (b'ORCA_PANE_KEY', b'ORCA_AGENT_SESSION_ID') and value:
                    work.add(value.decode(errors='replace') + '\\t' + folder)
    except OSError:
        pass
clean = 0
for _ in range(200):
    found = False
    for pid in filter(str.isdigit, os.listdir('/proc')):
        if int(pid) == os.getpid():
            continue
        try:
            uid, _, state = account(pid)
            if uid != me or state in 'ZX':
                continue
            try:
                hit = uses(pid)
            except PermissionError:
                hit = '/'
            if hit:
                found = True
                note(int(pid), hit)
                os.kill(int(pid), signal.SIGKILL)
        except (FileNotFoundError, ProcessLookupError):
            pass
    clean = 0 if found else clean + 1
    if clean == 2:
        print('\\n'.join(sorted(work)))
        sys.exit(0)
    time.sleep(0.02)
sys.exit(3)
`

/** A terminal (its pane) or a chat that a stopped program said it belonged to, and the folder it used. */
export type StoppedWork = { key: string; folder: string }

/** Ends an account's programs that use these folders. */
export async function stopInFolders(
  account: number,
  folders: readonly string[],
  run: AccountCommand = runAccountCommand
): Promise<StoppedWork[]> {
  try {
    return await runStop(account, folders, run)
  } catch (error) {
    // Something there keeps ahead of the search or interferes with it, so nothing of theirs is spared.
    console.warn(`[team] stopping everything of account ${account}:`, error)
    await stopAccount(account, run)
    return []
  }
}

/** Ends what outlived the work it was started for, such as a program that a Git hook left running. */
export async function stopLeftBehind(
  account: number,
  run: AccountCommand = runAccountCommand
): Promise<void> {
  await runStop(account, [], run)
}

export async function stopAccount(
  account: number,
  run: AccountCommand = runAccountCommand
): Promise<void> {
  await run(ORCA_AS, [String(account), '--stop'])
}

async function runStop(
  account: number,
  folders: readonly string[],
  run: AccountCommand
): Promise<StoppedWork[]> {
  const args = [String(account), '--', PYTHON, '-I', '-S', '-c', STOP_IN_FOLDERS, ...folders]
  const printed = await run(ORCA_AS, args)
  return printed.split('\n').flatMap((line) => {
    const [key, folder] = line.split('\t')
    return key && folder ? [{ key, folder }] : []
  })
}

export type StoppedTeamWork = { key: string; project: string }

/** Remembers what is left to stop, so a failure is tried again rather than forgotten. */
export class EndedAccess {
  private readonly folders = new Map<string, Map<string, string | null>>()
  private readonly leftBehind = new Set<string>()
  private readonly stopped = new Set<string>()

  constructor(
    private readonly deps: {
      people: ReadonlyMap<string, number>
      isActive: (userId: string) => boolean
      projectAccounts: ReadonlyMap<string, number>
      onStopped: (userId: string, work: readonly StoppedTeamWork[]) => void
      run?: AccountCommand
    }
  ) {}

  async end(folders: readonly EndedFolder[]): Promise<void> {
    for (const { path, project, kept, lost } of folders) {
      for (const [userId, account] of this.deps.people) {
        if (lost ? lost.includes(account) : !kept.includes(account)) {
          const own = this.folders.get(userId) ?? new Map<string, string | null>()
          this.folders.set(userId, own.set(path, project))
        }
      }
      if (project !== null && lost) {
        this.leftBehind.add(project)
      }
    }
    await this.finish()
  }

  /** Everything of people who are suspended or removed, whichever project it is in. */
  async stopInactive(): Promise<void> {
    for (const [userId, account] of this.deps.people) {
      if (this.deps.isActive(userId)) {
        this.stopped.delete(userId)
      } else if (!this.stopped.has(userId)) {
        await stopAccount(account, this.deps.run)
      }
    }
  }

  async finish(): Promise<void> {
    // Once more now that their folders are closed: something may have been starting the first time.
    await this.stopInactive()
    for (const userId of this.deps.people.keys()) {
      if (!this.deps.isActive(userId)) {
        this.stopped.add(userId)
        this.folders.delete(userId)
      }
    }
    for (const [userId, folders] of this.folders) {
      const account = this.deps.people.get(userId)
      if (account !== undefined) {
        const work = await stopInFolders(account, [...folders.keys()], this.deps.run)
        const known = work.flatMap(({ key, folder }) => {
          const project = folders.get(folder)
          return project ? [{ key, project }] : []
        })
        if (known.length > 0) {
          this.deps.onStopped(userId, known)
        }
      }
      this.folders.delete(userId)
    }
    for (const project of this.leftBehind) {
      const account = this.deps.projectAccounts.get(project)
      if (account !== undefined) {
        await stopLeftBehind(account, this.deps.run)
      }
      this.leftBehind.delete(project)
    }
  }
}
