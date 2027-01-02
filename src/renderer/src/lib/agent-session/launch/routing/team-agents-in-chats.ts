// Orca Team: a team server runs agents in chats only. This computer and other servers keep their terminals.
import { useSyncExternalStore } from 'react'
import { translate } from '@/i18n/i18n'
import {
  hostCapabilitiesFrom,
  resolveAgentLaunchHost,
  worktreeLaunchWorkspace,
  type AgentLaunchRouteStore
} from '@/lib/agent-session/launch/routing/agent-launch-route-input'
import type { AgentDetectionTarget } from '@/lib/agent-session/launch/inventory/useDetectedAgents'
import { recomputeOn } from '@/lib/recompute-on'
import {
  chatProviderAgents,
  useHostStructuredAgentsVersion
} from '@/runtime/native-chat/agent-catalogs/chat-provider-agents'
import {
  readLocalRuntimeCapabilitiesOrUnknown,
  subscribeLocalRuntimeCapabilityObservation
} from '@/runtime/hosts/capabilities/local-runtime-capabilities'
import { readRuntimeStatuses } from '@/store/slices/runtime-status/views/runtime-status-owner'
import { useRuntimeStatusByEnvironmentId } from '@/store/slices/runtime-status/views/use-runtime-status-view'
import type { TuiAgent } from '#shared/agent-launch/catalog/tui-agent'
import {
  LOCAL_EXECUTION_HOST_ID,
  toRuntimeExecutionHostId
} from '#shared/execution-host/execution-host'
import { hostRunsAgentsInChatsOnly } from '#shared/team/agents-in-chats'

export const agentsOnlyInChatsMessage = (): string =>
  translate(
    'components.team.agentsInChats.reason',
    'On this server, agents run in chats, not in terminals.'
  )

export const agentWithoutChatMessage = (): string =>
  translate(
    'components.team.agentsInChats.noChat',
    'This agent has no chat on this server. Choose another agent.'
  )

export const noAgentCanChatMessage = (): string =>
  translate(
    'components.team.agentsInChats.noneCanChat',
    'No agent can start a chat in this workspace.'
  )

export const agentsOnlyInChatsOnHost = (executionHostId: string): boolean =>
  hostRunsAgentsInChatsOnly(hostCapabilitiesFrom(readRuntimeStatuses(), executionHostId))

export const agentsOnlyInChatsIn = (store: AgentLaunchRouteStore, worktreeId: string): boolean =>
  hostRunsAgentsInChatsOnly(
    resolveAgentLaunchHost(store, worktreeLaunchWorkspace(worktreeId)).hostCapabilities
  )

export function useAgentsOnlyInChatsOnHost(executionHostId: string | null | undefined): boolean {
  const statuses = useRuntimeStatusByEnvironmentId()
  const local = useSyncExternalStore(
    subscribeLocalRuntimeCapabilityObservation,
    readLocalRuntimeCapabilitiesOrUnknown
  )
  return recomputeOn(
    [local],
    () =>
      !!executionHostId &&
      hostRunsAgentsInChatsOnly(hostCapabilitiesFrom(statuses, executionHostId))
  )
}

/** The host whose agents a menu lists; none over SSH, where no chat runs. */
export function hostOfDetection(target: AgentDetectionTarget | undefined): string | null {
  if (target?.kind === 'runtime') {
    return toRuntimeExecutionHostId(target.environmentId)
  }
  return target?.kind === 'local' ? LOCAL_EXECUTION_HOST_ID : null
}

/** Which of these agents that host can start: on a team server, only those with a chat there. */
export function agentsHostCanStart(
  executionHostId: string,
  agents: readonly TuiAgent[]
): readonly TuiAgent[] {
  if (!agentsOnlyInChatsOnHost(executionHostId)) {
    return agents
  }
  const withChat = chatProviderAgents(executionHostId, readRuntimeStatuses())
  return agents.filter((agent) => withChat.includes(agent))
}

/** `agentsHostCanStart`, again whenever the host or its list of chats answers. */
export function useAgentsHostCanStart(
  executionHostId: string | null | undefined,
  agents: readonly TuiAgent[]
): readonly TuiAgent[] {
  const chatsOnly = useAgentsOnlyInChatsOnHost(executionHostId)
  const catalog = useHostStructuredAgentsVersion()
  const statuses = useRuntimeStatusByEnvironmentId()
  return recomputeOn([catalog, statuses], () =>
    executionHostId && chatsOnly ? agentsHostCanStart(executionHostId, agents) : agents
  )
}
