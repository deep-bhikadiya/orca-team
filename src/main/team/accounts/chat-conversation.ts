// Orca Team: the conversation a chat's agent goes on with. The agent looks for it in the home of the
// account it runs under, but it can be in another: from before separate accounts, from a terminal the chat
// was opened from, or written by Orca itself when a chat is forked or rewound.
import { lstat, readdir } from 'node:fs/promises'
import { join, relative, resolve } from 'node:path'
import { isDefinitiveAbsence } from '../../../shared/errors/definitive-filesystem-absence'
import { errnoCodeOrUnknown } from '../../../shared/errors/errno-code'
import { isPathInsideOrEqual } from '../../../shared/file-access/cross-platform-path'
import type { AgentSessionRecord } from '../../../shared/agent-session/lifecycle/agent-session-record'
import { agentSessionProviderHandleChainHead } from '../../../shared/agent-session/lifecycle/provider-handles/agent-session-provider-handle'
import { claudeProjectBuckets } from '../../ai-vault/scanners/claude/claude-project-dir-encoding'
import { SERVER_HOME, TEAM_ACCOUNT_ENV } from './account-launch'
import { activeChatMoves, type ChatOwners } from './chat-moves'
import { codexChatFiles, type CodexFile } from './codex-chat-files'
import { readyTeamFolder } from './ready-folder'
import { handOverTranscript, lendTranscript } from './transcript-mirror'

type ChatRecord = Pick<
  AgentSessionRecord,
  'sessionId' | 'providerHandleChain' | 'rewind' | 'forkedFrom'
>

/** Relative to a home. */
type ConversationFiles = {
  /** The chat's own, which go on in the new home. */
  own: string[]
  /** Of conversations this one was forked from, by whose they are. They may still be in use there. */
  parents: { file: string; owner: number }[]
}

/** Readies the chat's folder, and moves the chat's conversation to the account whose agent is starting.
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
    await moveConversation(record, cwd, uid)
  } catch (error) {
    console.warn(`[team] could not move the conversation of chat ${record.sessionId}:`, error)
    // Without it the agent would have forgotten what the chat still shows.
    throw new Error(
      "This chat's saved conversation could not be moved to its project. Try again, or look at the server's log."
    )
  }
  return env
}

async function moveConversation(record: ChatRecord, cwd: string, uid: number): Promise<void> {
  const moves = activeChatMoves()
  if (record.providerHandleChain.length === 0 && !record.rewind?.providerFork) {
    await moves?.noteMoved(record.sessionId, uid, [])
    return
  }
  const owners = (await moves?.allowedOwners(record.sessionId, uid)) ?? {
    account: uid,
    earlier: []
  }
  const { own, parents } = await conversationFiles(record, cwd, owners)
  const from = [process.getuid?.() ?? uid, ...owners.earlier]
  // The newest comes last, so whoever finds that one in the new home finds all it needs.
  for (const { file, owner } of parents) {
    await lendTranscript(uid, file, owner)
  }
  for (const file of own) {
    await handOverTranscript(uid, file, from)
  }
  // A conversation that isn't found may only not be followed yet.
  if (own.length > 0) {
    const lent = parents.map(({ file }) => file)
    await moves?.noteMoved(record.sessionId, uid, lent)
  }
}

/** Only files of the accounts in `owners`: anyone may name another person's conversation when they start a
 *  chat from an earlier one, or save a file under a name that belongs to this chat. */
async function conversationFiles(
  record: ChatRecord,
  cwd: string,
  owners: ChatOwners
): Promise<ConversationFiles> {
  const chain = record.providerHandleChain
  const head = agentSessionProviderHandleChainHead(chain)?.handle
  const server = process.getuid?.() ?? owners.account
  const theirs = [owners.account, ...owners.earlier]
  const andServers = [...theirs, server]
  // The server's own files hold everybody's conversations from before separate accounts, so they count
  // only for what this chat held itself. A fork's copy, which Orca writes, is called adopted too.
  const ownersOf = (id: string): number[] =>
    record.forkedFrom !== undefined ||
    !chain.some(({ handle, origin }) => origin === 'adopted' && handle.nativeId === id)
      ? andServers
      : theirs
  if (head?.agent === 'codex') {
    const moves = activeChatMoves()
    // Once lent, the parent isn't the chat's by its owner, but its accounts can read their copy anyway.
    const lent = (await moves?.lentTo(theirs)) ?? new Set()
    const there = (await moves?.lentTo([owners.account])) ?? new Set()
    const own = ownersOf(head.nativeId)
    const files = await codexChatFiles(join(SERVER_HOME, '.codex/sessions'), head.nativeId, {
      isOwn: ({ owner }) => own.includes(owner),
      // An agent can write in its own file which conversation it was forked from, but not in the server's.
      isParent: ({ path, owner }, reader) =>
        (reader.owner === server ? andServers : theirs).includes(owner) || lent.has(inHome(path)),
      isHere: async (folder) =>
        folder === cwd ||
        ((await moves?.isSameProject(folder, cwd)) ?? isPathInsideOrEqual(cwd, resolve(folder))),
      isThere: ({ path, owner }) => owner === owners.account || there.has(inHome(path))
    })
    const named = ({ path, owner }: CodexFile) => ({ file: inHome(path), owner })
    return { own: files.own.map(({ path }) => inHome(path)), parents: files.parents.map(named) }
  }
  if (head && head.agent !== 'claude') {
    return { own: [], parents: [] }
  }
  const fork = record.rewind?.providerFork
  const source =
    fork &&
    !fork.materialized &&
    chain.some(({ handle }) => handle.nativeId === fork.sourceSessionId)
      ? fork.sourceSessionId
      : undefined
  const own: string[] = []
  for (const id of new Set([source, fork?.sessionId, head?.nativeId])) {
    if (id !== undefined && /^[\w-]+$/.test(id)) {
      own.push(...(await claudeFiles(id, cwd, ownersOf(id))))
    }
  }
  return { own, parents: [] }
}

/** The conversation, after those of the agents it started itself. */
async function claudeFiles(id: string, cwd: string, owners: readonly number[]): Promise<string[]> {
  const files: string[] = []
  for (const bucket of claudeProjectBuckets(cwd)) {
    const folder = join(SERVER_HOME, '.claude/projects', bucket)
    const below = await readdir(join(folder, id), { recursive: true, withFileTypes: true }).catch(
      absentAs([])
    )
    const paths = below
      .filter((entry) => entry.isFile() && entry.name.endsWith('.jsonl'))
      .map((entry) => join(entry.parentPath, entry.name))
    for (const path of [...paths, join(folder, `${id}.jsonl`)]) {
      const stat = await lstat(path).catch(absentAs(null))
      if (stat?.isFile() && owners.includes(stat.uid)) {
        files.push(inHome(path))
      }
    }
  }
  return files
}

const inHome = (path: string): string => relative(SERVER_HOME, path)

/** Only a file that isn't there may be left out; one that can't be read stops the move. A folder name can
 *  also be too long to exist: older versions of Claude did not shorten it. */
const absentAs =
  <T>(value: T) =>
  (error: unknown): T => {
    if (isDefinitiveAbsence(error) || errnoCodeOrUnknown(error) === 'ENAMETOOLONG') {
      return value
    }
    throw error
  }
