// Orca Team: the team server's people, invites and project grants, over its RPC.
import { callRuntimeRpc } from '@/runtime/rpc/calls/runtime-rpc-call'
import { isThreadHomeRequestOrGroup } from '#shared/folder-workspaces/thread-home'
import type { RuntimeClientTarget } from '../../../../../shared/remote-runtime/host-catalog/runtime-client-target'
import type { RpcResultByMethod } from '../../../../../shared/rpc-contract/rpc-result-by-method'
import {
  TEAM_ADMIN_CHOICES,
  TEAM_PEOPLE_READERS,
  type TeamRoleChoice,
  type TeamRoleChoices
} from '../../../../../shared/team/team-role-permissions'
import type {
  TeamActivityPage,
  TeamDevice,
  TeamInvite,
  TeamProjectAccess,
  TeamProjectGithub,
  TeamProviderKeys,
  TeamRole,
  TeamSessionAccess,
  TeamSessionAccessLevel,
  TeamUser
} from '../../../../../shared/team/team-records'

const TIMEOUT = { timeoutMs: 20_000 }

export type TeamMe = {
  user: TeamUser
  permissions: string[]
  /** Members only: the folders where their projects can be. */
  projectPlaces?: string[]
  /** Projects on this server use people's GitHub accounts only for repositories linked to them. */
  linksRepositories?: boolean
  /** Apps that run in a project can be shown in a browser tab: `components/team-previews`. */
  previewsApps?: boolean
  /** People can have a profile picture. */
  keepsPictures?: boolean
  /** The owner and admins can limit what members use with each agent. */
  limitsAgents?: boolean
}
export type TeamInviteLink = { invite: TeamInvite; url: string | null }
export type TeamProject = {
  id: string
  name: string
  path: string
  /** A chat without a project: it has a folder on the server, and nobody chooses who opens it. */
  isThread?: boolean
}
export type AssignableTeamRole = Exclude<TeamRole, 'owner'>

export const teamAllows = (me: TeamMe, permission: TeamRoleChoice): boolean =>
  me.permissions.includes(permission)

/** The owner and admins can, whatever else the owner lets admins do. */
export const canLimitAgents = (me: TeamMe): boolean =>
  me.limitsAgents === true && me.permissions.includes('team.settings.manage')

/** Whether the Team page has anything for this person. */
export const canManageTeam = (me: TeamMe): boolean =>
  canLimitAgents(me) || TEAM_ADMIN_CHOICES.some((permission) => teamAllows(me, permission))

export const canListTeamPeople = (me: TeamMe): boolean =>
  TEAM_PEOPLE_READERS.some((permission) => teamAllows(me, permission))

export const readTeamMe = (target: RuntimeClientTarget): Promise<TeamMe> =>
  callRuntimeRpc<TeamMe>(target, 'team.me', undefined, { ...TIMEOUT, background: true })

export async function readTeamPeople(
  target: RuntimeClientTarget,
  can: { list: boolean; invite: boolean }
): Promise<{ members: TeamUser[]; invites: TeamInvite[] }> {
  const [{ members }, { invites }] = await Promise.all([
    can.list
      ? callRuntimeRpc<{ members: TeamUser[] }>(target, 'team.members.list', undefined, TIMEOUT)
      : { members: [] },
    can.invite
      ? callRuntimeRpc<{ invites: TeamInvite[] }>(target, 'team.invites.list', {}, TIMEOUT)
      : { invites: [] }
  ])
  return { members: members.filter((member) => member.status !== 'removed'), invites }
}

export const createTeamInvite = (
  target: RuntimeClientTarget,
  input: { role: AssignableTeamRole; email: string | null; expiresInHours: number }
): Promise<TeamInviteLink> =>
  callRuntimeRpc<TeamInviteLink>(target, 'team.invites.create', input, TIMEOUT)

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
  callRuntimeRpc<TeamInviteLink>(target, 'team.members.resetAccess', { userId }, TIMEOUT)

/** Everyone's devices for people who manage them, else the caller's own. */
export const readTeamDevices = async (target: RuntimeClientTarget): Promise<TeamDevice[]> =>
  (await callRuntimeRpc<{ devices: TeamDevice[] }>(target, 'team.devices.list', undefined, TIMEOUT))
    .devices

export const endTeamDevice = (target: RuntimeClientTarget, deviceId: string): Promise<unknown> =>
  callRuntimeRpc(target, 'team.devices.revoke', { deviceId }, TIMEOUT)

export const readTeamRoles = async (target: RuntimeClientTarget): Promise<TeamRoleChoices> =>
  (await callRuntimeRpc<{ roles: TeamRoleChoices }>(target, 'team.roles.get', undefined, TIMEOUT))
    .roles

export const setTeamRolePermission = async (
  target: RuntimeClientTarget,
  input: { role: keyof TeamRoleChoices; permission: TeamRoleChoice; allowed: boolean }
): Promise<TeamRoleChoices> =>
  (
    await callRuntimeRpc<{ roles: TeamRoleChoices }>(
      target,
      'team.roles.setPermission',
      input,
      TIMEOUT
    )
  ).roles

/** One page of the activity log, newest first. */
export const readTeamActivity = (
  target: RuntimeClientTarget,
  input: { beforeId?: number; userId?: string }
): Promise<TeamActivityPage> =>
  callRuntimeRpc<TeamActivityPage>(target, 'team.audit.list', input, TIMEOUT)

export const readTeamProjectNames = async (
  target: RuntimeClientTarget
): Promise<ReadonlyMap<string, string>> =>
  new Map((await listTeamProjects(target)).map((project) => [project.id, project.name]))

async function listTeamProjects(target: RuntimeClientTarget): Promise<TeamProject[]> {
  const [{ repos }, { folderWorkspaces }] = await Promise.all([
    callRuntimeRpc<Extract<RpcResultByMethod['repo.list'], { repos: unknown }>>(
      target,
      'repo.list',
      { deferInlineIcons: true },
      TIMEOUT
    ),
    callRuntimeRpc(target, 'folderWorkspace.list', undefined, TIMEOUT)
  ])
  return [
    ...repos.map((repo) => ({ id: repo.id, name: repo.displayName, path: repo.path })),
    // The server names a folder workspace's project this way.
    ...folderWorkspaces.map((folder) => ({
      id: `folder:${folder.id}`,
      name: folder.name,
      path: folder.folderPath,
      isThread: isThreadHomeRequestOrGroup(folder.projectGroupId)
    }))
  ].toSorted((a, b) => a.name.localeCompare(b.name))
}

/** The homes of bots and of groups of bots, as projects: each belongs to one person, so nobody hands them out. */
async function readBotHomes(target: RuntimeClientTarget): Promise<ReadonlySet<string>> {
  const homes = await Promise.all([
    callRuntimeRpc(target, 'bots.list', undefined, TIMEOUT).then(
      ({ bots }) => bots,
      () => []
    ),
    callRuntimeRpc(target, 'bots.groups.list', undefined, TIMEOUT).then(
      ({ groups }) => groups,
      () => []
    )
  ])
  return new Set(homes.flat().map((home) => `folder:${home.folderWorkspaceId}`))
}

/** Every project on the server that can be given to people, and the ids this person was granted. */
export async function readTeamProjects(
  target: RuntimeClientTarget,
  userId: string
): Promise<{ projects: TeamProject[]; granted: ReadonlySet<string> }> {
  const [projects, botHomes, { grants }] = await Promise.all([
    listTeamProjects(target),
    readBotHomes(target),
    callRuntimeRpc<{ grants: TeamProjectAccess[] }>(
      target,
      'team.projects.list',
      { userId },
      TIMEOUT
    )
  ])
  return {
    projects: projects.filter((project) => !project.isThread && !botHomes.has(project.id)),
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

/** Everyone on the server, and the ids of those who were granted this project. */
export async function readTeamProjectPeople(
  target: RuntimeClientTarget,
  projectId: string
): Promise<{ people: TeamUser[]; granted: ReadonlySet<string> }> {
  const [{ members }, { grants }] = await Promise.all([
    callRuntimeRpc<{ members: TeamUser[] }>(target, 'team.members.list', undefined, TIMEOUT),
    callRuntimeRpc<{ grants: TeamProjectAccess[] }>(target, 'team.projects.list', {}, TIMEOUT)
  ])
  return {
    people: members.filter((member) => member.status !== 'removed'),
    granted: new Set(
      grants.filter((grant) => grant.projectId === projectId).map((grant) => grant.userId)
    )
  }
}

export const readTeamProjectGithub = (
  target: RuntimeClientTarget,
  projectId: string
): Promise<TeamProjectGithub> =>
  callRuntimeRpc<TeamProjectGithub>(target, 'team.projects.github.list', { projectId }, TIMEOUT)

export const linkTeamProjectRepository = (
  target: RuntimeClientTarget,
  projectId: string,
  fullName: string
): Promise<TeamProjectGithub> =>
  callRuntimeRpc<TeamProjectGithub>(
    target,
    'team.projects.github.add',
    { projectId, fullName },
    TIMEOUT
  )

export const unlinkTeamProjectRepository = (
  target: RuntimeClientTarget,
  projectId: string,
  repoId: number
): Promise<TeamProjectGithub> =>
  callRuntimeRpc<TeamProjectGithub>(
    target,
    'team.projects.github.remove',
    { projectId, repoId },
    TIMEOUT
  )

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

export const readTeamProviderKeys = (target: RuntimeClientTarget): Promise<TeamProviderKeys> =>
  callRuntimeRpc<TeamProviderKeys>(target, 'team.providerKeys', undefined, {
    ...TIMEOUT,
    background: true
  })
