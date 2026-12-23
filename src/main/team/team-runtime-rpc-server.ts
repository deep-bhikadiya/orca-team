// Orca Team: Orca's RPC server plus the connection actions team administration needs.
import { teamProjectName } from './admin/team-access-notices'
import type { TeamProjectFolder } from './accounts/team-folder-plan'
import {
  LOCAL_EXECUTION_HOST_ID,
  getRepoExecutionHostId
} from '../../shared/execution-host/execution-host'
import { activeTeamDirectory } from './authz/team-directory'
import { projectFolders } from './authz/team-project-folders'
import { projectOfWorktree } from './authz/team-project-ids'
import { runWorktreeChangeInvalidators } from '../ipc/worktrees/listing/worktree-change-invalidators'
import { OrcaRuntimeRpcServer } from '../runtime/rpc/server/runtime-rpc'
import { isExpiredPairingOffer, type DeviceEntry } from '../runtime/rpc/server/pairing/device-entry'
import type { TeamPairedDevice } from './admin/team-paired-devices'

export class TeamRuntimeRpcServer extends OrcaRuntimeRpcServer {
  pairedDevice(deviceId: string): DeviceEntry | undefined {
    return this.deviceRegistry?.getDevice(deviceId) ?? undefined
  }

  /** The devices the owner's Remote Orca Servers list shows, less the sign-in links nobody used in time. */
  listTeamPairedDevices(): TeamPairedDevice[] {
    const now = Date.now()
    const entries = new Map(
      this.readPairingDevices()
        .filter((device) => !isExpiredPairingOffer(device, now))
        .map((device) => [device.deviceId, device])
    )
    return this.ownerPairingAdmin()
      .listDevices()
      .devices.flatMap((device) => {
        const entry = entries.get(device.deviceId)
        return entry ? [{ ...device, forkedFrom: entry.forkedFrom }] : []
      })
  }

  /** Revokes a device the way the owner's Remote Orca Servers list does, closing its connections. */
  revokeTeamDevice(deviceId: string): void {
    const { status } = this.ownerPairingAdmin().revokeDevice(deviceId)
    if (status === 'cleanup_failed') {
      console.warn(`[team] could not revoke device ${deviceId}`)
    }
  }

  /** Drops these people's open connections; their apps reconnect at once with the access they have now. */
  reconnectTeamMembers(userIds: readonly string[]): void {
    const directory = activeTeamDirectory()
    this.mobileSocketWiring?.closeSockets(({ device }) => {
      const principal = directory?.principalForDevice(device.deviceId)
      return principal?.kind === 'member' && userIds.includes(principal.userId)
    })
  }

  teamProjectName(projectId: string): string | null {
    return teamProjectName(this.runtime, projectId)
  }

  terminalOfPane(paneKey: string): string | null {
    return this.runtime.getTerminalHandleForPaneKey(paneKey) ?? null
  }

  projectOfTerminal(handle: string): string | undefined {
    return projectOfWorktree(this.runtime.getTerminalWorktreeIdForHandle(handle) ?? undefined)
  }

  /** The folders of every project on this server's own disk. */
  async listTeamProjectFolders(): Promise<TeamProjectFolder[]> {
    const remote = new Set(
      this.runtime
        .listRepos()
        .filter((repo) => getRepoExecutionHostId(repo) !== LOCAL_EXECUTION_HOST_ID)
        .map((repo) => repo.id)
    )
    return (await projectFolders(this.runtime)).filter(({ project }) => !remote.has(project))
  }

  /** Orca waits up to a minute after it failed to list a project's worktrees. This ends the wait. */
  rescanTeamProject(projectId: string): void {
    runWorktreeChangeInvalidators(projectId)
    this.runtime.notifyWorktreesChangedForRemoteClients(projectId)
  }

  onTeamProjectsChanged(listener: () => void): void {
    this.runtime.onClientEvent((event) => {
      if (
        event.type === 'reposChanged' ||
        (event.type === 'worktreesChanged' && !event.sortOrderOnly)
      ) {
        listener()
      }
    })
  }
}
