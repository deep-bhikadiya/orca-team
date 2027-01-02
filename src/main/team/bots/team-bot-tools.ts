// Orca Team: which tools a member's bot gets, and when a tool stops answering it.
import type { BotToolProblem, BotToolServer } from '#shared/bot-tools'
import { isMcpServerOnInWorkspace } from '#shared/mcp-servers/mcp-servers'
import {
  MCP_HOST_LIST_RELAY_OWNER,
  type RelayToolPath
} from '../../bots/tool-relay/bot-tool-relay-grants'
import { botToolEntries } from '../../bots/tools/bot-tools-snapshot'
import { botToolsEpoch } from '../../bots/tools/bot-tools-revision'
import { resolveBotMcpWorkspaceKey } from '../../bots/workspaces/bot-project-session-context'
import { mcpHostListAtEpoch, mcpServerSettingsOf } from '../../mcp-servers/mcp-host-list-launch'
import { activeTeamDirectory } from '../authz/team-directory'
import { isMembersBot, teamBotsKnown, type HomeOf } from './team-bot-launch'
import { isBotStopped } from './team-bot-people'
import { teamBotRuntime, teamBots } from './team-bot-runtime'

const COMMAND_TOOL_OFF =
  'Only the owner and admins can use a tool that runs a command, so this bot starts without it.'

/** A command runs on the server itself, and a bot can write its own list of tools: so this is asked at every start. */
export const mayRunTool = (bot: HomeOf, server: BotToolServer): boolean =>
  'url' in server || !isMembersBot(bot)

const botOf = (botId: string) => teamBots().find(({ id }) => id === botId)

/** As `mayRunTool`, for where only the bot's id is known. */
export function toolsOn(
  botId: string,
  servers: readonly BotToolServer[]
): readonly BotToolServer[] {
  // The server's own list, for its chats and for whoever checks it, is no bot's.
  const bot = botId === MCP_HOST_LIST_RELAY_OWNER ? null : (botOf(botId) ?? {})
  return bot ? servers.filter((server) => mayRunTool(bot, server)) : servers
}

/** Says on the row of each tool that is left out why it is. */
export function toolsOffProblems(
  botId: string,
  servers: readonly BotToolServer[]
): Record<string, BotToolProblem> {
  const on = new Set(toolsOn(botId, servers))
  return Object.fromEntries(
    servers
      .filter((server) => !on.has(server))
      .map(({ name }) => [name, { kind: 'failed', detail: COMMAND_TOOL_OFF }])
  )
}

/** A bot's token opens the server's whole list of tools for as long as its agent runs, so each call is held to what
 *  the bot may use now. */
export async function refusesToolCall(
  botId: string,
  folder: string,
  tool: RelayToolPath
): Promise<boolean> {
  if (botId === MCP_HOST_LIST_RELAY_OWNER) {
    return false
  }
  // An agent that outlived the server calls its tools before the server knows its team.
  await teamBotsKnown()
  if (!activeTeamDirectory()) {
    return false
  }
  const runtime = teamBotRuntime()
  const bot = botOf(botId)
  if (!runtime || !bot || isBotStopped(bot)) {
    return true
  }
  if (tool.scope === 'bot' || !isMembersBot(bot)) {
    return false
  }
  const workspace = resolveBotMcpWorkspaceKey(bot, runtime)
  const list = await mcpHostListAtEpoch(folder, botToolsEpoch(folder))
  return !botToolEntries(list).some(
    ({ server, extras }) =>
      (tool.process === undefined
        ? 'url' in server && server.credential === tool.credentialId
        : extras.id === tool.process) &&
      isMcpServerOnInWorkspace(mcpServerSettingsOf(extras).workspaces, workspace)
  )
}
