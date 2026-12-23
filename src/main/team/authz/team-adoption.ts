// Orca Team: opening a conversation from a terminal as a chat hands it to everyone who has the project. So
// only its own person may, or anyone when it is the project's already. Only where people have accounts:
// elsewhere every conversation belongs to the server's one account.
import { lstat } from 'node:fs/promises'
import { resolve } from 'node:path'
import { folderAccountOf, readFolderAccounts } from '@orca/process-host/folder-accounts'
import { agentSessionRefusalError } from '../../../shared/agent-session/failures/agent-session-wire-refusals'
import { isPathInsideOrEqual } from '../../../shared/file-access/cross-platform-path'
import { readRolloutHeader } from '../../codex/history/cleanup/codex-rollout-history-base-header'
import { agentConversationCopyRefusal } from '../../native-chat/conversation-adoption/agent-conversation-copy-error'
import type { RpcCallerIdentity } from '../../runtime/rpc/callers/rpc-caller-identity'
import { areTeamAccountsEnabled } from '../accounts/account-launch'
import { activeChatMoves } from '../accounts/chat-moves'
import { currentTeamPerson, teamPersonForCaller } from '../attribution/team-attribution'
import { activeTeamDirectory, type TeamDirectory } from './team-directory'

const OTHERS_CONVERSATION =
  'This conversation belongs to someone else. Ask them to open it as a chat.'
const OTHER_PROJECT = 'This conversation was held in another project. Open it as a chat there.'

let accountsOf: ((userId: string) => readonly number[]) | null = null

/** Tells whose files count as a person's conversations. */
export function setConversationAccounts(next: typeof accountsOf): void {
  accountsOf = next
}

const directoryWithAccounts = (): TeamDirectory | null =>
  areTeamAccountsEnabled() ? activeTeamDirectory() : null

/** Whether `admitTeamAdoption` may refuse, so it must be asked before a terminal is closed. */
export const checksTeamAdoption = (): boolean => directoryWithAccounts() !== null

const refusals = new WeakSet<Error>()
export const isTeamAdoptionRefusal = (error: unknown): boolean =>
  error instanceof Error && refusals.has(error)

export async function admitTeamAdoption({
  agent,
  transcriptPath,
  workspaceCwd
}: {
  agent: string
  transcriptPath: string
  workspaceCwd: string
}): Promise<void> {
  const directory = directoryWithAccounts()
  if (!directory) {
    return
  }
  const folders = readFolderAccounts()
  const project = folders && folderAccountOf(workspaceCwd, folders)?.account
  const person = currentTeamPerson(directory)
  const { uid } = await lstat(transcriptPath)
  if (uid !== project && !(person && accountsOf?.(person.id).includes(uid))) {
    throw refused(OTHERS_CONVERSATION)
  }
  // Codex finds a conversation from any folder; Claude looks only below the one it starts in.
  if (agent === 'codex' && !(await wasHeldHere(transcriptPath, workspaceCwd))) {
    throw refused(OTHER_PROJECT, true)
  }
}

async function wasHeldHere(path: string, workspaceCwd: string): Promise<boolean> {
  const header = await readRolloutHeader(path)
  if (header.kind !== 'settled') {
    // The import says better what is wrong with the file.
    return true
  }
  return (
    !!header.cwd &&
    (isPathInsideOrEqual(workspaceCwd, resolve(header.cwd)) ||
      (await activeChatMoves()?.isSameProject(header.cwd, workspaceCwd)) === true)
  )
}

function refused(message: string, otherFolder = false): Error {
  const error = agentConversationCopyRefusal(
    'agent_session_identity_required',
    { reason: 'transcriptUnreadable', ...(otherFolder ? { otherFolder } : {}) },
    message
  )
  refusals.add(error)
  return error
}

/** A client may name the saved conversation of a chat that is on record. For a new one, a member could
 *  name anyone's. */
export function admitClientSuppliedChat(
  isOnRecord: boolean,
  caller: RpcCallerIdentity | undefined
): void {
  const directory = directoryWithAccounts()
  const person = directory && caller ? teamPersonForCaller(directory, caller) : undefined
  if (directory && !isOnRecord && person?.role !== 'owner') {
    throw agentSessionRefusalError('agent_session_identity_required', { reason: 'recordMissing' })
  }
}
