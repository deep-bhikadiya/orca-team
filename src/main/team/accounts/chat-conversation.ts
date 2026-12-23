// Orca Team: conversations the server wrote for a person's chat: those from before separate accounts, and
// the ones Orca copies when a chat is forked or rewound. The agent looks for them in the person's home.
import { open } from 'node:fs/promises'
import { join, relative } from 'node:path'
import type { AgentSessionRecord } from '../../../shared/agent-session/lifecycle/agent-session-record'
import { agentSessionProviderHandleChainHead } from '../../../shared/agent-session/lifecycle/provider-handles/agent-session-provider-handle'
import { encodeClaudeProjectPaths } from '../../ai-vault/scanners/claude/claude-project-dir-encoding'
import { resolveSessionFilePath } from '../../native-chat/session-file-resolver'
import { SERVER_HOME, TEAM_ACCOUNT_ENV } from './account-launch'
import { readyTeamFolder } from './ready-folder'
import { handOverTranscript } from './transcript-mirror'

type ChatRecord = Pick<AgentSessionRecord, 'providerHandleChain' | 'rewind' | 'forkedFrom'>

/** Readies the chat's folder, and gives the person whose agent is starting its conversation, if the
 *  server still has it.
 *  Returns the environment the agent starts with, unchanged. */
export async function handOverChatConversation(
  record: ChatRecord,
  cwd: string,
  env: Record<string, string>
): Promise<Record<string, string>> {
  const uid = Number(env[TEAM_ACCOUNT_ENV])
  if (!uid) {
    return env
  }
  await readyTeamFolder(cwd)
  try {
    for (const file of await conversationFiles(record, cwd)) {
      await handOverTranscript(uid, file)
    }
  } catch (error) {
    console.warn('[team] could not hand over a conversation:', error)
  }
  return env
}

/** Relative to a home. Only conversations this chat held itself, in its own folder: anyone may name
 *  another person's when they start a chat from an earlier conversation. */
export async function conversationFiles(
  record: ChatRecord,
  cwd: string,
  home = SERVER_HOME
): Promise<string[]> {
  const chain = record.providerHandleChain
  const head = agentSessionProviderHandleChainHead(chain)?.handle
  const isHeldHere = (id: string | undefined): boolean =>
    chain.some(({ handle }) => handle.nativeId === id) &&
    // A fork's own copy, which Orca writes, counts as adopted too.
    (record.forkedFrom !== undefined ||
      !chain.some(({ handle, origin }) => origin === 'adopted' && handle.nativeId === id))
  if (head && !isHeldHere(head.nativeId)) {
    return []
  }
  if (head?.agent === 'codex') {
    const path = await resolveSessionFilePath('codex', head.nativeId, {
      codexSessionsDirs: [join(home, '.codex', 'sessions')]
    })
    return path && (await codexFolderOf(path)) === cwd ? [relative(home, path)] : []
  }
  if (head && head.agent !== 'claude') {
    return []
  }
  const fork = record.rewind?.providerFork
  const source = fork && !fork.materialized && isHeldHere(fork.sourceSessionId)
  const ids = [head?.nativeId, fork?.sessionId, source ? fork.sourceSessionId : undefined].filter(
    (id) => id !== undefined && /^[\w-]+$/.test(id)
  )
  return encodeClaudeProjectPaths(cwd).flatMap((folder) =>
    [...new Set(ids)].map((id) => join('.claude', 'projects', folder, `${id}.jsonl`))
  )
}

/** Codex notes the folder on the first line. */
async function codexFolderOf(path: string): Promise<unknown> {
  const file = await open(path)
  try {
    for await (const line of file.readLines()) {
      return JSON.parse(line).payload?.cwd
    }
  } finally {
    await file.close()
  }
  return undefined
}
