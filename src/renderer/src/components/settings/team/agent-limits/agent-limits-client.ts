// Orca Team: reads and saves what members may use with each agent, and what there is to choose from.
import { callStructuredAgentSession } from '@/runtime/native-chat/requests/structured-agent-session-call'
import { callRuntimeRpc } from '@/runtime/rpc/calls/runtime-rpc-call'
import type { AgentSessionModelOption } from '#shared/agent-session/options/model-catalog/agent-session-model-option'
import { isRefusedByHost } from '#shared/older-versions/hosts-before'
import type { RuntimeClientTarget } from '#shared/remote-runtime/host-catalog/runtime-client-target'
import type { RpcResultByMethod } from '#shared/rpc-contract/rpc-result-by-method'
import type { TeamAgentLimit, TeamAgentLimits } from '#shared/team/agent-limits'

const TIMEOUT = { timeoutMs: 20_000 }

/** Null from an older server, which has no such limits. */
export async function readAgentLimits(
  target: RuntimeClientTarget
): Promise<TeamAgentLimits | null> {
  try {
    const { limits } = await callRuntimeRpc<{ limits: TeamAgentLimits }>(
      target,
      'team.agentLimits.get',
      undefined,
      TIMEOUT
    )
    return limits
  } catch (error) {
    if (isRefusedByHost(error)) {
      return null
    }
    throw error
  }
}

export const saveAgentLimit = async (
  target: RuntimeClientTarget,
  agent: string,
  change: { limit: TeamAgentLimit | null; was: TeamAgentLimit | null }
): Promise<TeamAgentLimits> =>
  (
    await callRuntimeRpc<{ limits: TeamAgentLimits }>(
      target,
      'team.agentLimits.set',
      { agent, ...change },
      TIMEOUT
    )
  ).limits

/** The agents that are turned on there and can start a chat, which is all a team server runs. */
export async function readUsableAgents(target: RuntimeClientTarget): Promise<string[]> {
  const { newChatAgents = [] } = await callRuntimeRpc<
    Extract<RpcResultByMethod['bots.agentChoices'], { agents: string[] }>
  >(
    target,
    'bots.agentChoices',
    {},
    // Its first answer checks every agent.
    { timeoutMs: 30_000 }
  )
  return newChatAgents
    .filter(({ unavailable }) => !unavailable || unavailable === 'check-failed')
    .map(({ agent }) => agent)
}

/** Every model the agent lists there. None when the server couldn't list them. */
export async function readAgentModels(
  target: RuntimeClientTarget,
  agent: string,
  signal: AbortSignal
): Promise<readonly AgentSessionModelOption[]> {
  const catalog = await callStructuredAgentSession(
    target,
    'agentSession.modelCatalog',
    { agent, waitForListing: true },
    { signal }
  )
  if (catalog.listingInProgress || catalog.waitExpired) {
    // The server answers before a slow list is there.
    return readAgentModels(target, agent, signal)
  }
  return catalog.origin === 'unknown' ? [] : catalog.models
}
