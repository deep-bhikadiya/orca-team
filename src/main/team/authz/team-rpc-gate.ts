// Orca Team: the role check every paired-device RPC passes before Orca's own per-method check.
import { teamAccessEndedMessage } from '../../../shared/team/team-access'
import type { RpcMethodPermission } from '../../runtime/rpc/callers/rpc-method-permission'
import { areTeamAccountsEnabled } from '../accounts/given-files'
import { activeTeamDirectory } from './team-directory'
import { changesSharedSetup } from './team-shared-setup'

/** Members work in projects, terminals and agents, and manage only their own device credential. */
const MEMBER_PERMISSIONS: ReadonlySet<RpcMethodPermission> = new Set(['workspace', 'device-self'])

export const STILL_LOADING = 'The team server is still loading its members. Try again in a moment.'

/** Apps take 'forbidden' as final and stop asking. This one passes, and installed versions ask again after its code. */
export const teamRefusalCode = (refusal: string): 'forbidden' | 'runtime_unavailable' =>
  refusal === STILL_LOADING ? 'runtime_unavailable' : 'forbidden'

/** Returns a refusal for a team member's call, or null to let Orca's usual checks decide. */
export function denyTeamRpcCall(
  deviceIds: readonly (string | undefined)[] | undefined,
  methodName: string,
  permission: RpcMethodPermission | undefined
): string | null {
  const directory = activeTeamDirectory()
  if (!directory || !deviceIds) {
    return null
  }
  const principal = directory.principalFor(deviceIds)
  if (principal.kind === 'owner-pairing') {
    return null
  }
  if (principal.kind === 'unknown') {
    return STILL_LOADING
  }
  if (principal.status !== 'active') {
    return teamAccessEndedMessage(principal.status)
  }
  if (
    principal.role === 'member' &&
    ((permission !== undefined && !MEMBER_PERMISSIONS.has(permission)) ||
      changesSharedSetup(methodName))
  ) {
    return `Only team admins can do this (${methodName}).`
  }
  return null
}

/** `orca` in a bot's chat speaks for that bot in the apps an admin connected it to. */
const BOTS_OWN_CALLS =
  /^(?:connector\.|google\.(?:gmail|calendar|contacts|drive|docs|sheets|readDownload)\b)/

/** Where chats have accounts of their own, what a bot works with. The rest could open or change something that runs
 *  under its person's account, and a bot does what others wrote in what it reads. */
const BESIDE_ACCOUNTS =
  /^(?:(?:bots|orchestration|automation|webhooks|connector|google|worktree|repo|project|projectGroup|projectHostSetup|folderWorkspace|agent|skills|github|gitlab|linear|jira|artifacts|status|preflight)\.|(?:settings\.get|accounts\.list|agentSession\.modelCatalog)$)/

/** The same for `orca` in a bot's chat, which acts for the bot's person. */
export function denyTeamBotCall(
  botHome: string,
  methodName: string,
  permission: RpcMethodPermission | undefined
): string | null {
  const person = activeTeamDirectory()?.botPerson(botHome)
  if (!person) {
    return null
  }
  if (person.status !== 'active') {
    return teamAccessEndedMessage(person.status)
  }
  const isWalled = areTeamAccountsEnabled()
  if (isWalled && !BESIDE_ACCOUNTS.test(methodName)) {
    return `A bot can't do this on this server (${methodName}).`
  }
  if (person.role !== 'member' && !isWalled) {
    return null
  }
  return /^(?:team|pairing)\./.test(methodName) ||
    (permission !== undefined && !MEMBER_PERMISSIONS.has(permission)) ||
    (changesSharedSetup(methodName) && !BOTS_OWN_CALLS.test(methodName))
    ? `Only team admins can do this (${methodName}).`
    : null
}

/** What `orca` can do in a chat in a project: see team-worker-reports.ts. */
const REPORTS: ReadonlySet<string> = new Set([
  'orchestration.ask',
  'orchestration.check',
  'orchestration.reply',
  'orchestration.send',
  'orchestration.taskUpdate'
])

export function denyWorkerCall(method: string): string | null {
  return REPORTS.has(method) || method === 'status.get'
    ? null
    : `On this server, a chat in a project can only report to whoever gave it work (${method}).`
}
