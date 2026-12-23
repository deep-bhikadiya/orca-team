// Orca Team: a chat's conversation is in its project's home, which no person can open. Whoever goes on with
// it in a terminal gets a copy in their own home; the chat keeps the conversation itself.
import { lstat } from 'node:fs/promises'
import { basename, dirname, join } from 'node:path'
import { agentSessionProviderHandleChainHead } from '../../../shared/agent-session/lifecycle/provider-handles/agent-session-provider-handle'
import { parseCodexRolloutThreadId } from '../../codex/history/rollouts/codex-rollout-thread-id'
import { currentTeamPerson, teamPersonEnv } from '../attribution/team-attribution'
import { activeTeamDirectory, type TeamDirectoryUser } from '../authz/team-directory'
import { projectOfAccount } from '../github/go-between-config'
import { SERVER_HOME, TEAM_ACCOUNT_ENV, areTeamAccountsEnabled } from './account-launch'
import {
  claudeConversation,
  conversationFiles,
  named,
  readyChatConversation,
  type ChatRecord,
  type ConversationFile
} from './chat-conversation'
import { activeChatMoves } from './chat-moves'
import { codexChatFiles } from './codex-chat-files'
import { chatProjectAccount } from './project-chats'
import { copyForTerminal } from './transcript-mirror'

/** Before the calling person's terminal goes on with a chat. */
export async function lendChatConversation(record: ChatRecord, cwd: string): Promise<void> {
  const caller = callingPerson()
  const agent = agentSessionProviderHandleChainHead(record.providerHandleChain)?.handle.agent
  if (!caller || (agent !== 'claude' && agent !== 'codex')) {
    return
  }
  // One from before chats had their project's account may still be in its starter's home.
  await readyChatConversation(record, cwd)
  const account = await chatProjectAccount(record.sessionId)
  const owners = await activeChatMoves()?.allowedOwners(record.sessionId, account)
  const { own, parents } = await conversationFiles(
    record,
    cwd,
    owners ?? { account, earlier: [] },
    caller.uid
  )
  if (own.length === 0) {
    throw new Error('This chat has no saved conversation to copy.')
  }
  await lend(caller.uid, [...parents, ...own], account)
}

/** The same by the conversation's file, as the session history names it. Only for a project's: what
 *  another person did in a terminal of theirs stays theirs. */
export async function lendConversationFile(agent: string, path: string): Promise<void> {
  if (!areTeamAccountsEnabled()) {
    return
  }
  const owner = (await lstat(path).catch(() => null))?.uid
  const project = owner === undefined ? undefined : projectOfAccount(owner)
  const caller = project === undefined ? undefined : callingPerson()
  if (
    owner === undefined ||
    project === undefined ||
    !caller ||
    activeTeamDirectory()?.activeUserIdsFor(project).includes(caller.person.id) !== true
  ) {
    return
  }
  if (agent === 'claude') {
    const id = basename(path, '.jsonl')
    await lend(caller.uid, await claudeConversation(dirname(path), id, [owner]), owner)
  } else if (agent === 'codex') {
    const thread = parseCodexRolloutThreadId(path)?.threadId
    const lent = (await activeChatMoves()?.lentTo([owner])) ?? new Set()
    const { own, parents } = thread
      ? await codexChatFiles(join(SERVER_HOME, '.codex/sessions'), thread, {
          isOwn: (file) => file.owner === owner,
          isParent: (file) => file.owner === owner || lent.has(named(file).file),
          isHere: async () => true,
          isThere: (file) => file.owner === caller.uid
        })
      : { own: [], parents: [] }
    await lend(caller.uid, [...parents, ...own].map(named), owner)
  }
}

async function lend(
  uid: number,
  files: readonly ConversationFile[],
  project: number
): Promise<void> {
  for (const { file, owner } of files) {
    if (owner !== uid) {
      await copyForTerminal(uid, file, project)
    }
  }
}

/** Undefined where people have no accounts of their own, and nothing has to be copied. */
function callingPerson(): { person: TeamDirectoryUser; uid: number } | undefined {
  const directory = activeTeamDirectory()
  if (!directory || !areTeamAccountsEnabled()) {
    return undefined
  }
  const person = currentTeamPerson(directory)
  const uid = Number(person && teamPersonEnv(person)[TEAM_ACCOUNT_ENV])
  if (!person || !uid) {
    throw new Error('Only a signed-in person can go on with a chat in a terminal.')
  }
  return { person, uid }
}
