// Orca Team: whether the limits on models and effort levels count for whoever is behind a call or a message.
// They count for members, and for work that no active owner or admin can be found behind.
import {
  TEAM_TYPIST,
  type AgentJournalTypedBy
} from '#shared/agent-session/journal/agent-journal-typed-by'
import type { AgentJournalMessageItem } from '#shared/agent-session/journal/agent-session-journal-types'
import {
  getActiveRpcAgentSessionId,
  getActiveRpcCaller,
  getActiveRpcTerminalHandle
} from '../../runtime/rpc/callers/active-call'
import { areTeamAccountsEnabled } from '../accounts/account-launch'
import {
  botActing,
  currentTeamPerson,
  hasPersonActing,
  isAutomationActing,
  teamPersonForCaller
} from '../attribution/team-attribution'
import { automationPerson } from '../attribution/team-automations'
import { TEAM_AUTOMATION } from '../attribution/team-typist'
import { chatWriter, keepChatWriter, stampedPerson } from '../github/chat-writer'
import {
  activeTeamDirectory,
  type TeamDirectory,
  type TeamDirectoryUser
} from '../authz/team-directory'

const isLimited = (person: TeamDirectoryUser | undefined): boolean =>
  !person || person.status !== 'active' || person.role === 'member'

/** Whether those who wrote last in each chat are limited. Messages that nobody wrote count as theirs. */
const lastWriters = new Map<string, boolean>()

export function noteLimitedWriter(
  sessionId: string,
  limited: boolean,
  person?: TeamDirectoryUser
): void {
  lastWriters.set(sessionId, limited)
  // Several people can have written it, and then the limited one counts.
  const named = person && isLimited(person) === limited
  // Someone unlimited without a name isn't kept: after a restart the one before them counts again.
  if (limited || named) {
    keepChatWriter(sessionId, named ? person.id : null)
  }
}

/** Messages that say nothing about who sent them, such as those of an `orca` command, by chat and message. */
const unsigned = new Map<string, boolean>()
const keyOf = (sessionId: string, messageId: string): string => `${sessionId} ${messageId}`

/** Keeps whether the limits count for `messageId` until it goes to the agent. `limited` is left out where the
 *  running call sends it. */
export function noteSender(
  sessionId: string,
  messageId: string,
  { limited } = senderLimits()
): void {
  if (limited !== undefined) {
    unsigned.set(keyOf(sessionId, messageId), limited)
  }
}

/** For the running call, to keep with what it sends. Empty where nobody makes the call. */
export function senderLimits(): { limited?: boolean } {
  const directory = activeTeamDirectory()
  const called = hasPersonActing() || isAutomationActing() || getActiveRpcCaller() !== undefined
  return directory && called ? { limited: isCallerLimited(directory) } : {}
}

export function forgetSender(sessionId: string, ids: readonly (string | undefined)[]): void {
  ids.forEach((id) => id && unsigned.delete(keyOf(sessionId, id)))
}

/** For what a chat does by itself: as whoever wrote in it last, else whoever started it. */
export function isChatLimited(directory: TeamDirectory, sessionId: string): boolean {
  const known = lastWriters.get(sessionId)
  if (known !== undefined) {
    return known
  }
  const writer = chatWriter(sessionId)
  if (writer) {
    return isLimited(directory.user(writer))
  }
  // With accounts, no writer can also mean an owner's or admin's own agent.
  return isLimited(areTeamAccountsEnabled() ? directory.terminalOwner(sessionId) : undefined)
}

/** For the running call. */
export function isCallerLimited(directory: TeamDirectory): boolean {
  if (hasPersonActing()) {
    return isLimited(currentTeamPerson(directory))
  }
  const caller = getActiveRpcCaller()
  if (!caller || isAutomationActing()) {
    return true
  }
  if (caller.kind !== 'local-cli') {
    return isLimited(teamPersonForCaller(directory, caller))
  }
  // An `orca` command is as limited as the chat or terminal it ran in. Elsewhere nobody knows whose it is.
  const chat = getActiveRpcAgentSessionId()
  const terminal = getActiveRpcTerminalHandle()
  return chat
    ? isChatLimited(directory, chat)
    : isLimited(
        botActing()
          ? currentTeamPerson(directory)
          : terminal
            ? directory.terminalOwner(terminal)
            : undefined
      )
}

type Message = Pick<AgentJournalMessageItem, 'typedBy' | 'from' | 'origin' | 'automationRun'>

/** Whether a limited caller changes an automation that goes on running as someone who isn't limited. That is
 *  an `orca` command which, with accounts, can't show whose it is. */
export const leavesAutomationUnlimited = (
  directory: TeamDirectory,
  automationId: string
): boolean =>
  isCallerLimited(directory) &&
  !currentTeamPerson(directory) &&
  !isLimited(automationPerson(directory, automationId))

/** For a message, by the stamps that the server gave it, else by what was kept as it was sent under one of
 *  `ids`. Undefined when nobody is known, as for what Orca writes itself. */
export function isWriterLimited(
  directory: TeamDirectory,
  message: Message,
  sessionId: string,
  ids: readonly (string | undefined)[]
): boolean | undefined {
  const known = isSignerLimited(directory, message, sessionId)
  return (
    known ??
    ids
      .map((id) => (id ? unsigned.get(keyOf(sessionId, id)) : undefined))
      .find((one) => one !== undefined)
  )
}

function isSignerLimited(
  directory: TeamDirectory,
  message: Message,
  sessionId: string
): boolean | undefined {
  if (message.from) {
    const senders = message.from.senders.flatMap(({ party: { orcaSessionId, terminalHandle } }) =>
      orcaSessionId
        ? isChatLimited(directory, orcaSessionId)
        : terminalHandle
          ? isLimited(directory.terminalOwner(terminalHandle))
          : []
    )
    return senders.length > 0 ? senders.includes(true) : undefined
  }
  if (message.origin === 'automation-run') {
    const automation = message.automationRun?.automation.id
    // A bot's automations are its person's, whoever saved them.
    return isLimited(
      directory.personOfBotChat(sessionId) ??
        (automation ? automationPerson(directory, automation) : undefined)
    )
  }
  if (message.origin === 'connector') {
    return true
  }
  return isStampLimited(directory, message.typedBy)
}

function isStampLimited(
  directory: TeamDirectory,
  typedBy: AgentJournalTypedBy | undefined
): boolean | undefined {
  if (!typedBy) {
    return undefined
  }
  if (
    typedBy.by === 'host' ||
    (typedBy.by === 'device' && typedBy.accountId?.startsWith(TEAM_TYPIST))
  ) {
    return isLimited(stampedPerson(directory, typedBy))
  }
  if (!typedBy.deviceId) {
    return undefined
  }
  // An automation that belongs to nobody, or a device whose person has no access any more.
  return (
    typedBy.deviceId.startsWith(TEAM_AUTOMATION) ||
    isLimited(teamPersonForCaller(directory, { kind: 'paired-device', deviceId: typedBy.deviceId }))
  )
}
