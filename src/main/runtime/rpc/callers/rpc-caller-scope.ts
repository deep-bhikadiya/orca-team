/** Transport stamps proven scope; unstamped calls are local desktop/owner CLI. Non-owner methods require an explicitly granted permission. */
import { MOBILE_RPC_METHOD_ALLOWLIST } from '../server/runtime-rpc-mobile-method-allowlist'
import { memberMayCall, teammateMethodClass } from '../../../bots/team-share/teammate-rules'
import { BOT_TEAM_PAUSED_TEXT } from '#shared/bots/sharing/bot-share-role'
import { PHONE_CHAT_METHODS } from './phone-chat-methods'
import type { RpcMethodPermission, RuntimeDeviceGrant } from './rpc-method-permission'
import type { RpcMethodShare } from '../../../../shared/bots/sharing/bot-share-rpc-methods'
import { denyTeamPhoneCall } from '../../../team/authz/team-phone-gate'
import { denyTeamBotCall, denyTeamRpcCall, denyWorkerCall } from '../../../team/authz/team-rpc-gate'

export type RpcCallerScope =
  | {
      kind: 'owner'
      /** orca-team: the home of the bot whose chat makes this call. It acts for its person, not for the owner. */
      teamBotHome?: string
      /** orca-team: the chat in a project that makes this call. It reports to whoever gave it work, nothing more. */
      teamWorker?: string
    }
  /** Delegated phones inherit at most their paired desktop's scope, which never includes pairing-admin. */
  | {
      kind: 'mobile'
      delegated?: boolean
      /** orca-team: as below; a phone is its person's. */
      teamDeviceIds?: readonly (string | undefined)[]
    }
  | {
      kind: 'runtime-paired'
      grants: readonly RuntimeDeviceGrant[]
      browser?: true
      /** Test-only: a desktop paired over Relay keeps its own Relay credential, as a phone does. */
      relayCredentialSelf?: true
      /** orca-team: ids that tie this device to a team member (itself, its fork source, its parent). */
      teamDeviceIds?: readonly (string | undefined)[]
    }
  /** A teammate the owner shared one bot with, by the share row their device key signed in as. */
  | BotShareCallerScope

export type BotShareCallerScope = {
  kind: 'bot-share'
  botId: string
  accountId: string
  /** Their Orca works in the agent's workspaces (`bots.share-workspaces.v1`): every method as
   *  `teammateMethodClass` classifies it, each list kept to the agent's workspaces. */
  workspaceTier?: true
  /** Shared with them by their team, where they are a Member: only methods marked for Members. Read
   *  from their share on every call (`BotShareRoles.accessOf`). */
  member?: true
  /** Shared with them by a team whose list can't be read now: only what keeps the connection. */
  paused?: true
  /** A phone that accepted with its own sign-in: only PHONE_CHAT_METHODS, whatever it claims. */
  chatOnly?: true
  /** A view of this teammate's workspace (teammate-view-caller.ts): calls land in their list, but
   *  the viewer acts: the host's own window, or another teammate's connection. */
  viewedBy?: 'owner' | { accountId: string }
  /** This teammate's view of the owner's own workspace in the agent's Home: its tab writes land in
   *  the host's list, as in a worker workspace, the teammate acting. */
  viewsOwnerList?: true
}

export const OWNER_RPC_CALLER_SCOPE: RpcCallerScope = { kind: 'owner' }

// Remote UI needs settings/accounts/skills/SSH/updates; workspace already runs host-user commands (rpc-method-permission.ts).
// Desktop control requires pairing-time grant; pairing admin is never granted.
const RUNTIME_PAIRED_STANDARD: ReadonlySet<RpcMethodPermission> = new Set([
  'workspace',
  'settings-write',
  'accounts-admin',
  'skills-admin',
  'host-admin',
  'device-self'
])

// A Relay client's calls for its own Relay credential (installed and renewed through this host).
const RELAY_CREDENTIAL_SELF_METHODS: ReadonlySet<string> = new Set([
  'pairing.getEndpoints',
  'pairing.provisionRelay'
])

// A connection that could not even ask for these would read as an unpaired or too old host. An upload
// the pause cut off is given up, so it holds no place until it runs out.
const CONNECTION_METHODS: ReadonlySet<string> = new Set([
  'status.get',
  'runtime.clientCapabilities.update',
  'pairing.getEndpoints',
  'pairing.provisionRelay',
  'pairing.renewPhonePass',
  'agentSessionAttachment.uploadAbort'
])

/** Mobile checks unknown methods by name because older phones interpret forbidden as unsupported; other callers retain method_not_found. */
export function denyRpcMethodForCaller(
  scope: RpcCallerScope,
  methodName: string,
  permission: RpcMethodPermission | undefined,
  share: RpcMethodShare | undefined
): string | null {
  if (scope.kind === 'mobile') {
    if (!MOBILE_RPC_METHOD_ALLOWLIST.has(methodName)) {
      return `Method '${methodName}' is not available to mobile clients`
    }
    return scope.delegated && permission === 'pairing-admin'
      ? `Method '${methodName}' is not available to a phone connected through a paired desktop`
      : denyTeamPhoneCall(scope.teamDeviceIds, methodName, permission)
  }
  if (scope.kind === 'bot-share') {
    // The workspace tier admits by its one table; a chats-only teammate by each method's share rule.
    const shared = scope.workspaceTier
      ? teammateMethodClass(methodName) !== 'refused'
      : share !== undefined && share !== 'not-shared'
    if (scope.paused && !CONNECTION_METHODS.has(methodName)) {
      return BOT_TEAM_PAUSED_TEXT
    }
    const allowed = shared && (!scope.chatOnly || PHONE_CHAT_METHODS.has(methodName))
    return allowed && (!scope.member || memberMayCall(methodName))
      ? null
      : `Method '${methodName}' is not available to a shared agent's teammates`
  }
  const teamDenial =
    scope.kind === 'runtime-paired'
      ? denyTeamRpcCall(scope.teamDeviceIds, methodName, permission)
      : scope.teamBotHome
        ? denyTeamBotCall(scope.teamBotHome, methodName, permission)
        : scope.teamWorker !== undefined
          ? denyWorkerCall(methodName)
          : null
  if (teamDenial) {
    return teamDenial
  }
  if (scope.kind === 'owner' || permission === undefined) {
    return null
  }
  if (scope.relayCredentialSelf && RELAY_CREDENTIAL_SELF_METHODS.has(methodName)) {
    return null
  }
  return !RUNTIME_PAIRED_STANDARD.has(permission) &&
    !scope.grants.some((grant) => grant === permission)
    ? `Method '${methodName}' needs the '${permission}' permission, which this paired client was not granted when it paired.`
    : null
}
