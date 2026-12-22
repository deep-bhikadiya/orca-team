// Orca Team: opens each project's folder for the accounts of the people who have the project, and for
// nobody else. The project's top folder is the gate: it names its people, and everything in it is
// open to whoever gets through, so people can work on each other's files. The server owns the gates.
import { chmod, lstat, readdir, realpath } from 'node:fs/promises'
import { join } from 'node:path'
import { spawnProcess } from '@orca/process-host'
import { planTeamFolders, type TeamFolderGate, type TeamProjectFolder } from './team-folder-plan'

const SETFACL = '/usr/bin/setfacl'
const FIND = '/usr/bin/find'
/** What new files and folders in a project get, whatever the program's umask is. */
const INHERITED = 'd:u::rwx,d:g::rwx,d:o::rwx'

export type TeamFolderCommand = (file: string, args: string[]) => Promise<void>

export type TeamProjectFoldersDeps = {
  /** Every project's folders on this server, worktrees included. */
  folders: () => Promise<TeamProjectFolder[]>
  /** The account numbers of everyone who may work in a project. */
  accountsFor: (project: string) => readonly number[]
  roots: readonly string[]
  /** The home folder people's projects may be under; the rest of it stays private. */
  serverHome: string
  run?: TeamFolderCommand
}

export class TeamProjectFolders {
  private readonly applied = new Map<string, string>()
  private readonly passable = new Set<string>()
  private readonly reported = new Set<string>()
  private running: Promise<void> | null = null
  private queued: Promise<void> | null = null

  constructor(private readonly deps: TeamProjectFoldersDeps) {}

  /** Resolves once folders match the access people have now. Calls made during a run share the next. */
  sync(): Promise<void> {
    if (!this.running) {
      this.running = this.apply().finally(() => {
        this.running = null
      })
      return this.running
    }
    this.queued ??= this.running
      .catch(() => {})
      .then(() => {
        this.queued = null
        return this.sync()
      })
    return this.queued
  }

  private async apply(): Promise<void> {
    const found = await Promise.all(
      (await this.deps.folders()).map(async ({ project, path }) => ({
        project,
        path: await realpath(path).catch(() => null)
      }))
    )
    const folders = found.filter((entry): entry is TeamProjectFolder => entry.path !== null)
    const { gates, closed } = planTeamFolders(folders, this.deps.roots)
    const failures: unknown[] = []
    // Closing first: a folder that became mixed up with another project must not stay open.
    for (const { path } of closed) {
      await this.close(path).catch((error: unknown) => failures.push(error))
    }
    for (const gate of gates) {
      await this.open(gate).catch((error: unknown) => failures.push(error))
    }
    if (failures.length > 0) {
      throw new AggregateError(failures, `${failures.length} project folders could not be updated`)
    }
  }

  private async close(path: string): Promise<void> {
    if (this.applied.has(path)) {
      await this.run(SETFACL, ['--set', gateEntries([]), '--', path])
      this.applied.delete(path)
    }
    if (!this.reported.has(path)) {
      this.reported.add(path)
      console.warn(
        `[team] ${path} is not opened to people's own accounts: keep each project in its own folder under ${this.deps.roots.join(' or ')}`
      )
    }
  }

  private async open({ path, project, passThrough }: TeamFolderGate): Promise<void> {
    const accounts = [...new Set(this.deps.accountsFor(project))].toSorted((a, b) => a - b)
    const wanted = `${(await lstat(path)).ino} ${accounts.join(',')}`
    if (this.applied.get(path) === wanted) {
      return
    }
    if (this.applied.get(path)?.split(' ')[0] !== wanted.split(' ')[0]) {
      // New here, or replaced: shut the gate, then open what is behind it. Only the server's own files
      // need that; people's files are made with the inherited access.
      this.applied.delete(path)
      await this.run(SETFACL, ['--set', gateEntries([]), '--', path])
      await this.run(FIND, [
        path,
        '-xdev',
        '-mindepth',
        '1',
        '-user',
        String(process.getuid?.()),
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
    await this.run(SETFACL, ['--set', gateEntries(accounts), '--', path])
    this.applied.set(path, wanted)
    for (const above of [this.deps.serverHome, ...passThrough]) {
      await this.letThrough(above, path)
    }
  }

  /** People may pass through `folder` to a project but not see what else is in it. */
  private async letThrough(folder: string, project: string): Promise<void> {
    if (this.passable.has(folder) || !(project === folder || project.startsWith(`${folder}/`))) {
      return
    }
    const uid = process.getuid?.()
    for (const name of await readdir(folder)) {
      const child = join(folder, name)
      const stat = await lstat(child)
      const kept = this.applied.has(child) || this.passable.has(child)
      if (!kept && !stat.isSymbolicLink() && stat.uid === uid && (stat.mode & 0o077) !== 0) {
        await chmod(child, stat.mode & 0o700)
      }
    }
    await chmod(folder, 0o711)
    this.passable.add(folder)
  }

  private run(file: string, args: string[]): Promise<void> {
    return (this.deps.run ?? runCommand)(file, args)
  }
}

function gateEntries(accounts: readonly number[]): string {
  const people = accounts.map((uid) => `u:${uid}:rwx,`).join('')
  return `u::rwx,${people}g::---,o::---,m::rwx,${INHERITED}`
}

const runCommand: TeamFolderCommand = (file, args) =>
  new Promise((resolve, reject) => {
    const child = spawnProcess({ program: file, args, stdio: ['ignore', 'ignore', 'pipe'] })
    let said = ''
    child.stderr?.on('data', (chunk: Buffer) => {
      said = (said + chunk.toString()).slice(0, 2_000)
    })
    child.on('error', reject)
    child.on('close', (code) =>
      code === 0 ? resolve() : reject(new Error(`${file} failed (${code}): ${said.trim()}`))
    )
  })
