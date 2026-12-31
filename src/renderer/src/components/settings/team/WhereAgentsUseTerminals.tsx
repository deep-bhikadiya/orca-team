// Orca Team: a team server starts no agent in a terminal, so settings about that are not shown for it.
import type { ReactNode } from 'react'
import { getRuntimeTargetHostId } from '@/runtime/rpc/targets/runtime-client-target'
import { useAgentsOnlyInChatsOnHost } from '@/lib/agent-session/launch/routing/team-agents-in-chats'
import type { RuntimeClientTarget } from '#shared/remote-runtime/host-catalog/runtime-client-target'

export function WhereAgentsUseTerminals({
  target,
  children
}: {
  target: RuntimeClientTarget
  children: ReactNode
}): React.JSX.Element | null {
  return useAgentsOnlyInChatsOnHost(getRuntimeTargetHostId(target)) ? null : <>{children}</>
}
