import type { MobileSessionGroups } from '../mobile-session-groups'
import { hostRunsAgentsInChatsOnly } from '../../../../src/shared/team/agents-in-chats'

/** A chat's "Run in terminal": a new terminal runs the command once its shell is ready. */
export function nativeChatTerminalRunner(
  controller: Pick<MobileSessionGroups, 'terminalCreate' | 'connection'>
): ((command: string) => void) | undefined {
  // Orca Team: a team server's terminals belong to one person, so signing in there helps no chat.
  if (hostRunsAgentsInChatsOnly(controller.connection.hostCapabilities)) {
    return undefined
  }
  return (command) =>
    void controller.terminalCreate.handleCreateTerminal(undefined, {
      startupCommand: command,
      startupCommandDelivery: 'shell-ready',
      terminalView: true
    })
}
