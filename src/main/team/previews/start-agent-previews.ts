// Orca Team: lets agents and people open previews with the `orca-preview` command, and tells agents about it.
import { readFile } from 'node:fs/promises'
import type { IncomingMessage, ServerResponse } from 'node:http'
import { realPath } from '@orca/process-host/folder-accounts'
import { getStructuredAgentSessionHost } from '../../native-chat/agent-session-wire/host/structured-agent-session-registry'
import { chatAround } from '../accounts/own-chats'
import type { TeamAccounts } from '../accounts/team-accounts'
import { setCodexNotes } from '../attribution/prompt-writers'
import type { TeamDirectory } from '../authz/team-directory'
import { projectOfChat } from '../authz/team-named-projects'
import { chatWriter } from '../github/chat-writer'
import { accountOfConnection } from '../github/connection-account'
import { createAgentPreviews } from './agent-previews'
import { KeptApps } from './kept-apps'
import type { TeamPreviews } from './team-previews'

/** Claude reads the same text by itself, from a file that the Docker image puts where it looks. */
const AGENT_NOTES = '/usr/local/lib/orca-team/agent-notes.md'

export function startAgentPreviews({
  previews,
  directory,
  accounts
}: {
  previews: TeamPreviews | undefined
  directory: TeamDirectory
  accounts: TeamAccounts | undefined
}): (request: IncomingMessage, response: ServerResponse) => boolean {
  if (!previews || !accounts) {
    return createAgentPreviews(null)
  }
  readFile(AGENT_NOTES, 'utf8').then(setCodexNotes, (error: unknown) =>
    console.warn('[team] Codex chats will not know about previews:', error)
  )
  return createAgentPreviews({
    previews,
    apps: new KeptApps(),
    accountOfConnection,
    directory,
    accounts,
    projectAround: async (folder) => {
      const open = await accounts.folders.openAround(folder)
      return open && (chatAround(realPath(folder)) ?? open.project)
    },
    projectOfChat,
    isAgentRunning: (sessionId) =>
      getStructuredAgentSessionHost()?.reads.agentRunning(sessionId) === true,
    writerOf: chatWriter
  })
}
