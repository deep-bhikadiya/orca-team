// Orca Team: the limits that count for the running call, with what it takes to check a choice against them.
import { unpickedFastModeIsOff } from '#shared/agent-session/options/model-catalog/agent-model-catalog-ownership'
import { limitOf, type TeamAgentLimit } from '#shared/team/agent-limits'
import { teamDirectoryOnceStarted } from '../authz/team-directory'
import type { TeamDirectory } from '../authz/team-directory'
import {
  blockedPick,
  builtInModels,
  settleChoice,
  type AgentChoice,
  type AgentModel,
  type Settled
} from './agent-choice'
import { blockedWords } from './limit-words'
import { isCallerLimited } from './limited-people'

export type AgentFacts = {
  /** What the server last saved of an agent's own list; empty when it has none. */
  models: (agent: string, sessionId?: string) => Promise<readonly AgentModel[]>
  /** Whether the agent's chats know an option, such as `effort`. */
  takes: (agent: string, key: string) => boolean
}

let facts: AgentFacts | null = null

export function setAgentFacts(next: AgentFacts | null): void {
  facts = next
}

/** Null on stock Orca. Messages also go out as the server starts, before the team list has loaded. */
export async function readyTeamDirectory(): Promise<TeamDirectory | null> {
  const directory = await teamDirectoryOnceStarted()
  await directory?.ready
  return directory
}

/** What the running call has to keep to; undefined when nothing limits it. */
export async function callerLimit(agent: string): Promise<TeamAgentLimit | undefined> {
  const directory = await readyTeamDirectory()
  const limit = directory && limitOf(directory.agentLimits, agent)
  return limit && isCallerLimited(directory) ? limit : undefined
}

/** For where a member could get around the limits of any agent. */
export async function anyCallerLimit(): Promise<boolean> {
  const directory = await readyTeamDirectory()
  return Boolean(
    directory && Object.keys(directory.agentLimits).length > 0 && isCallerLimited(directory)
  )
}

export async function settle(
  agent: string,
  limit: TeamAgentLimit,
  choice: AgentChoice,
  sessionId?: string
): Promise<Settled> {
  return settleChoice(agent, limit, choice, await modelsOf(agent, sessionId), (key) =>
    takes(agent, key)
  )
}

/** Undefined when the running call may make these picks. */
export async function callerPickRefusal(
  agent: string,
  picks: AgentChoice,
  sessionId?: string
): Promise<string | undefined> {
  const limit = await callerLimit(agent)
  const blocked = limit && blockedPick(agent, limit, picks, await modelsOf(agent, sessionId))
  return blocked && blockedWords(agent, limit, blocked)
}

/** The same for everything that an agent would start with. */
export async function callerChoiceRefusal(
  agent: string,
  choice: AgentChoice,
  { saved = false }: { saved?: boolean } = {}
): Promise<string | undefined> {
  const limit = await callerLimit(agent)
  const settled = limit && (await settle(agent, limit, choice))
  if (!settled) {
    return undefined
  }
  const slowed = 'slowed' in settled && !saved ? settled.slowed : undefined
  const blocked = 'blocked' in settled ? settled.blocked : slowed
  return blocked && blockedWords(agent, limit, blocked)
}

export async function modelsOf(agent: string, sessionId?: string): Promise<readonly AgentModel[]> {
  const saved = await facts?.models(agent, sessionId).catch(() => [])
  return saved?.length ? saved : builtInModels(agent)
}

const takes = (agent: string, key: string): boolean => facts?.takes(agent, key) ?? key === 'effort'

/** What is left of `choice` without what is blocked, with an allowed one in its place. */
export async function replaceBlocked(
  agent: string,
  limit: TeamAgentLimit,
  choice: AgentChoice
): Promise<AgentChoice> {
  const first = await settle(agent, limit, choice)
  if ('choice' in first) {
    return first.choice
  }
  const { effort: _effort, ultracode: _ultracode, ...rest } = choice
  const second = first.blocked.part === 'effort' ? await settle(agent, limit, rest) : first
  if ('choice' in second) {
    return second.choice
  }
  const { model: _model, ...others } = rest
  const last = await settle(agent, limit, others)
  return 'choice' in last ? last.choice : others
}

/** Whether an agent that runs on `running` keeps to what `settled` came out as for it. */
export const runsOn = (agent: string, settled: AgentChoice, running: AgentChoice): boolean =>
  ['model', 'effort', 'serviceTier', 'fastMode'].every(
    // A model without levels keeps none, whatever was picked for the model before it.
    (key) =>
      settled[key] === undefined ||
      settled[key] === running[key] ||
      // Such a chat names it itself.
      (key === 'fastMode' && running[key] === undefined && unpickedFastModeIsOff(agent))
  )
