// Orca Team: Orca's RPC server plus the connection actions team administration needs.
import { teamProjectName } from './admin/team-access-notices'
import { agentFactsOf } from './agent-limits/agent-facts'
import type { AgentFacts } from './agent-limits/limits-in-force'
import type { TeamProjectFolder } from './accounts/team-folder-plan'
import {
  LOCAL_EXECUTION_HOST_ID,
  getRepoExecutionHostId
} from '../../shared/execution-host/execution-host'
import { makerOf } from './attribution/team-workspaces'
import { activeTeamDirectory } from './authz/team-directory'
import { projectFolders } from './authz/team-project-folders'
import { projectOfWorktree } from './authz/team-project-ids'
import { isBotsProjectGroup } from '../bots/workspaces/bot-home'
import { runWorktreeChangeInvalidators } from '../workspaces/catalog/worktree-change-invalidators'
import type { OrcaRuntimeService } from '../runtime/orca-runtime'
import type { RpcContext } from '../runtime/rpc/core'
import { OrcaRuntimeRpcServer } from '../runtime/rpc/server/runtime-rpc'
import type { OrcaRuntimeRpcServerOptions } from '../runtime/rpc/server/runtime-rpc-pairing-types'
import { LocalRpcRequests } from '../runtime/rpc/server/local-rpc-requests'
import type { setChatDoorServer } from './bots/team-chat-doors'
import { setTeamBotRuntime } from './bots/team-bot-runtime'
import { isExpiredPairingOffer, type DeviceEntry } from '../runtime/rpc/server/pairing/device-entry'
import type { TeamPairedDevice } from './admin/team-paired-devices'
import { teamDeviceIdsOf } from './authz/team-device-ids'
import { TEAM_OFFER_TTL_MS } from './auth/team-sign-in'

type PhoneOffers = RpcContext['pairedDesktopMobileOffers']

export class TeamRuntimeRpcServer extends OrcaRuntimeRpcServer {
  private readonly runtime: OrcaRuntimeService
  private phoneAddress: string | null = null

  constructor(options: OrcaRuntimeRpcServerOptions) {
    super(options)
    this.runtime = options.runtime
    setTeamBotRuntime(options.runtime)
    const { pairedDeviceContexts } = this.parts
    const contextFor = pairedDeviceContexts.contextFor.bind(pairedDeviceContexts)
    pairedDeviceContexts.contextFor = (device, ...rest) => {
      const context = contextFor(device, ...rest)
      return {
        ...context,
        pairedDesktopMobileOffers: this.phoneOffers(device, context.pairedDesktopMobileOffers)
      }
    }
  }

  /** From here on, codes for phones name this address, the one people reach the server at. */
  letPhonesIn(address: string | null): void {
    this.phoneAddress = address
  }

  /** Orca offers a phone only the address its listener has, and that is mostly the server itself: people
   *  reach a team server through a proxy or a tunnel. */
  private phoneOffers(device: DeviceEntry, offers: PhoneOffers): PhoneOffers {
    const address = this.phoneAddress
    if (!offers || !address) {
      return offers
    }
    return {
      ...offers,
      create: async ({ rotate }) => {
        const offer = await this.createMobilePairingOffer({
          address,
          connectionMode: 'local-only',
          name: 'Phone',
          rotate,
          offerTtlMs: TEAM_OFFER_TTL_MS,
          createdByDeviceId: device.deviceId,
          reach: device.pairingReach ?? 'network',
          exposure: 'as-bound'
        })
        return offer.available
          ? {
              available: true,
              pairingUrl: offer.pairingUrl,
              deviceId: offer.deviceId,
              connectionMode: offer.connectionMode,
              direct: true,
              offerExpiresAt: offer.offerExpiresAt
            }
          : { available: false, reason: offer.reason, guidance: offer.guidance }
      }
    }
  }

  pairedDevice(deviceId: string): DeviceEntry | undefined {
    return this.getDeviceRegistry()?.getDevice(deviceId) ?? undefined
  }

  /** The devices the owner's Remote Orca Servers list shows, less the sign-in links nobody used in time. */
  listTeamPairedDevices(): TeamPairedDevice[] {
    const now = Date.now()
    const entries = new Map(
      this.parts.pairedDevices
        .readSaved()
        .filter((device) => !isExpiredPairingOffer(device, now))
        .map((device) => [device.deviceId, device])
    )
    return this.parts.pairedDevices.list().devices.flatMap((device) => {
      const entry = entries.get(device.deviceId)
      return entry
        ? [
            {
              ...device,
              forkedFrom: entry.forkedFrom,
              relayedBy: entry.parentDeviceId,
              cameFrom: teamDeviceIdsOf(entry).teamDeviceIds ?? [entry.deviceId]
            }
          ]
        : []
    })
  }

  /** Revokes a device the way the owner's Remote Orca Servers list does, closing its connections. */
  revokeTeamDevice(deviceId: string): void {
    const { status } = this.parts.pairedDevices.revoke(deviceId)
    if (status === 'cleanup_failed') {
      console.warn(`[team] could not revoke device ${deviceId}`)
    }
  }

  /** Drops these people's open connections; their apps reconnect at once with the access they have now. */
  reconnectTeamMembers(userIds: readonly string[]): void {
    const directory = activeTeamDirectory()
    this.parts.sockets.close(({ device }) => {
      const principal = directory?.principalForDevice(device.deviceId)
      return principal?.kind === 'member' && userIds.includes(principal.userId)
    })
  }

  teamProjectName(projectId: string): string | null {
    return teamProjectName(this.runtime, projectId)
  }

  agentFacts(): AgentFacts {
    return agentFactsOf(this.runtime)
  }

  terminalOfPane(paneKey: string): string | null {
    return this.runtime.parts.records.getTerminalHandleForPaneKey(paneKey) ?? null
  }

  projectOfTerminal(handle: string): string | undefined {
    const { records } = this.runtime.parts
    return projectOfWorktree(records.getTerminalWorktreeIdForHandle(handle) ?? undefined)
  }

  /** The folders of every project on this server's own disk. */
  async listTeamProjectFolders(): Promise<TeamProjectFolder[]> {
    const remote = new Set(
      this.runtime.parts.catalog
        .listRepos()
        .filter((repo) => getRepoExecutionHostId(repo) !== LOCAL_EXECUTION_HOST_ID)
        .map((repo) => repo.id)
    )
    return (await projectFolders(this.runtime)).filter(({ project }) => !remote.has(project))
  }

  /** The folder of a project that is one workspace, `folder:<id>`. */
  folderOfWorkspace(project: string): string | undefined {
    return this.runtime.listFolderWorkspaces().find(({ id }) => project === `folder:${id}`)
      ?.folderPath
  }

  /** Orca waits up to a minute after it failed to list a project's worktrees. This ends the wait. */
  rescanTeamProject(projectId: string): void {
    runWorktreeChangeInvalidators(projectId)
    this.runtime.parts.events.notifyWorktreesChangedForRemoteClients(projectId)
  }

  /** The home of every bot and every group of bots. */
  botHomes(): string[] {
    const groups = new Set(
      this.runtime
        .listProjectGroups()
        .filter((group) => isBotsProjectGroup(group))
        .map(({ id }) => id)
    )
    return this.runtime
      .listFolderWorkspaces()
      .filter(({ projectGroupId }) => groups.has(projectGroupId))
      .map(({ id }) => `folder:${id}`)
  }

  /** What the ways in to this server for chats with an account of their own need, see team-chat-doors.ts. */
  chatDoorServer(): Omit<
    NonNullable<Parameters<typeof setChatDoorServer>[0]>,
    'projectOf' | 'sharedBy'
  > {
    const { host } = this.runtime.parts
    return {
      runtime: () => ({ runtimeId: host.getRuntimeId(), startedAt: host.getStartedAt() }),
      listen: (teamDoor, authToken) =>
        new LocalRpcRequests({ ...this.parts.localHost, authToken, teamDoor }).receive
    }
  }

  makerOfWorkspace(workspaceId: string): string | undefined {
    const directory = activeTeamDirectory()
    return directory ? makerOf(directory, this.runtime, workspaceId)?.id : undefined
  }

  /** Runs inside the call that made it, so the listener can tell whose it is. */
  onWorkspaceMade(listener: (workspaceId: string, instanceId?: string) => void): void {
    this.runtime.parts.events.onWorktreeLifecycle((event) => {
      if (event.kind === 'created') {
        const store = this.runtime.parts.host.requireStore()
        listener(event.worktreeId, store.getWorktreeMeta(event.worktreeId)?.instanceId)
      }
    })
  }

  onTeamProjectsChanged(listener: () => void): void {
    this.runtime.parts.events.clientEvents.on((event) => {
      if (
        event.type === 'reposChanged' ||
        (event.type === 'worktreesChanged' && !event.sortOrderOnly)
      ) {
        listener()
      }
    })
  }
}
