// Orca Team: the activity log over RPC. Read-only.
import { TeamAuditListParams } from '../../../shared/rpc-contract/team/team-audit-params'
import { listTeamActivity } from './team-audit-service'
import { defineTeamMethod } from './team-method-callers'
import { requireTeamRuntime, resolveTeamActor } from './team-runtime'

export const TEAM_AUDIT_METHODS = [
  defineTeamMethod({
    name: 'team.audit.list',
    permission: 'workspace',
    share: 'not-shared',
    params: TeamAuditListParams,
    handler: async (params, ctx) => {
      const team = requireTeamRuntime()
      return listTeamActivity(team.store, await resolveTeamActor(team, ctx.callerScope), params)
    }
  })
]
