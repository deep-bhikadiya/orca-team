// Orca Team: the running apps a person may preview from a project: their own that run in its folders, and what
// the project's chats started. Never a teammate's, another project's, or Orca's own.
import { connect, type Socket } from 'node:net'
import { isPathInsideOrEqual } from '../../../shared/file-access/cross-platform-path'
import { isProjectAccount } from '../accounts/account-launch'
import type { TeamAccounts } from '../accounts/team-accounts'
import { foldersOfSockets, readListeners, type Listener } from './preview-listeners'

const DIAL_MS = 5_000
const REFUSED_MS = 2_000
/** Whoever reaches one of these can run commands as the account. */
const DEBUGGER_PORTS = new Set([9222, 9229, 9230])

export type AppPlace = { projectId: string; port: number; userId: string }
export type RunningApp = { port: number; startedBy: 'you' | 'project' }

type Deps = {
  accounts: Pick<TeamAccounts, 'accountOf' | 'projectOfAccount' | 'openFolders'>
  listeners?: typeof readListeners
  folders?: typeof foldersOfSockets
}

export class PreviewApps {
  /** By project and socket: whether that program of a person's works in that project. */
  private readonly inProject = new Map<string, Promise<boolean>>()

  constructor(private readonly deps: Deps) {}

  async list(projectId: string, userId: string): Promise<RunningApp[]> {
    const listeners = await this.listeners()
    const theirs = await Promise.all(
      listeners.map((listener) => this.belongs(listener, projectId, userId))
    )
    const apps = new Map(
      listeners
        .filter((_, at) => theirs[at])
        .map(({ port, uid }) => [port, isProjectAccount(uid) ? 'project' : 'you'] as const)
    )
    return [...apps]
      .map(([port, startedBy]) => ({ port, startedBy }))
      .toSorted((one, other) => one.port - other.port)
  }

  /** A connection to the app, or null when it isn't running. */
  async connect({ projectId, port, userId }: AppPlace): Promise<Socket | null> {
    const all = await this.listeners(port)
    for (const listener of all) {
      if (!(await this.belongs(listener, projectId, userId))) {
        continue
      }
      const direct = await dial(listener.host, port)
      const socket = direct ?? (hasIpv4Too(listener, all) ? await dial('127.0.0.1', port) : null)
      // The port may have changed hands since: only the same socket, still there, was the one that answered.
      const now = await this.listeners(port)
      const still =
        now.some((one) => isSame(one, listener)) && (direct !== null || hasIpv4Too(listener, now))
      if (socket && still && !socket.destroyed) {
        return socket
      }
      socket?.destroy()
    }
    return null
  }

  /** Projects, their folders or their people changed. */
  forget(): void {
    this.inProject.clear()
  }

  private async listeners(port?: number): Promise<Listener[]> {
    const all = await (this.deps.listeners ?? readListeners)()
    return all.filter((one) =>
      port === undefined ? !DEBUGGER_PORTS.has(one.port) : one.port === port
    )
  }

  private async belongs(listener: Listener, projectId: string, userId: string): Promise<boolean> {
    const { accounts } = this.deps
    if (isProjectAccount(listener.uid)) {
      return accounts.projectOfAccount(listener.uid) === projectId
    }
    return listener.uid === accounts.accountOf(userId) && (await this.worksIn(listener, projectId))
  }

  private worksIn({ uid, inode }: Listener, projectId: string): Promise<boolean> {
    const key = `${uid} ${inode} ${projectId}`
    const known = this.inProject.get(key)
    if (known) {
      return known
    }
    const found = this.look(uid, inode, projectId).catch((error: unknown) => {
      console.warn('[team] could not check whose app a preview shows:', error)
      return false
    })
    this.inProject.set(key, found)
    void found.then((works) => {
      if (!works) {
        const again = (): boolean => this.inProject.get(key) === found && this.inProject.delete(key)
        setTimeout(again, REFUSED_MS).unref()
      }
    })
    return found
  }

  private async look(uid: number, inode: number, projectId: string): Promise<boolean> {
    const [open, holders] = await Promise.all([
      this.deps.accounts.openFolders(projectId),
      (this.deps.folders ?? foldersOfSockets)(uid, [inode])
    ])
    const at = holders.get(inode) ?? []
    return (
      at.length > 0 &&
      at.every((folder) => open.some((project) => isPathInsideOrEqual(project, folder)))
    )
  }
}

const isSame = (one: Listener, other: Listener): boolean =>
  one.inode === other.inode && one.uid === other.uid && one.host === other.host

/** A program on `::` answers IPv4 as well, unless another one does. Some containers have no `::1` to reach it at. */
const hasIpv4Too = (listener: Listener, all: readonly Listener[]): boolean =>
  listener.host === '::' && all.every(({ host }) => host === '::' || host === '::1')

function dial(host: string, port: number): Promise<Socket | null> {
  const at = host === '0.0.0.0' ? '127.0.0.1' : host === '::' ? '::1' : host
  return new Promise((resolve) => {
    const socket = connect({ host: at, port })
    const late = setTimeout(() => socket.destroy(), DIAL_MS)
    socket.once('connect', () => resolve(socket))
    // Kept for as long as the socket lives: an error nobody listens to would stop the server.
    socket.on('error', () => socket.destroy())
    socket.once('close', () => resolve(null))
    socket.once('connect', () => clearTimeout(late))
    socket.once('close', () => clearTimeout(late))
  })
}
