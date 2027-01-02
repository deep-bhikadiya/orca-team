// Orca Team: who made each workspace, so that lists can say whose it is. Orca itself keeps only the device,
// and a browser's is forgotten after a while.
import type { OrcaRuntimeService } from '../../runtime/orca-runtime'
import type { TeamWorkspaceMaker, TeamWorkspacePerson } from '#shared/team/team-pictures'
import {
  activeTeamDirectory,
  type TeamDirectory,
  type TeamDirectoryUser
} from '../authz/team-directory'
import { teamDevice, teamDeviceIdsOf } from '../authz/team-device-ids'
import { terminalOfPane } from '../authz/team-pane-person'
import { projectOfWorktree } from '../authz/team-project-ids'
import type { TeamUser } from '../store/team-store-types'
import { currentTeamPerson } from './team-attribution'

type MakerRecorder = (made: { handle: string; userId: string; projectId?: string }) => void

let record: MakerRecorder | null = null

export function setTeamWorkspaceRecorder(next: MakerRecorder | null): void {
  record = next
}

/** A worktree's id is its path, which another one may use later, so it goes by its instance. */
function keyOf(workspaceId: string, instanceId: string | undefined): string | undefined {
  const own = workspaceId.startsWith('folder:') ? workspaceId : instanceId
  return own && `workspace:${own}`
}

/** Notes the person this call runs for. An automation's workspace is that of whoever it runs as. */
export function noteWorkspaceMade(workspaceId: string, instanceId?: string): void {
  const directory = activeTeamDirectory()
  const handle = keyOf(workspaceId, instanceId)
  const person = directory && currentTeamPerson(directory)
  if (person && handle && !directory.terminalOwner(handle)) {
    record?.({ handle, userId: person.id, projectId: projectOfWorktree(workspaceId) })
  }
}

/** For workspaces from before this was noted. A device that is gone may have been anybody's, so it is
 *  nobody's here, although elsewhere an unknown device counts as the owner's. */
function personOfDevice(directory: TeamDirectory, deviceId: string): TeamDirectoryUser | undefined {
  const device = teamDevice(deviceId)
  const principal = device
    ? directory.principalFor(teamDeviceIdsOf(device).teamDeviceIds ?? [])
    : directory.principalForDevice(deviceId)
  if (principal.kind === 'member') {
    return directory.user(principal.userId)
  }
  return device && principal.kind === 'owner-pairing' ? directory.owner() : undefined
}

type WorkspaceRecords = Pick<OrcaRuntimeService, 'parts' | 'listFolderWorkspaces'>

export function makerOf(
  directory: TeamDirectory,
  runtime: WorkspaceRecords,
  workspaceId: string
): TeamDirectoryUser | undefined {
  const isFolder = workspaceId.startsWith('folder:')
  const meta = isFolder ? undefined : runtime.parts.host.requireStore().getWorktreeMeta(workspaceId)
  const noted = keyOf(workspaceId, meta?.instanceId)
  const person = noted && directory.terminalOwner(noted)
  if (person) {
    return person
  }
  const made = isFolder
    ? runtime.listFolderWorkspaces().find(({ id }) => `folder:${id}` === workspaceId)
    : meta
  const device = made?.creatorProvenance
  return device?.kind === 'paired-device' ? personOfDevice(directory, device.deviceId) : undefined
}

/** Whose terminals and chats a workspace's tabs show, in the order of the tabs. */
function peopleInTabs(
  directory: TeamDirectory,
  runtime: WorkspaceRecords,
  workspaceId: string
): TeamDirectoryUser[] {
  const tabs = runtime.parts.tabs.mobileSessionTabsByWorktree.get(workspaceId)?.tabs ?? []
  const people = tabs.flatMap((tab) => {
    const session =
      tab.type === 'agent-session'
        ? tab.sessionId
        : tab.type === 'terminal'
          ? terminalOfPane(`${tab.parentTabId}:${tab.leafId}`, runtime)
          : undefined
    return (session && directory.terminalOwner(session)) || []
  })
  return [...new Map(people.map((person) => [person.id, person])).values()]
}

export function describeTeamWorkspaces(
  directory: TeamDirectory,
  runtime: WorkspaceRecords,
  actor: Pick<TeamUser, 'id' | 'role'>,
  workspaces: readonly string[]
): TeamWorkspaceMaker[] {
  const mine = directory.projectsOf(actor.id)
  const shown = ({ id, displayName }: TeamDirectoryUser): TeamWorkspacePerson => ({
    id,
    displayName,
    isYou: id === actor.id
  })
  return workspaces.map((workspace) => {
    const project = projectOfWorktree(workspace)
    if (actor.role === 'member' && (project === undefined || !mine.has(project))) {
      return { workspace, madeBy: null, sessionsOf: [] }
    }
    const person = makerOf(directory, runtime, workspace)
    return {
      workspace,
      madeBy: person ? shown(person) : null,
      sessionsOf: peopleInTabs(directory, runtime, workspace).map(shown)
    }
  })
}
