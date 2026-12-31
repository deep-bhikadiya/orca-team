// Orca Team: a team server runs agents in chats only. This computer and other servers keep their terminals.
import { useSyncExternalStore } from 'react'
import { translate } from '@/i18n/i18n'
import {
  hostCapabilitiesFrom,
  resolveAgentLaunchHost,
  worktreeLaunchWorkspace,
  type AgentLaunchRouteStore
} from '@/lib/agent-session/launch/routing/agent-launch-route-input'
import { recomputeOn } from '@/lib/recompute-on'
import {
  readLocalRuntimeCapabilitiesOrUnknown,
  subscribeLocalRuntimeCapabilityObservation
} from '@/runtime/hosts/capabilities/local-runtime-capabilities'
import { readRuntimeStatuses } from '@/store/slices/runtime-status/views/runtime-status-owner'
import { useRuntimeStatusByEnvironmentId } from '@/store/slices/runtime-status/views/use-runtime-status-view'
import { hostRunsAgentsInChatsOnly } from '#shared/team/agents-in-chats'

export const agentsOnlyInChatsMessage = (): string =>
  translate(
    'components.team.agentsInChats.reason',
    'On this server, agents run in chats, not in terminals.'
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
