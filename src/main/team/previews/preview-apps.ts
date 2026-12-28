// Orca Team: the running apps a person may preview from a project: their own that run in its folders, and what
// the project's chats started. Never a teammate's, another project's, or Orca's own.
import { connect, type Socket } from 'node:net'
import { isPathInsideOrEqual } from '../../../shared/file-access/cross-platform-path'
import { isProjectAccount } from '../accounts/account-launch'
import type { TeamAccounts } from '../accounts/team-accounts'
import type { PreviewedApp, StoredPreview } from '../store/team-store-previews'
import { holdersOfSockets, readListeners, type Holders, type Listener } from './preview-listeners'

const DIAL_MS = 5_000
const REFUSED_MS = 2_000
/** Whoever reaches one of these can run commands as the account. */
const DEBUGGER_PORTS = new Set([9222, 9229, 9230])
const NOBODY: Holders = { folders: [], commandHash: null }

export type AppPlace = {
  projectId: string
  port: number
  /** Null for a chat, which has no apps but the project's. */
  userId: string | null
  /** Null takes any app of that person or of the project's chats. */
  app: PreviewedApp | null
}
export const placeOf = ({ projectId, port, createdBy, app }: StoredPreview): AppPlace => ({
  projectId,
  port,
  userId: createdBy,
  app
})
export type RunningApp = Holders & { port: number; startedBy: 'you' | 'project'; account: number }

type Deps = {
  accounts: Pick<TeamAccounts, 'accountOf' | 'projectOfAccount' | 'openFolders'>
  listeners?: typeof readListeners
  holders?: typeof holdersOfSockets
}

export class PreviewApps {
  private readonly holders = new Map<string, Promise<Holders>>()
  /** By project and socket: whether that program of a person's works in that project. */
  private readonly inProject = new Map<string, Promise<boolean>>()

  constructor(private readonly deps: Deps) {}

  /** All of them, also where two hold one port on different addresses of this computer. */
  async list(projectId: string, userId: string | null): Promise<RunningApp[]> {
    const found = await Promise.all(
      (await this.listeners()).map(async (listener): Promise<RunningApp | null> => {
        const { port, uid } = listener
        const isTheirs = await this.belongs(listener, { projectId, userId, app: null })
        const holders = isTheirs ? await this.holdersOf(listener) : NOBODY
        return holders.folders.length === 0
          ? null
          : { ...holders, port, startedBy: isProjectAccount(uid) ? 'project' : 'you', account: uid }
      })
    )
    return found.filter((app) => app !== null).toSorted((one, other) => one.port - other.port)
  }

  async isRunning(place: AppPlace): Promise<boolean> {
    const all = await this.listeners(place.port)
    return (await Promise.all(all.map((one) => this.belongs(one, place)))).includes(true)
  }

  /** A connection to the app, or null when it isn't running. */
  async connect(place: AppPlace): Promise<Socket | null> {
    const { port } = place
    const all = await this.listeners(port)
    for (const listener of all) {
      if (!(await this.belongs(listener, place))) {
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
    this.holders.clear()
    this.inProject.clear()
  }

  private async listeners(port?: number): Promise<Listener[]> {
    const all = await (this.deps.listeners ?? readListeners)()
    return all.filter((one) =>
      port === undefined ? !DEBUGGER_PORTS.has(one.port) : one.port === port
    )
  }

  private async belongs(
    listener: Listener,
    { projectId, userId, app }: Omit<AppPlace, 'port'>
  ): Promise<boolean> {
    const { accounts } = this.deps
    const ofChats = isProjectAccount(listener.uid)
    const isTheirs = ofChats
      ? accounts.projectOfAccount(listener.uid) === projectId
      : userId !== null &&
        listener.uid === accounts.accountOf(userId) &&
        (await this.worksIn(listener, projectId))
    if (!isTheirs || app === null) {
      return isTheirs
    }
    return app.ofChats === ofChats && isRunBy(app, await this.holdersOf(listener))
  }

  private holdersOf({ uid, inode }: Listener): Promise<Holders> {
    const look = async (): Promise<Holders> => {
      const holders = await (this.deps.holders ?? holdersOfSockets)(uid, [inode])
      return holders.get(inode) ?? NOBODY
    }
    const isKnown = ({ folders }: Holders): boolean => folders.length > 0
    return remember(this.holders, `${uid} ${inode}`, look, isKnown, NOBODY)
  }

  private worksIn(listener: Listener, projectId: string): Promise<boolean> {
    const look = async (): Promise<boolean> => {
      const [open, { folders: at }] = await Promise.all([
        this.deps.accounts.openFolders(projectId),
        this.holdersOf(listener)
      ])
      return (
        at.length > 0 &&
        at.every((folder) => open.some((project) => isPathInsideOrEqual(project, folder)))
      )
    }
    const key = `${listener.uid} ${listener.inode} ${projectId}`
    return remember(this.inProject, key, look, (works) => works, false)
  }
}

/** Whether these programs are the app: in its folder, and the same command if the server runs it. */
export const isRunBy = (app: PreviewedApp, { folders, commandHash }: Holders): boolean =>
  folders.includes(app.folder) && app.commandHash === commandHash

/** Looks once, and again a little later where the answer was no or could not be had. */
function remember<T>(
  known: Map<string, Promise<T>>,
  key: string,
  look: () => Promise<T>,
  isYes: (found: T) => boolean,
  otherwise: T
): Promise<T> {
  const before = known.get(key)
  if (before) {
    return before
  }
  const found = look().catch((error: unknown) => {
    console.warn('[team] could not check whose app a preview shows:', error)
    return otherwise
  })
  known.set(key, found)
  void found.then((answer) => {
    if (!isYes(answer)) {
      const again = (): boolean => known.get(key) === found && known.delete(key)
      setTimeout(again, REFUSED_MS).unref()
    }
  })
  return found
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
