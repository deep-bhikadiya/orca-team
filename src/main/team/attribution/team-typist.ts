// Orca Team: names who wrote a prompt, from the account their device signed in with.
import {
  TEAM_TYPIST,
  type AgentJournalTypedBy
} from '../../../shared/agent-session/journal/agent-journal-typed-by'
import type { RpcCallerIdentity } from '../../runtime/rpc/callers/rpc-caller-identity'
import { activeTeamDirectory } from '../authz/team-directory'
import { teamPersonForCaller } from './team-attribution'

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
    ...(person ? { account: person.displayName, accountId: TEAM_TYPIST + person.id } : {})
  }
}
