// Orca Team: terminals and agents started for a person carry who they are, so git commits, `gh` and
// audit entries name that person instead of the server's account.
import { getActiveRpcCaller } from '../../runtime/rpc/callers/active-call'
import type { RpcCallerIdentity } from '../../runtime/rpc/callers/rpc-caller-identity'
import { areTeamAccountsEnabled } from '../accounts/account-launch'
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
  const person = teamPersonForCaller(directory, getActiveRpcCaller())
  if (!person) {
    if (areTeamAccountsEnabled()) {
      throw new Error('Only a signed-in person can start this here.')
    }
    return args
  }
  recordStart?.(person, args.preAllocatedHandle)
  return {
    ...args,
    env: { ...args.env, ...teamPersonEnv(person) }
  }
}
