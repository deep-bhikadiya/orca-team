// Orca Team: team administration over Orca's RPC. Callable by every signed-in person (permission
// 'workspace'); each handler checks the caller's team permissions itself. The owner's setup code and
// password reset are the exceptions: only the server itself may call them.
import { defineMethod } from '../../runtime/rpc/core'
import {
  TeamDeviceIdParams,
  TeamInviteCreateParams,
  TeamInviteListParams,
  TeamInviteRevokeParams,
  TeamOwnerPasswordParams,
  TeamProjectGrantParams,
  TeamProjectListParams,
  TeamProjectRevokeParams,
  TeamSetRoleParams,
  TeamSetSettingParams,
  TeamSessionGrantParams,
  TeamSessionIdParams,
  TeamSessionRevokeAccessParams,
  TeamSetStatusParams,
  TeamTerminalsDescribeParams,
  TeamUserIdParams
} from '../../../shared/rpc-contract/team/team-admin-params'
import { withProjectNotice, withRoleNotice } from './team-access-notices'
import { TEAM_ACCOUNT_METHODS } from './team-account-methods'
import { TEAM_AUDIT_METHODS } from './team-audit-methods'
import { TEAM_GITHUB_METHODS } from './team-github-methods'
import { TEAM_PREVIEW_METHODS } from './team-preview-methods'
import { TEAM_PROJECT_GITHUB_METHODS } from './team-project-github-methods'
import { TEAM_ROLE_METHODS } from './team-role-methods'
import { describeTeamTerminals } from './team-terminal-people'
import { teamProviderKeys } from './team-provider-keys'
import { memberProjectPlaces } from '../authz/team-project-places'
import {
  callerTeamDeviceId,
  requireServerCall,
  requireTeamRuntime,
  withActor
} from './team-runtime'

export const TEAM_ADMIN_METHODS = [
  ...TEAM_ACCOUNT_METHODS,
  ...TEAM_AUDIT_METHODS,
  ...TEAM_GITHUB_METHODS,
  ...TEAM_PREVIEW_METHODS,
  ...TEAM_PROJECT_GITHUB_METHODS,
  ...TEAM_ROLE_METHODS,
  defineMethod({
    name: 'team.me',
    permission: 'workspace',
    share: 'not-shared',
    params: null,
    handler: async (_params, ctx) => {
      const me = await withActor(ctx, async (team, actor) => ({
        ...(await team.admin.me(actor)),
        ...(team.repositories && { linksRepositories: true }),
        ...(team.previews && { previewsApps: true })
      }))
      // Said up front, so nobody has to find out by being refused.
      return me.user.role === 'member'
        ? { ...me, projectPlaces: await memberProjectPlaces(ctx.runtime) }
        : me
    }
  }),
  defineMethod({
    name: 'team.members.list',
    permission: 'workspace',
    share: 'not-shared',
    params: null,
    handler: async (_params, ctx) =>
      withActor(ctx, async (team, actor) => ({ members: await team.admin.listMembers(actor) }))
  }),
  defineMethod({
    name: 'team.members.setRole',
    permission: 'workspace',
    share: 'not-shared',
    params: TeamSetRoleParams,
    handler: async (params, ctx) =>
      withActor(ctx, (team, actor) =>
        withRoleNotice(team, params, () => team.admin.setRole(actor, params.userId, params.role))
      )
  }),
  defineMethod({
    name: 'team.members.setStatus',
    permission: 'workspace',
    share: 'not-shared',
    params: TeamSetStatusParams,
    handler: async (params, ctx) =>
      withActor(ctx, (team, actor) => team.admin.setStatus(actor, params.userId, params.status))
  }),
  defineMethod({
    name: 'team.members.resetAccess',
    permission: 'workspace',
    share: 'not-shared',
    params: TeamUserIdParams,
    handler: async (params, ctx) =>
      withActor(ctx, (team, actor) => team.admin.resetAccess(actor, params.userId))
  }),
  defineMethod({
    name: 'team.owner.setupCode',
    permission: 'pairing-admin',
    share: 'not-shared',
    params: null,
    handler: async (_params, ctx) => {
      requireServerCall(ctx.callerScope)
      return { code: await requireTeamRuntime().ownerSetupCode() }
    }
  }),
  defineMethod({
    name: 'team.owner.resetPassword',
    // Never granted to a paired device, whoever it belongs to.
    permission: 'pairing-admin',
    share: 'not-shared',
    params: TeamOwnerPasswordParams,
    handler: async ({ password }, ctx) => {
      requireServerCall(ctx.callerScope)
      const { email, displayName } = await requireTeamRuntime().admin.resetOwnerPassword(password)
      return { owner: { email, displayName } }
    }
  }),
  defineMethod({
    name: 'team.invites.create',
    permission: 'workspace',
    share: 'not-shared',
    params: TeamInviteCreateParams,
    handler: async (params, ctx) =>
      withActor(ctx, (team, actor) => team.admin.createInvite(actor, params))
  }),
  defineMethod({
    name: 'team.invites.list',
    permission: 'workspace',
    share: 'not-shared',
    params: TeamInviteListParams,
    handler: async (params, ctx) =>
      withActor(ctx, async (team, actor) => ({
        invites: await team.admin.listInvites(actor, params.includeClosed)
      }))
  }),
  defineMethod({
    name: 'team.invites.revoke',
    permission: 'workspace',
    share: 'not-shared',
    params: TeamInviteRevokeParams,
    handler: async (params, ctx) =>
      withActor(ctx, async (team, actor) => {
        await team.admin.revokeInvite(actor, params.inviteId)
        return { revoked: true }
      })
  }),
  defineMethod({
    name: 'team.settings.get',
    permission: 'workspace',
    share: 'not-shared',
    params: null,
    handler: async (_params, ctx) =>
      withActor(ctx, async (team, actor) => ({ settings: await team.admin.getSettings(actor) }))
  }),
  defineMethod({
    name: 'team.settings.set',
    permission: 'workspace',
    share: 'not-shared',
    params: TeamSetSettingParams,
    handler: async (params, ctx) =>
      withActor(ctx, async (team, actor) => {
        await team.admin.setSetting(actor, params.key, params.value)
        return { saved: true }
      })
  }),
  defineMethod({
    name: 'team.devices.list',
    permission: 'workspace',
    share: 'not-shared',
    params: null,
    handler: async (_params, ctx) =>
      withActor(ctx, async (team, actor) => ({
        devices: await team.admin.listDevices(actor, callerTeamDeviceId(team, ctx.callerScope))
      }))
  }),
  defineMethod({
    name: 'team.devices.revoke',
    permission: 'workspace',
    share: 'not-shared',
    params: TeamDeviceIdParams,
    handler: async (params, ctx) =>
      withActor(ctx, async (team, actor) => {
        await team.admin.revokeDevice(actor, params.deviceId)
        return { revoked: true }
      })
  }),
  defineMethod({
    name: 'team.sessions.list',
    permission: 'workspace',
    share: 'not-shared',
    params: null,
    handler: async (_params, ctx) =>
      withActor(ctx, async (team, actor) => ({ sessions: await team.admin.listSessions(actor) }))
  }),
  defineMethod({
    name: 'team.sessions.revoke',
    permission: 'workspace',
    share: 'not-shared',
    params: TeamSessionIdParams,
    handler: async (params, ctx) =>
      withActor(ctx, async (team, actor) => {
        await team.admin.revokeSession(actor, params.sessionId)
        return { revoked: true }
      })
  }),
  defineMethod({
    name: 'team.projects.list',
    permission: 'workspace',
    share: 'not-shared',
    params: TeamProjectListParams,
    handler: async (params, ctx) =>
      withActor(ctx, async (team, actor) => ({
        grants: await team.access.listProjectAccess(actor, params.userId)
      }))
  }),
  defineMethod({
    name: 'team.projects.grant',
    permission: 'workspace',
    share: 'not-shared',
    params: TeamProjectGrantParams,
    handler: async (params, ctx) =>
      withActor(ctx, (team, actor) =>
        withProjectNotice(team, ctx.runtime, 'project-added', params, () =>
          team.access.grantProject(actor, params)
        )
      )
  }),
  defineMethod({
    name: 'team.projects.revoke',
    permission: 'workspace',
    share: 'not-shared',
    params: TeamProjectRevokeParams,
    handler: async (params, ctx) =>
      withActor(ctx, async (team, actor) => {
        await withProjectNotice(team, ctx.runtime, 'project-removed', params, () =>
          team.access.revokeProject(actor, params.userId, params.projectId)
        )
        return { revoked: true }
      })
  }),
  defineMethod({
    name: 'team.terminals.describe',
    permission: 'workspace',
    share: 'not-shared',
    params: TeamTerminalsDescribeParams,
    handler: async (params, ctx) =>
      withActor(ctx, async (team, actor) => ({
        terminals: describeTeamTerminals(team.directory, actor, params.terminals),
        canShare: await team.store.userHasPermission(actor.id, 'access.sessions.manage')
      }))
  }),
  defineMethod({
    name: 'team.sessionAccess.list',
    permission: 'workspace',
    share: 'not-shared',
    params: null,
    handler: async (_params, ctx) =>
      withActor(ctx, async (team, actor) => ({
        grants: await team.access.listSessionAccess(actor)
      }))
  }),
  defineMethod({
    name: 'team.sessionAccess.grant',
    permission: 'workspace',
    share: 'not-shared',
    params: TeamSessionGrantParams,
    handler: async (params, ctx) =>
      withActor(ctx, (team, actor) => team.access.grantSessionAccess(actor, params))
  }),
  defineMethod({
    name: 'team.sessionAccess.revoke',
    permission: 'workspace',
    share: 'not-shared',
    params: TeamSessionRevokeAccessParams,
    handler: async (params, ctx) =>
      withActor(ctx, async (team, actor) => {
        await team.access.revokeSessionAccess(actor, params.userId, params.terminal)
        return { revoked: true }
      })
  }),
  defineMethod({
    name: 'team.providerKeys',
    // Not 'workspace' like its neighbours: the gate then refuses members.
    permission: 'accounts-admin',
    share: 'not-shared',
    params: null,
    handler: async (_params, ctx) => withActor(ctx, async () => teamProviderKeys())
  })
]
