// Orca Team: the running team layer that RPC handlers reach. Null whenever team mode is off.
import { teamAccessEndedMessage } from '../../../shared/team/team-access'
import { ownTeamDeviceIds, teamDevice } from '../authz/team-device-ids'
import type { TeamDirectory } from '../authz/team-directory'
import type { TeamStoreRemote } from '../store/team-store-ops'
import type { TeamUser } from '../store/team-store-types'
import type { RpcCallerScope } from '../../runtime/rpc/callers/rpc-caller-scope'
import type { TeamAdminService } from './team-admin-service'
import type { TeamAccountService } from './team-account-service'
import type { TeamAccessNotices } from './team-access-notices'
import type { TeamRoleService } from './team-role-service'
import type { AgentLimitService } from '../agent-limits/agent-limit-service'
import type { TeamAccessService } from './team-access-service'
import type { TeamAccounts } from '../accounts/team-accounts'
import type { TeamGithubAccounts } from '../github/team-github-accounts'
import type { ProjectRepositories } from '../github/project-repositories'
import type { TeamPreviews } from '../previews/team-previews'

export type TeamRuntime = {
  store: TeamStoreRemote
  directory: TeamDirectory
  admin: TeamAdminService
  access: TeamAccessService
  account: TeamAccountService
  notices: TeamAccessNotices
  roles: TeamRoleService
  agentLimits: AgentLimitService
  github: TeamGithubAccounts
  /** Set only where people have their own accounts on the server. */
  serverAccounts?: TeamAccounts
  /** Only there do projects have linked GitHub repositories. */
  repositories?: ProjectRepositories
  /** Only there can the server tell whose app answers on a port. */
  previews?: TeamPreviews
  /** Null once there is an owner. */
  ownerSetupCode: () => Promise<string | null>
}

/** The desktop app knows a server without accounts by these words. */
export const TEAM_MODE_OFF = 'Team mode is not on for this Orca server.'

let current: TeamRuntime | null = null

export function setTeamRuntime(next: TeamRuntime | null): void {
  current = next
}

export function requireTeamRuntime(): TeamRuntime {
  if (!current) {
    throw new Error(TEAM_MODE_OFF)
  }
  return current
}

/**
 * Refuses everything but the server's own socket, which stamps `owner` itself. Paired devices never
 * get that scope, and an unstamped call may be a plugin's.
 */
export function requireServerCall(scope: RpcCallerScope | undefined): void {
  if (scope?.kind !== 'owner') {
    throw new Error('This can only be done on the server itself.')
  }
}

/** The person behind an RPC call: the owner for local calls and devices paired the old way. */
export async function resolveTeamActor(
  runtime: TeamRuntime,
  scope: RpcCallerScope | undefined
): Promise<TeamUser> {
  const owner = async (): Promise<TeamUser> => {
    const user = await runtime.store.getOwner()
    if (!user) {
      throw new Error('This team server has no owner yet.')
    }
    return user
  }
  if (!scope || scope.kind === 'owner') {
    return owner()
  }
  if (scope.kind === 'bot-share') {
    throw new Error('Team administration needs a signed-in app, browser or CLI.')
  }
  const principal = runtime.directory.principalFor(scope.teamDeviceIds ?? [])
  if (principal.kind === 'owner-pairing') {
    return owner()
  }
  if (principal.kind !== 'member') {
    throw new Error('The team server is still loading its members.')
  }
  const user = await runtime.store.getUser(principal.userId)
  if (!user || user.status !== 'active' || principal.status !== 'active') {
    const ended = principal.status !== 'active' ? principal.status : user?.status
    throw new Error(teamAccessEndedMessage(ended && ended !== 'active' ? ended : 'removed'))
  }
  return user
}

/** The linked device a call came through: the one its sign-in made. Null for the server's own calls
 *  and devices paired the old way. */
export function callerTeamDeviceId(
  runtime: TeamRuntime,
  scope: RpcCallerScope | undefined
): string | null {
  if (scope?.kind === 'mobile') {
    // A phone without a sign-in of its own works for as long as the one that let it in.
    return runtime.directory.linkedDeviceId(scope.teamDeviceIds ?? [])
  }
  const deviceId = callingDeviceId(scope)
  return deviceId ? runtime.directory.linkedDeviceId(ownTeamDeviceIds(deviceId)) : null
}

/** The app, browser or phone a call came from, whether or not anybody signed in on it. */
export function callingDeviceId(scope: RpcCallerScope | undefined): string | undefined {
  return scope?.kind === 'runtime-paired' || scope?.kind === 'mobile'
    ? scope.teamDeviceIds?.[0]
    : undefined
}

/** The caller's own row in the list of devices: a phone has one beside the sign-in that let it in. */
export function listedDeviceId(
  runtime: TeamRuntime,
  scope: RpcCallerScope | undefined
): string | null {
  return scope?.kind === 'mobile'
    ? (callingDeviceId(scope) ?? null)
    : callerTeamDeviceId(runtime, scope)
}

/** What signing out from here ends. A phone that came in through a computer ends itself, not the computer. */
export function signedOutDeviceId(
  runtime: TeamRuntime,
  scope: RpcCallerScope | undefined
): string | undefined {
  const calling = callingDeviceId(scope)
  if (scope?.kind !== 'mobile' || !calling) {
    return callerTeamDeviceId(runtime, scope) ?? calling
  }
  return runtime.directory.linkedDeviceId([calling, teamDevice(calling)?.forkedFrom]) ?? calling
}

/** Runs a call as the signed-in person who made it. */
export async function withActor<T>(
  ctx: { callerScope?: RpcCallerScope },
  run: (team: TeamRuntime, actor: TeamUser) => Promise<T>
): Promise<T> {
  const team = requireTeamRuntime()
  return run(team, await resolveTeamActor(team, ctx.callerScope))
}
