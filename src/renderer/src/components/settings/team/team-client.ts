// Orca Team: the team server's people, invites and project grants, over its RPC.
import { callRuntimeRpc } from '@/runtime/rpc/calls/runtime-rpc-call'
import type { FolderWorkspace } from '../../../../../shared/folder-workspaces/folder-workspace-types'
import type { RuntimeClientTarget } from '../../../../../shared/remote-runtime/host-catalog/runtime-client-target'
import type { Repo } from '../../../../../shared/repository/repo-types'
import type {
  TeamInvite,
  TeamProjectAccess,
  TeamRole,
  TeamSessionAccess,
  TeamSessionAccessLevel,
  TeamUser
} from '../../../../../shared/team/team-records'

const TIMEOUT = { timeoutMs: 20_000 }

export type TeamMe = { user: TeamUser; permissions: string[] }
export type TeamInviteLink = { invite: TeamInvite; url: string | null }
export type TeamProject = { id: string; name: string; path: string }
export type AssignableTeamRole = Exclude<TeamRole, 'owner'>

export const canManageTeam = (me: TeamMe): boolean => me.permissions.includes('members.manage')

export const readTeamMe = (target: RuntimeClientTarget): Promise<TeamMe> =>
  callRuntimeRpc(target, 'team.me', undefined, { ...TIMEOUT, background: true })

export async function readTeamPeople(
  target: RuntimeClientTarget
): Promise<{ members: TeamUser[]; invites: TeamInvite[] }> {
  const [{ members }, { invites }] = await Promise.all([
    callRuntimeRpc<{ members: TeamUser[] }>(target, 'team.members.list', undefined, TIMEOUT),
    callRuntimeRpc<{ invites: TeamInvite[] }>(target, 'team.invites.list', {}, TIMEOUT)
  ])
  return { members: members.filter((member) => member.status !== 'removed'), invites }
}

export const createTeamInvite = (
  target: RuntimeClientTarget,
  input: { role: AssignableTeamRole; email: string | null; expiresInHours: number }
): Promise<TeamInviteLink> => callRuntimeRpc(target, 'team.invites.create', input, TIMEOUT)

export const revokeTeamInvite = (target: RuntimeClientTarget, inviteId: string): Promise<unknown> =>
  callRuntimeRpc(target, 'team.invites.revoke', { inviteId }, TIMEOUT)

export const setTeamRole = (
  target: RuntimeClientTarget,
  userId: string,
  role: AssignableTeamRole
): Promise<unknown> => callRuntimeRpc(target, 'team.members.setRole', { userId, role }, TIMEOUT)

export const setTeamStatus = (
  target: RuntimeClientTarget,
  userId: string,
  status: TeamUser['status']
): Promise<unknown> => callRuntimeRpc(target, 'team.members.setStatus', { userId, status }, TIMEOUT)

export const resetTeamAccess = (
  target: RuntimeClientTarget,
  userId: string
): Promise<TeamInviteLink> =>
  callRuntimeRpc(target, 'team.members.resetAccess', { userId }, TIMEOUT)

/** Every project on the server, and the ids this person was granted. */
export async function readTeamProjects(
  target: RuntimeClientTarget,
  userId: string
): Promise<{ projects: TeamProject[]; granted: ReadonlySet<string> }> {
  const [{ repos }, { folderWorkspaces }, { grants }] = await Promise.all([
    callRuntimeRpc<{ repos: Repo[] }>(target, 'repo.list', { deferInlineIcons: true }, TIMEOUT),
    callRuntimeRpc<{ folderWorkspaces: FolderWorkspace[] }>(
      target,
      'folderWorkspace.list',
      undefined,
      TIMEOUT
    ),
    callRuntimeRpc<{ grants: TeamProjectAccess[] }>(
      target,
      'team.projects.list',
      { userId },
      TIMEOUT
    )
  ])
  return {
    projects: [
      ...repos.map((repo) => ({ id: repo.id, name: repo.displayName, path: repo.path })),
      // The server names a folder workspace's project this way.
      ...folderWorkspaces.map((folder) => ({
        id: `folder:${folder.id}`,
        name: folder.name,
        path: folder.folderPath
      }))
    ].toSorted((a, b) => a.name.localeCompare(b.name)),
    granted: new Set(grants.map((grant) => grant.projectId))
  }
}

export const setTeamProjectAccess = (
  target: RuntimeClientTarget,
  userId: string,
  projectId: string,
  granted: boolean
): Promise<unknown> =>
  granted
    ? callRuntimeRpc(target, 'team.projects.grant', { userId, projectId }, TIMEOUT)
    : callRuntimeRpc(target, 'team.projects.revoke', { userId, projectId }, TIMEOUT)

/** Who could be given a session of this project, and the access each terminal already has. */
export async function readTeamSharing(
  target: RuntimeClientTarget,
  projectId: string | null
): Promise<{ members: TeamUser[]; inProject: ReadonlySet<string>; grants: TeamSessionAccess[] }> {
  const [{ members }, { grants: projects }, { grants }] = await Promise.all([
    callRuntimeRpc<{ members: TeamUser[] }>(target, 'team.members.list', undefined, TIMEOUT),
    callRuntimeRpc<{ grants: TeamProjectAccess[] }>(target, 'team.projects.list', {}, TIMEOUT),
    callRuntimeRpc<{ grants: TeamSessionAccess[] }>(
      target,
      'team.sessionAccess.list',
      undefined,
      TIMEOUT
    )
  ])
  return {
    // The owner and admins can already use every session.
    members: members.filter((member) => member.role === 'member' && member.status === 'active'),
    inProject: new Set(
      projects.filter((grant) => grant.projectId === projectId).map((grant) => grant.userId)
    ),
    grants
  }
}

export const setTeamSessionAccess = (
  target: RuntimeClientTarget,
  userId: string,
  terminal: string,
  level: TeamSessionAccessLevel | null
): Promise<unknown> =>
  level
    ? callRuntimeRpc(target, 'team.sessionAccess.grant', { userId, terminal, level }, TIMEOUT)
    : callRuntimeRpc(target, 'team.sessionAccess.revoke', { userId, terminal }, TIMEOUT)
