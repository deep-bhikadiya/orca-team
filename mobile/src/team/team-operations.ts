// Orca Team: what the phone's team pages ask the team server.
import * as z from 'zod'
import type { RpcMethodName } from '../../../src/shared/rpc-contract/rpc-params-catalog.generated'
import { TEAM_PREVIEW_AUDIENCES } from '../../../src/shared/team/team-previews'
import {
  TEAM_ROLES,
  TEAM_SESSION_ACCESS_LEVELS,
  TEAM_USER_STATUSES
} from '../../../src/shared/team/team-records'
import { TEAM_ADMIN_CHOICES } from '../../../src/shared/team/team-role-permissions'
import { defineRpcOperation } from '../transport/rpc/rpc-operation'
import { rpcResultVariant } from '../transport/rpc/rpc-operation-result-reader'

const operation = <Method extends RpcMethodName, Result extends z.ZodType>(
  method: Method,
  result: Result
) =>
  defineRpcOperation({
    name: method,
    method,
    acceptance: 'require-result-or-throw-message',
    barrier: 'on-settle',
    read: rpcResultVariant(method, result)
  })

const UserSchema = z.looseObject({
  id: z.string(),
  email: z.string(),
  displayName: z.string(),
  role: z.enum(TEAM_ROLES),
  status: z.enum(TEAM_USER_STATUSES)
})
export type PhoneTeamUser = z.output<typeof UserSchema>

const MeSchema = z.looseObject({
  user: UserSchema,
  permissions: z.array(z.string()),
  linksRepositories: z.boolean().optional(),
  previewsApps: z.boolean().optional(),
  keepsPictures: z.boolean().optional()
})
export type PhoneTeamMe = z.output<typeof MeSchema>

const InviteSchema = z.looseObject({
  id: z.string(),
  email: z.string().nullable(),
  role: z.enum(['admin', 'member']),
  expiresAt: z.number()
})
export type PhoneTeamInvite = z.output<typeof InviteSchema>
const InviteLinkSchema = z.looseObject({ invite: InviteSchema, url: z.string().nullable() })
export type PhoneTeamInviteLink = z.output<typeof InviteLinkSchema>

const DeviceSchema = z.looseObject({
  deviceId: z.string(),
  name: z.string(),
  userId: z.string().nullable(),
  person: z.string().nullable(),
  lastSeenAt: z.number().nullable(),
  current: z.boolean(),
  canEnd: z.boolean()
})
export type PhoneTeamDevice = z.output<typeof DeviceSchema>

const GithubSchema = z.looseObject({ connected: z.boolean(), login: z.string().nullable() })
const PreviewSchema = z.looseObject({
  id: z.string(),
  port: z.number(),
  audience: z.enum(TEAM_PREVIEW_AUDIENCES),
  url: z.string(),
  startedBy: z.string().nullable(),
  startedById: z.string().optional(),
  canChange: z.boolean(),
  // Servers that give each app its own link say this about the app behind it.
  isRunning: z.boolean().optional()
})
export type PhoneTeamPreview = z.output<typeof PreviewSchema>

const RepositoriesSchema = z.looseObject({
  linked: z.array(
    z.looseObject({
      repoId: z.number(),
      fullName: z.string(),
      canPush: z.boolean(),
      addedBy: z.string().nullable(),
      addedById: z.string().optional()
    })
  ),
  found: z.array(
    z.looseObject({
      remote: z.string().nullable(),
      fullName: z.string(),
      canLink: z.boolean()
    })
  ),
  canUnlink: z.boolean()
})
export type PhoneTeamRepositories = z.output<typeof RepositoriesSchema>

const PersonSchema = z.looseObject({ id: z.string().nullable(), name: z.string() })
const ActivitySchema = z.looseObject({
  entries: z.array(
    z.looseObject({
      id: z.number(),
      at: z.number(),
      action: z.string(),
      actor: PersonSchema.nullable(),
      target: PersonSchema.nullable(),
      detail: z.record(z.string(), z.unknown())
    })
  ),
  more: z.boolean()
})
export type PhoneTeamActivity = z.output<typeof ActivitySchema>

const TerminalsSchema = z.looseObject({
  terminals: z.array(
    z.looseObject({
      terminal: z.string(),
      owner: z.looseObject({ id: z.string(), displayName: z.string() }).nullable(),
      access: z.enum(['own', 'manage', 'none', ...TEAM_SESSION_ACCESS_LEVELS])
    })
  ),
  canShare: z.boolean()
})

const RolesSchema = z.looseObject({
  roles: z.looseObject({
    admin: z.array(z.enum(TEAM_ADMIN_CHOICES)),
    member: z.array(z.enum(TEAM_ADMIN_CHOICES))
  })
})
const AgentLimitsSchema = z.looseObject({
  limits: z.record(
    z.string(),
    z.looseObject({
      models: z.array(z.looseObject({ id: z.string(), label: z.string() })).optional(),
      efforts: z.array(z.string()).optional(),
      speeds: z.array(z.looseObject({ id: z.string(), label: z.string() })).optional()
    })
  )
})
const Done = z.unknown()

export const teamMe = operation('team.me', MeSchema)

export const teamSignOut = operation('team.account.signOut', Done)
export const teamPasswordChange = operation('team.account.changePassword', Done)
export const teamPictureSet = operation('team.account.setPicture', Done)
export const teamPictureRemove = operation('team.account.removePicture', Done)
export const teamPicturesRead = operation(
  'team.pictures.read',
  z.looseObject({
    pictures: z.array(
      z.looseObject({
        id: z.string(),
        version: z.string().nullable(),
        jpeg: z.string().optional()
      })
    )
  })
)
export const teamGithubRead = operation('team.github.status', GithubSchema)
export const teamGithubConnect = operation('team.github.connect', GithubSchema)
export const teamGithubDisconnect = operation('team.github.disconnect', Done)
export const teamDevicesRead = operation(
  'team.devices.list',
  z.looseObject({ devices: z.array(DeviceSchema) })
)
export const teamDeviceEnd = operation('team.devices.revoke', Done)

export const teamMembersRead = operation(
  'team.members.list',
  z.looseObject({ members: z.array(UserSchema) })
)
export const teamRoleSet = operation('team.members.setRole', Done)
export const teamStatusSet = operation('team.members.setStatus', Done)
export const teamAccessReset = operation('team.members.resetAccess', InviteLinkSchema)
export const teamRolesRead = operation('team.roles.get', RolesSchema)
export const teamRolePermissionSet = operation('team.roles.setPermission', RolesSchema)
export const teamAgentLimitsRead = operation('team.agentLimits.get', AgentLimitsSchema)
export const teamAgentLimitSet = operation('team.agentLimits.set', AgentLimitsSchema)
export const teamInvitesRead = operation(
  'team.invites.list',
  z.looseObject({ invites: z.array(InviteSchema) })
)
export const teamInviteCreate = operation('team.invites.create', InviteLinkSchema)
export const teamInviteRevoke = operation('team.invites.revoke', Done)
export const teamActivityRead = operation('team.audit.list', ActivitySchema)

export const teamGrantsRead = operation(
  'team.projects.list',
  z.looseObject({
    grants: z.array(z.looseObject({ userId: z.string(), projectId: z.string() }))
  })
)
// Bots' other reader lists none while bots are turned off, and their homes are there all the same.
export const teamBotHomesRead = operation(
  'bots.list',
  z.looseObject({ bots: z.array(z.looseObject({ folderWorkspaceId: z.string() })) })
)
export const teamBotGroupHomesRead = operation(
  'bots.groups.list',
  z.looseObject({ groups: z.array(z.looseObject({ folderWorkspaceId: z.string().optional() })) })
)
export const teamProjectGrant = operation('team.projects.grant', Done)
export const teamProjectRevoke = operation('team.projects.revoke', Done)
export const teamRepositoriesRead = operation('team.projects.github.list', RepositoriesSchema)
export const teamRepositoryLink = operation('team.projects.github.add', RepositoriesSchema)
export const teamRepositoryUnlink = operation('team.projects.github.remove', RepositoriesSchema)

export const teamPreviewsRead = operation(
  'team.previews.list',
  z.looseObject({
    address: z.enum(['web', 'this-computer', 'missing']),
    apps: z.array(
      z.looseObject({
        port: z.number(),
        startedBy: z.enum(['you', 'project']),
        hasPreview: z.boolean().optional()
      })
    ),
    previews: z.array(PreviewSchema)
  })
)
export const teamPreviewStart = operation('team.previews.start', PreviewSchema)
export const teamPreviewAudienceSet = operation('team.previews.setAudience', PreviewSchema)
export const teamPreviewStop = operation('team.previews.stop', Done)
export const teamPreviewOpen = operation('team.previews.open', z.looseObject({ url: z.string() }))

export const teamTerminalsRead = operation('team.terminals.describe', TerminalsSchema)
const WorkspacePersonSchema = z.looseObject({
  id: z.string(),
  displayName: z.string(),
  isYou: z.boolean()
})
export type PhoneTeamWorkspacePerson = z.output<typeof WorkspacePersonSchema>
export const teamWorkspacesRead = operation(
  'team.workspaces.describe',
  z.looseObject({
    workspaces: z.array(
      z.looseObject({
        workspace: z.string(),
        madeBy: WorkspacePersonSchema.nullable(),
        sessionsOf: z.array(WorkspacePersonSchema).optional()
      })
    )
  })
)
export const teamSessionAccessRead = operation(
  'team.sessionAccess.list',
  z.looseObject({
    grants: z.array(
      z.looseObject({
        userId: z.string(),
        agentSessionId: z.string(),
        level: z.enum(TEAM_SESSION_ACCESS_LEVELS)
      })
    )
  })
)
export const teamSessionAccessGrant = operation('team.sessionAccess.grant', Done)
export const teamSessionAccessRevoke = operation('team.sessionAccess.revoke', Done)
