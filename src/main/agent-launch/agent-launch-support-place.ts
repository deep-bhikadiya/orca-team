import { STRUCTURED_AGENT_RUNTIME_METADATA } from '../runtime/agent-session/installation/structured-agent-runtime-metadata'
import type { TuiAgent } from '../../shared/agent-launch/catalog/tui-agent'
import type { StructuredChatHost } from '../runtime/session-tabs/chat/structured-chat-host-contract'
import type { NewFolderPlace } from '../runtime/session-tabs/chat/structured-session-locations'

export type StructuredCreateSupport = Awaited<
  ReturnType<StructuredChatHost['getStructuredAgentSessionCreateSupport']>
>

export const REGISTERED_STRUCTURED_AGENTS: readonly string[] =
  STRUCTURED_AGENT_RUNTIME_METADATA.map(({ definition }) => definition.agent)

/** Where a launch's chat support is read: its workspace, or the repo or folder a workspace is about
 *  to be created in, which runs where that does. */
export type AgentLaunchSupportPlace =
  | { worktreeId: string }
  | { repoSelector: string }
  | NewFolderPlace

export type CreateSupportRuntime = {
  parts: { chatHost: Pick<StructuredChatHost, 'getStructuredAgentSessionCreateSupport'> }
}

/** Unknown host support must fall back to a terminal. */
export async function readStructuredCreateSupport(
  runtime: CreateSupportRuntime,
  place: AgentLaunchSupportPlace,
  agent: TuiAgent | undefined,
  requireChatToolIdentity: boolean
): Promise<StructuredCreateSupport | null> {
  if (!agent || !REGISTERED_STRUCTURED_AGENTS.includes(agent)) {
    return { supported: false, reason: 'agent' }
  }
  // These launches have no chat tab to offer the install, so they keep the agent's own CLI.
  const options = { requireInstalledChatProgram: true, requireChatToolIdentity }
  try {
    return await runtime.parts.chatHost.getStructuredAgentSessionCreateSupport(
      'worktreeId' in place
        ? `id:${place.worktreeId}`
        : 'repoSelector' in place
          ? { repo: place.repoSelector }
          : place,
      agent,
      options
    )
  } catch {
    return null
  }
}
