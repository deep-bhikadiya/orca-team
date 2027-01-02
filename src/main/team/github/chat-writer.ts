// Orca Team: who wrote the last message a chat's agent got. GitHub acts as that person, so only what is
// handed to the agent counts, and an approval alone changes nobody.
import {
  TEAM_TYPIST,
  type AgentJournalTypedBy
} from '../../../shared/agent-session/journal/agent-journal-typed-by'
import type { AgentJournalMessageItem } from '../../../shared/agent-session/journal/agent-session-journal-types'
import type { AgentSessionPromptResponse } from '../../../shared/agent-session/requests/prompts/agent-session-question-answer'
import {
  agentSessionFailureFact,
  providerDiagnostic
} from '../../../shared/agent-session/failures/agent-session-failure'
import { agentSessionFailureWords } from '../../../shared/agent-session/failures/agent-session-failure-words'
import { messageWords } from '../../../shared/agent-session/lifecycle/stopping/agent-session-stopped-history'
import { NATIVE_CHAT_USAGE_LIMIT_CONTINUE_MESSAGE } from '../../../shared/native-chat/transcript/continuation/native-chat-usage-limit-cut'
import { StructuredAgentSessionInputNotAdmitted } from '../../native-chat/agent-session-wire/delivery/structured-agent-session-input-admission'
import { areTeamAccountsEnabled } from '../accounts/account-launch'
import { teamPersonWriting } from '../attribution/team-attribution'
import { BOT_STOPPED } from '../bots/team-bot-people'
import {
  activeTeamDirectory,
  loadedTeamDirectory,
  type TeamDirectory,
  type TeamDirectoryUser
} from '../authz/team-directory'
import type { TeamChatWriter } from '../store/team-store-chat-writers'

type ChatWriterServer = {
  save: (writer: TeamChatWriter) => Promise<void>
  /** Undefined for a chat outside every project. */
  projectOf: (sessionId: string) => string | undefined
}

/** Keeps the writer before it until the agent has the words, to go back to if it refuses them. */
type WriterNote = { userId: string | null; before?: WriterNote; refused?: true }

/** Call once it is known whether the words reached the agent. If not, the writer before them is back. */
type SettleWriter = (reached: boolean) => Promise<void>

let server: ChatWriterServer | null = null
const writers = new Map<string, WriterNote>()
const nothingNoted: SettleWriter = async () => {}

export function setChatWriterServer(next: ChatWriterServer | null): void {
  server = next
  writers.clear()
}

/** Takes the saved writers. One noted since they were read is newer and stays. */
export function restoreChatWriters(rows: readonly TeamChatWriter[]): void {
  for (const { sessionId, userId } of rows) {
    if (!writers.has(sessionId)) {
      writers.set(sessionId, { userId })
    }
  }
}

/** The person GitHub acts as in a chat, or null for nobody. Before its first message, who started it. */
export function chatWriter(sessionId: string): string | null {
  const noted = writers.get(sessionId)
  return noted ? noted.userId : (activeTeamDirectory()?.terminalOwner(sessionId)?.id ?? null)
}

/** Hands a message to the agent as its writer's. The writer has to be known before the agent acts on it,
 *  so one the agent refuses is undone afterwards; one it may have got still counts. */
export async function dispatchAsWriter<T extends { state: string }>(
  sessionId: string,
  message: AgentJournalMessageItem,
  dispatch: () => Promise<T>
): Promise<T> {
  const settle = await noteChatWriter(sessionId, message)
  try {
    const outcome = await dispatch()
    await settle(outcome.state !== 'rejected')
    return outcome
  } catch (error) {
    await settle(!(error instanceof StructuredAgentSessionInputNotAdmitted))
    throw error
  }
}

/** Refuses a message whose writer may no longer use the chat, and any to a bot that has stopped. */
export async function noteChatWriter(
  sessionId: string,
  message: AgentJournalMessageItem
): Promise<SettleWriter> {
  // Queued messages go out as the server starts, to agents that outlived it, before it knows its team.
  const team = await loadedTeamDirectory()
  const botPerson = botAtWork(team, sessionId)
  const directory = directoryWithAccounts()
  if (!directory || isOrcasContinue(message)) {
    return nothingNoted
  }
  const person = botPerson
    ? botWriter(directory, botPerson, message)
    : stampedPerson(directory, message.typedBy)
  if (person && !mayUseChat(directory, person, sessionId)) {
    throw notAdmitted('providerRejected', 'the person who wrote it can no longer use this project')
  }
  try {
    return await setWriter(sessionId, person?.id ?? null)
  } catch (error) {
    console.warn('[team] could not save who wrote a message:', error)
    throw notAdmitted('hostFault')
  }
}

/** Words typed with an answer or a decline count as a message; a plain choice or approval doesn't.
 *  Always return `nothingNoted` here to stop typed words from counting. */
export async function noteAnswerWords(
  sessionId: string,
  response: AgentSessionPromptResponse
): Promise<SettleWriter> {
  const typed =
    response.kind === 'option'
      ? response.feedback?.trim()
      : response.answers.some(({ other }) => other?.trim())
  return typed ? noteCallerWrote(sessionId) : nothingNoted
}

/** For words that reach the agent without being a message: whoever makes the running call wrote them. */
export async function noteCallerWrote(sessionId: string): Promise<SettleWriter> {
  const botPerson = botAtWork(activeTeamDirectory(), sessionId)
  const directory = directoryWithAccounts()
  if (!directory) {
    return nothingNoted
  }
  const person = teamPersonWriting(directory)?.id ?? null
  // An admin's answer to someone else's bot lends it no more than their message does.
  return setWriter(sessionId, botPerson && botPerson.id !== person ? null : person)
}

/** The person whose bot has this chat, if one has. Refuses what is for a bot that has stopped. */
function botAtWork(team: TeamDirectory | null, sessionId: string): TeamDirectoryUser | undefined {
  const person = team?.personOfBotChat(sessionId)
  if (person && person.status !== 'active') {
    throw notAdmitted('providerRejected', BOT_STOPPED)
  }
  return person
}

/** Without accounts GitHub follows nobody, and the writer is kept only for the limits on AI models. */
export function keepChatWriter(sessionId: string, userId: string | null): void {
  if (!server || areTeamAccountsEnabled() || writers.get(sessionId)?.userId === userId) {
    return
  }
  writers.set(sessionId, { userId })
  void server
    .save({ sessionId, userId })
    .catch((error: unknown) => console.warn('[team] could not save who wrote a message:', error))
}

/** GitHub follows the writer only where chats have accounts of their own. */
const directoryWithAccounts = (): TeamDirectory | null =>
  areTeamAccountsEnabled() ? activeTeamDirectory() : null

/** Orca telling the agent to go on, after a restart or a usage limit, adds nobody's words. */
function isOrcasContinue(message: AgentJournalMessageItem): boolean {
  return (
    message.origin === 'restart-continuation' ||
    (!message.typedBy &&
      !message.from &&
      messageWords(message) === NATIVE_CHAT_USAGE_LIMIT_CONTINUE_MESSAGE)
  )
}

/** Only stamps the server made itself name a person; an agent's or an unsigned message is nobody's. */
export function stampedPerson(
  directory: TeamDirectory,
  typedBy: AgentJournalTypedBy | undefined
): TeamDirectoryUser | undefined {
  if (typedBy?.by === 'host') {
    return directory.owner()
  }
  return typedBy?.by === 'device' && typedBy.accountId?.startsWith(TEAM_TYPIST)
    ? directory.user(typedBy.accountId.slice(TEAM_TYPIST.length))
    : undefined
}

/** A bot's GitHub is its person's, for what they wrote and for its automations. An admin who writes to it lends it
 *  nothing: the bot is not theirs. */
function botWriter(
  directory: TeamDirectory,
  person: TeamDirectoryUser,
  message: AgentJournalMessageItem
): TeamDirectoryUser | undefined {
  const isTheirs =
    message.origin === 'automation-run' ||
    stampedPerson(directory, message.typedBy)?.id === person.id
  return isTheirs ? person : undefined
}

function mayUseChat(
  directory: TeamDirectory,
  person: TeamDirectoryUser,
  sessionId: string
): boolean {
  const project = server?.projectOf(sessionId)
  return project === undefined
    ? person.status === 'active'
    : directory.activeUserIdsFor(project).includes(person.id)
}

async function setWriter(sessionId: string, userId: string | null): Promise<SettleWriter> {
  if (!server) {
    throw new Error('Who writes in chats is not being saved yet.')
  }
  // Noted before the save, so of two messages at once the later one stays.
  const note: WriterNote = {
    userId,
    before: writers.get(sessionId) ?? { userId: chatWriter(sessionId) }
  }
  writers.set(sessionId, note)
  try {
    await server.save({ sessionId, userId })
  } catch (error) {
    await undoWriter(sessionId, note)
    throw error
  }
  return async (reached) => {
    if (reached) {
      delete note.before
    } else {
      await undoWriter(sessionId, note)
    }
  }
}

async function undoWriter(sessionId: string, note: WriterNote): Promise<void> {
  note.refused = true
  // A newer message stays. If that one is refused too, it goes back past this one.
  if (writers.get(sessionId) !== note) {
    return
  }
  let last = note
  while (last.refused && last.before) {
    last = last.before
  }
  writers.set(sessionId, last)
  try {
    await server?.save({ sessionId, userId: last.userId })
  } catch (error) {
    console.warn('[team] could not save who wrote before a refused message:', error)
  }
}

function notAdmitted(
  kind: 'providerRejected' | 'hostFault',
  why = ''
): StructuredAgentSessionInputNotAdmitted {
  const detail = providerDiagnostic(why, 'person')
  return new StructuredAgentSessionInputNotAdmitted({
    state: 'rejected',
    ...agentSessionFailureWords(
      agentSessionFailureFact(kind, { neverReachedAgent: true, ...(detail ? { detail } : {}) }),
      { surface: 'rejection' }
    )
  })
}
