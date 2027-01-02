// Orca Team: keeps chats within the limits on models, effort levels and speeds. What counts is who wrote a message, so
// it is checked as it goes to the agent: then it holds for every way a message can come about.
import {
  agentSessionFailureFact,
  providerDiagnostic,
  type SubmissionRejectionFact
} from '#shared/agent-session/failures/agent-session-failure'
import { agentSessionFailureWords } from '#shared/agent-session/failures/agent-session-failure-words'
import type {
  AgentJournalMessageItem,
  AgentJournalSubmission
} from '#shared/agent-session/journal/agent-session-journal-types'
import type { AgentSessionExecutionOptions } from '#shared/agent-session/options/protocol/agent-session-execution-options'
import { readAgentSessionExecutionOptions } from '#shared/agent-session/options/protocol/agent-session-execution-options'
import type { AgentSessionRecord } from '#shared/agent-session/lifecycle/agent-session-record'
import { messageWords } from '#shared/agent-session/lifecycle/stopping/agent-session-stopped-history'
import { limitOf, ULTRACODE, type TeamAgentLimit } from '#shared/team/agent-limits'
import { StructuredAgentSessionInputNotAdmitted } from '../../native-chat/agent-session-wire/delivery/structured-agent-session-input-admission'
import type { AgentSessionHandoverContext } from '../../native-chat/agent-session-wire/host/structured-agent-session-host-types'
import type { AgentSessionDispatchOutcome } from '../../native-chat/agent-session-wire/providers/structured-agent-session-adapter'
import { readContextStructuredAgentSessionTurnScope } from '../../native-chat/agent-session-wire/observations/structured-agent-session-read-work'
import { cardsOf } from '../attribution/prompt-writers'
import { stampedPerson } from '../github/chat-writer'
import {
  callerLimit,
  callerPickRefusal,
  readyTeamDirectory,
  replaceBlocked,
  runsOn,
  settle
} from './limits-in-force'
import { blockedDetail, blockedWords } from './limit-words'
import {
  forgetSender,
  isCallerLimited,
  isChatLimited,
  isWriterLimited,
  noteLimitedWriter
} from './limited-people'
import { currentTeamPerson } from '../attribution/team-attribution'
import type { AgentChoice } from './agent-choice'

type Options = AgentSessionExecutionOptions | undefined

/** What each chat's agent last started a turn on. A message that joins the turn runs on it too. */
const lastRan = new Map<string, AgentChoice>()

type Message = { sessionId: string; clientMessageId: string }
type Submission = Pick<AgentJournalSubmission, 'clientMessageId' | 'queuedMessageId'>

const handedOver = new Map<string, { limit: TeamAgentLimit | undefined }>()
const keyOf = ({ sessionId, clientMessageId }: Message): string => `${sessionId} ${clientMessageId}`

/** For a message that is being handed to an agent: its writer's limits. Undefined outside team mode. */
export const limitsOfMessage = (message: Message) => handedOver.get(keyOf(message))

export async function withinTeamLimits(
  ctx: AgentSessionHandoverContext,
  { clientMessageId, queuedMessageId }: Submission,
  own: AgentJournalMessageItem,
  options: Options,
  dispatch: (options: Options) => Promise<AgentSessionDispatchOutcome>
): Promise<AgentSessionDispatchOutcome> {
  const directory = await readyTeamDirectory()
  if (!directory) {
    return dispatch(options)
  }
  const { sessionId } = ctx
  const record = ctx.record?.()
  const agent = record?.provider
  const cards = cardsOf(own) ?? []
  const judged =
    cards.length > 0
      ? cards.map((card) => isWriterLimited(directory, card, sessionId, [card.id]))
      : [isWriterLimited(directory, own, sessionId, [clientMessageId, queuedMessageId])]
  const limited = judged.some((one) => one ?? isChatLimited(directory, sessionId))
  const limit = agent && limited ? limitOf(directory.agentLimits, agent) : undefined
  const joins = (await readContextStructuredAgentSessionTurnScope(ctx)).kind !== 'thread'
  let allowed = options
  if (agent && limit) {
    refuseTypedPick(own, limit)
    allowed = await allowedOptions(agent, limit, options ?? {}, sessionId)
    if (joins) {
      await refuseJoining(agent, limit, lastRan.get(sessionId) ?? record.options ?? {}, sessionId)
    }
  }
  const key = keyOf({ sessionId, clientMessageId })
  handedOver.set(key, { limit })
  const outcome = await dispatch(allowed).finally(() => handedOver.delete(key))
  if (outcome.state !== 'rejected') {
    forgetSender(sessionId, [clientMessageId, queuedMessageId, ...cards.map((card) => card.id)])
    if (judged.some((one) => one !== undefined)) {
      noteLimitedWriter(sessionId, limited, stampedPerson(directory, own.typedBy))
    }
    const ran = 'ranOptions' in outcome ? outcome.ranOptions : undefined
    lastRan.set(
      sessionId,
      joins
        ? { ...(lastRan.get(sessionId) ?? record?.options), ...ran }
        : { ...(allowed ?? record?.options), ...ran }
    )
  }
  return outcome
}

async function allowedOptions(
  agent: string,
  limit: TeamAgentLimit,
  options: NonNullable<Options>,
  sessionId: string
): Promise<Options> {
  const settled = await settle(agent, limit, options, sessionId)
  if ('blocked' in settled) {
    throw notAdmitted(blockedDetail(agent, limit, settled.blocked))
  }
  return readAgentSessionExecutionOptions(settled.choice) ?? options
}

/** A turn keeps the model, level and speed it started with, whoever writes into it. */
async function refuseJoining(
  agent: string,
  limit: TeamAgentLimit,
  running: AgentChoice,
  sessionId: string
): Promise<void> {
  const settled = await settle(agent, limit, running, sessionId)
  if ('blocked' in settled || !runsOn(agent, settled.choice, running)) {
    throw notAdmitted(
      "the agent is at work on a model, effort level or speed that members of this team can't use. Send it again when the agent is done"
    )
  }
}

/** Typed to the agent, these change what it runs on without Orca knowing. */
function refuseTypedPick(own: AgentJournalMessageItem, limit: TeamAgentLimit): void {
  const command = /^\s*\/(model|effort|advisor|fast)(?!\S)/i
    .exec(messageWords(own))?.[1]
    ?.toLowerCase()
  const isLimited =
    command === 'fast' ? limit.speeds : command === 'effort' ? limit.efforts : limit.models
  if (command && isLimited) {
    throw notAdmitted(
      `members of this team can't use /${command} here. Pick the model, effort level or speed below the message box instead`
    )
  }
}

/** A goal starts an agent's work without being a message. `byOrca`: it goes on with one it had stopped. Call
 *  `started` once the agent is at work on it. */
export async function goalWithinLimits(
  { sessionId, agent, persistedOptions }: GoalChat,
  captured: Options,
  byOrca: boolean
): Promise<{ options: Options; started: () => void } | { refusal: string }> {
  const directory = await readyTeamDirectory()
  if (!directory || !agent || !captured) {
    return { options: captured, started: () => {} }
  }
  // Goals come without the chat's speed, and the agent can still be at one that a limit set for somebody else.
  const speed = persistedOptions?.serviceTier
  const options = { ...captured, ...(speed && { serviceTier: speed }) }
  const limited = byOrca ? isChatLimited(directory, sessionId) : isCallerLimited(directory)
  const person = currentTeamPerson(directory)
  const limit = limited ? limitOf(directory.agentLimits, agent) : undefined
  const settled = limit ? await settle(agent, limit, options, sessionId) : { choice: options }
  if (limit && 'blocked' in settled) {
    return { refusal: blockedWords(agent, limit, settled.blocked) }
  }
  const allowed =
    ('choice' in settled && readAgentSessionExecutionOptions(settled.choice)) || options
  return {
    options: allowed,
    started: () => {
      lastRan.set(sessionId, { ...persistedOptions, ...allowed })
      if (!byOrca) {
        noteLimitedWriter(sessionId, limited, person)
      }
    }
  }
}

type GoalChat = {
  sessionId: string
  agent?: string
  persistedOptions?: Readonly<Record<string, string>>
}

/** These compact on the model that they run, the others on the one that the chat is set to. */
const COMPACTS_AS_IT_RUNS = ['claude', 'pi', 'muse', 'zcode']

/** What a compact command runs on, or why it can't. */
export type CompactLimits = { options: Options; blocked: SubmissionRejectionFact | null }

export async function compactWithinLimits(
  { sessionId, record }: { sessionId: string; record: () => AgentSessionRecord | null },
  { clientMessageId, queuedMessageId, options }: Submission & { options?: Options },
  body: AgentJournalMessageItem
): Promise<CompactLimits> {
  const directory = await readyTeamDirectory()
  const chat = record()
  const limited =
    directory &&
    (isWriterLimited(directory, body, sessionId, [clientMessageId, queuedMessageId]) ??
      isChatLimited(directory, sessionId))
  forgetSender(sessionId, [clientMessageId, queuedMessageId])
  const agent = chat?.provider
  const limit = agent && limited ? limitOf(directory.agentLimits, agent) : undefined
  if (!agent || !limit) {
    return { options, blocked: null }
  }
  const runs = COMPACTS_AS_IT_RUNS.includes(agent) ? lastRan.get(sessionId) : undefined
  const settled = await settle(agent, limit, runs ?? options ?? chat.options ?? {}, sessionId)
  return 'blocked' in settled
    ? { options, blocked: refusedFact(blockedDetail(agent, limit, settled.blocked)) }
    : { options: readAgentSessionExecutionOptions(settled.choice) ?? options, blocked: null }
}

/** Why the caller may not pick this for a chat; undefined when they may. */
export const pickRefusal = async (
  sessionId: string,
  agent: string,
  key: string,
  value: string
): Promise<string | undefined> =>
  ['model', 'effort', ULTRACODE, 'serviceTier', 'fastMode'].includes(key)
    ? callerPickRefusal(agent, { [key]: value }, sessionId)
    : undefined

/** What a new chat starts with where nobody picked: Orca's saved choices, or those of the chat it copies. */
export async function seedsWithinLimits<T extends AgentChoice | undefined>(
  agent: string,
  seeds: T
): Promise<T | AgentChoice> {
  const limit = await callerLimit(agent)
  return limit ? replaceBlocked(agent, limit, seeds ?? {}) : seeds
}

const notAdmitted = (why: string): StructuredAgentSessionInputNotAdmitted =>
  new StructuredAgentSessionInputNotAdmitted({
    state: 'rejected',
    ...agentSessionFailureWords(refusedFact(why), { surface: 'rejection' })
  })

function refusedFact(why: string): SubmissionRejectionFact {
  const detail = providerDiagnostic(why, 'person')
  return agentSessionFailureFact('providerRejected', {
    neverReachedAgent: true,
    ...(detail ? { detail } : {})
  })
}
