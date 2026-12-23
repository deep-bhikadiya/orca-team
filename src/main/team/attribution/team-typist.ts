// Orca Team: names who wrote a prompt, from the account their device signed in with.
import {
  TEAM_TYPIST,
  type AgentJournalTypedBy
} from '../../../shared/agent-session/journal/agent-journal-typed-by'
import type { AgentJournalMessageItem } from '../../../shared/agent-session/journal/agent-session-journal-types'
import type { RpcCallerIdentity } from '../../runtime/rpc/callers/rpc-caller-identity'
import { areTeamAccountsEnabled } from '../accounts/account-launch'
import { activeTeamDirectory, type TeamDirectoryUser } from '../authz/team-directory'
import {
  isAutomationActing,
  isProgramWriting,
  hasPersonActing,
  isSomeoneActing,
  teamPersonForCaller,
  teamPersonWriting
} from './team-attribution'

/** Stands for the device on a prompt that an automation sent, with its person's id if it has one. */
export const TEAM_AUTOMATION = 'team-automation:'
/** The same for one that a program sent, such as `orca` in a person's terminal. */
export const TEAM_PROGRAM = 'team-program:'

/** Never the name the device claims: anyone could claim another person's. */
export function withTeamTypist(
  typedBy: AgentJournalTypedBy | undefined,
  caller: RpcCallerIdentity | undefined
): AgentJournalTypedBy | undefined {
  const directory = activeTeamDirectory()
  if (!directory || typedBy?.by !== 'device') {
    return typedBy
  }
  const person = teamPersonForCaller(directory, caller)
  return {
    by: 'device',
    deviceId: typedBy.deviceId,
    ...(person ? accountOf(person) : {})
  }
}

const accountOf = (person: TeamDirectoryUser) => ({
  account: person.displayName,
  accountId: TEAM_TYPIST + person.id
})

/** A message Orca itself writes for a person (an automation's prompt, `orca agent send`, a new chat's
 *  first message), stamped as theirs. One that already says where it comes from stays as it is. */
export function withActingTypist<T extends AgentJournalMessageItem>(body: T): T {
  // Without accounts of their own, work nobody asked for would count as the owner's.
  const automation = isAutomationActing()
  const stamps = areTeamAccountsEnabled() || automation || isSomeoneActing()
  const directory = stamps ? activeTeamDirectory() : null
  if (!directory || body.typedBy || body.from || body.origin || body.memorySource) {
    return body
  }
  // One that nobody owns is not the words of whoever pressed Run.
  if (automation && !hasPersonActing()) {
    return { ...body, typedBy: { by: 'device', deviceId: TEAM_AUTOMATION } }
  }
  const person = teamPersonWriting(directory)
  const sender = automation ? TEAM_AUTOMATION : isProgramWriting() ? TEAM_PROGRAM : TEAM_TYPIST
  // No device typed it, so the person stands in its place.
  return person
    ? {
        ...body,
        typedBy: {
          by: 'device',
          deviceId: sender + person.id,
          ...accountOf(person)
        }
      }
    : body
}
