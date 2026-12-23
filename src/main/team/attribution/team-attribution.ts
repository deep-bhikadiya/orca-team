// Orca Team: terminals and agents started for a person carry who they are, so git commits, `gh` and
// audit entries name that person instead of the server's account.
import { AsyncLocalStorage } from 'node:async_hooks'
import {
  getActiveRpcAgentSessionId,
  getActiveRpcCaller,
  getActiveRpcTerminalHandle
} from '../../runtime/rpc/callers/active-call'
import {
  isAgentRpcCaller,
  type RpcCallerIdentity
} from '../../runtime/rpc/callers/rpc-caller-identity'
import { areTeamAccountsEnabled } from '../accounts/account-launch'
import { openChatFolder } from '../accounts/chat-folder'
import {
  activeTeamDirectory,
  type TeamDirectory,
  type TeamDirectoryUser
} from '../authz/team-directory'

export function teamPersonForCaller(
  directory: TeamDirectory,
  caller: RpcCallerIdentity | undefined
): TeamDirectoryUser | undefined {
  if (caller?.kind !== 'paired-device') {
    // This host's own windows and CLI belong to the owner.
    return directory.owner()
  }
  const principal = directory.principalForDevice(caller.deviceId)
  if (principal.kind === 'owner-pairing') {
    return directory.owner()
  }
  return principal.kind === 'member' && principal.status === 'active'
    ? directory.user(principal.userId)
    : undefined
}

export function teamAttributionEnv(person: TeamDirectoryUser): Record<string, string> {
  const name = person.gitName?.trim() || person.displayName
  const email = person.gitEmail?.trim() || person.email
  return {
    ORCA_TEAM_USER_ID: person.id,
    ORCA_TEAM_USER_EMAIL: person.email,
    ORCA_TEAM_USER_NAME: person.displayName,
    GIT_AUTHOR_NAME: name,
    GIT_AUTHOR_EMAIL: email,
    GIT_COMMITTER_NAME: name,
    GIT_COMMITTER_EMAIL: email
  }
}

const acting = new AsyncLocalStorage<{ userId?: string; automation?: true }>()

/** Runs work nobody is calling for right now, such as a scheduled run, as the person it belongs to. */
export function runAsTeamPerson<T>(userId: string, run: () => T): T {
  return acting.run({ userId }, run)
}

/** The same for an automation. One without a person still counts as whoever pressed Run, except for
 *  what it writes. */
export function runAsAutomation<T>(userId: string | undefined, run: () => T): T {
  return acting.run({ ...(userId ? { userId } : {}), automation: true }, run)
}

/** Whether an automation is doing this work, with or without a person. */
export const isAutomationActing = (): boolean => acting.getStore()?.automation === true

/** The person this code runs for. With people's own accounts on, work with no caller has nobody. */
export function currentTeamPerson(directory: TeamDirectory): TeamDirectoryUser | undefined {
  const actor = acting.getStore()?.userId
  if (actor !== undefined) {
    return activeUser(directory, actor)
  }
  const caller = getActiveRpcCaller()
  // An `orca` command counts as the person whose terminal or chat it ran in.
  const from = getActiveRpcAgentSessionId() ?? getActiveRpcTerminalHandle()
  const starter = from ? directory.terminalOwner(from) : undefined
  if (starter) {
    return activeUser(directory, starter.id)
  }
  return !caller && areTeamAccountsEnabled() ? undefined : teamPersonForCaller(directory, caller)
}

/** Whose words the running call carries. A chat takes messages from several people, so what its agent
 *  writes is nobody's. An `orca` command is its terminal's person's: any agent can run one that doesn't
 *  say where it runs, so that is never taken for the owner. */
export function teamPersonWriting(directory: TeamDirectory): TeamDirectoryUser | undefined {
  if (!hasPersonActing() && getActiveRpcAgentSessionId() !== undefined) {
    return undefined
  }
  if (hasPersonActing() || getActiveRpcCaller()?.kind !== 'local-cli') {
    return currentTeamPerson(directory)
  }
  const terminal = getActiveRpcTerminalHandle()
  const person = terminal ? directory.terminalOwner(terminal) : undefined
  return person && activeUser(directory, person.id)
}

/** Whether a program sends this, such as `orca` in a terminal, and not a person or an automation. */
export const isProgramWriting = (): boolean =>
  acting.getStore() === undefined && isAgentRpcCaller(getActiveRpcCaller())

function activeUser(directory: TeamDirectory, userId: string): TeamDirectoryUser | undefined {
  const user = directory.user(userId)
  return user?.status === 'active' ? user : undefined
}

let extraEnvFor: ((person: TeamDirectoryUser) => Record<string, string> | null) | null = null

/** Team mode adds each person's own GitHub environment (token, or a refusal) to their sessions. */
export function setTeamSessionEnv(
  next: ((person: TeamDirectoryUser) => Record<string, string> | null) | null
): void {
  extraEnvFor = next
}

/** What a program running for this person needs to act as them. */
export function teamPersonEnv(person: TeamDirectoryUser): Record<string, string> {
  return { ...extraEnvFor?.(person), ...teamAttributionEnv(person) }
}

let recordStart: ((person: TeamDirectoryUser, handle: string | undefined) => void) | null = null

/** Team mode records each terminal or agent start in the audit log. */
export function setTeamStartRecorder(
  next: ((person: TeamDirectoryUser, handle: string | undefined) => void) | null
): void {
  recordStart = next
}

/** Spawn arguments with the calling person's identity added last, so a client cannot claim another's. */
export function withTeamAttribution<
  T extends { env?: Record<string, string>; preAllocatedHandle?: string }
>(args: T): T {
  const directory = activeTeamDirectory()
  if (!directory) {
    return args
  }
  const person = currentTeamPerson(directory)
  if (!person) {
    refuseWithoutPerson()
    return args
  }
  recordStart?.(person, args.preAllocatedHandle)
  return {
    ...args,
    env: { ...args.env, ...teamPersonEnv(person) }
  }
}

/** Notes who started a chat as it is made, so nobody sees it as nobody's until its first message. */
export function noteTeamChatStarter(sessionId: string): void {
  const directory = activeTeamDirectory()
  const person =
    directory && !directory.terminalOwner(sessionId) && isSomeoneActing()
      ? currentTeamPerson(directory)
      : undefined
  if (person) {
    recordStart?.(person, sessionId)
  }
}

/** Whether this work belongs to a person set for it, whoever is calling. */
export const hasPersonActing = (): boolean => acting.getStore()?.userId !== undefined

export const isSomeoneActing = (): boolean =>
  hasPersonActing() || getActiveRpcCaller() !== undefined

function refuseWithoutPerson(): void {
  if (areTeamAccountsEnabled()) {
    throw new Error('Only a signed-in person can start this here.')
  }
}

/** What a chat's agent needs to act as the person who started the chat, whoever wakes it later. */
export async function teamChatEnv(sessionId: string): Promise<Record<string, string>> {
  const directory = activeTeamDirectory()
  if (!directory) {
    return {}
  }
  const starter = directory.terminalOwner(sessionId)
  const known = starter ? activeUser(directory, starter.id) : undefined
  // A new chat belongs to whoever is starting it. One whose starter lost access starts for nobody.
  const person = known ?? (!starter && isSomeoneActing() ? currentTeamPerson(directory) : undefined)
  if (!person) {
    refuseWithoutPerson()
    return {}
  }
  if (!starter) {
    recordStart?.(person, sessionId)
  }
  const env = teamPersonEnv(person)
  await openChatFolder(sessionId, env)
  return env
}
