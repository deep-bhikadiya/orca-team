// Orca Team: one list of MCP servers serves everyone. Members see the ones their projects get, and add and
// change web addresses that only their projects use. A server that is a command runs with the server's own
// rights, so the owner and admins set those up.
import {
  isMcpServerOnInWorkspace,
  type McpHostList,
  type McpServer,
  type McpServerWorkspaces
} from '../../../shared/mcp-servers/mcp-servers'
import type { McpServerAddParams } from '../../../shared/rpc-contract/mcp-servers-params'
import { readMcpHostList } from '../../mcp-servers/mcp-host-list'
import { mcpServersOfPaste } from '../../mcp-servers/mcp-server-paste'
import type { RpcMethod } from '../../runtime/rpc/core'
import { TeamAdminError } from '../admin/team-admin-service'

type Member = { has: (project: string) => boolean; projects: () => ReadonlySet<string> }
/** Settles what the call may do, and answers its params as they go on. */
type Check = (params: unknown, member: Member) => Promise<unknown>

const refused = (message: string): TeamAdminError => new TeamAdminError('forbidden', message)
const COMMAND =
  'Only the owner and admins can add an MCP server that runs a command. You can add one that has a web address.'
const NOT_YOURS =
  'Only the owner and admins can change this MCP server, because it is not only for projects you have.'

const seenBy = (server: McpServer, member: Member): boolean =>
  [...member.projects()].some(
    (project) =>
      isMcpServerOnInWorkspace(server.workspaces, project) ||
      server.workspaces.off.includes(project)
  )

/** Without the names of projects the member doesn't have. */
const seenPart = (
  { later, on, off }: McpServerWorkspaces,
  member: Member
): McpServerWorkspaces => ({
  later,
  on: on.filter(member.has),
  off: off.filter(member.has)
})

const onlyTheirs = ({ later, on }: McpServerWorkspaces, member: Member): boolean =>
  !later && on.length > 0 && on.every(member.has)

async function seenServer(params: unknown, member: Member): Promise<McpServer> {
  // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: each call checked here names a server by `id`.
  const { id } = params as { id: string }
  const server = (await readMcpHostList()).servers.find((entry) => entry.id === id)
  if (!server || !seenBy(server, member)) {
    throw new TeamAdminError('not_found', 'This MCP server is gone, or not for projects you have.')
  }
  return server
}

const mayChange = (server: McpServer, member: Member): boolean =>
  !server.plugin && server.transport === 'http' && onlyTheirs(server.workspaces, member)

async function ownServer(params: unknown, member: Member): Promise<McpServer> {
  const server = await seenServer(params, member)
  if (!mayChange(server, member)) {
    throw refused(NOT_YOURS)
  }
  return server
}

const ofOwn: Check = async (params, member) => {
  await ownServer(params, member)
  return params
}

const CHECKS: Readonly<Record<string, Check>> = {
  'mcpServers.add': async (params, member) => {
    // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: the method's own params.
    const add = params as McpServerAddParams
    const given = 'config' in add ? [add.config] : mcpServersOfPaste(add.source, add.name)
    if (!given.every((server) => 'url' in server)) {
      throw refused(COMMAND)
    }
    if (!add.workspaces || !onlyTheirs(add.workspaces, member)) {
      throw refused(
        'Add it in the settings of a project you have. Only the owner and admins can add an MCP server for every project.'
      )
    }
    return params
  },
  'mcpServers.update': async (params, member) => {
    await ownServer(params, member)
    // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: the method's own params.
    if (!('url' in (params as { config: object }).config)) {
      throw refused(COMMAND)
    }
    return params
  },
  'mcpServers.setWorkspaces': async (params, member) => {
    const { workspaces: before } = await ownServer(params, member)
    // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: the method's own params.
    const { id, workspaces } = params as { id: string; workspaces: McpServerWorkspaces }
    if (!workspaces.later && !workspaces.on.some(member.has)) {
      throw refused('No other project uses this MCP server. Remove it instead of turning it off.')
    }
    if (!onlyTheirs(workspaces, member)) {
      throw refused(NOT_YOURS)
    }
    return { id, workspaces, base: before }
  },
  'mcpServers.details': async (params, member) => {
    await seenServer(params, member)
    return params
  },
  'mcpServers.remove': ofOwn,
  'mcpServers.setAgentEnabled': ofOwn,
  'mcpServers.signIn.start': ofOwn,
  'mcpServers.signOut': ofOwn,
  'mcpServers.problems': async (params, member) => {
    // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: the method's own params.
    const asked = params as { ids?: string[] }
    const seen = (await readMcpHostList()).servers
      // A check of a command would hand the member the values saved for it.
      .filter((server) => server.transport === 'http' && seenBy(server, member))
      .map((server) => server.id)
    return { ...asked, ids: seen.filter((id) => !asked.ids || asked.ids.includes(id)) }
  }
}

export function listForMember(list: McpHostList, member: Member): McpHostList {
  const { projectBoundBotHomeKeys: homes, ...rest } = list
  return {
    ...rest,
    servers: list.servers
      .filter((server) => seenBy(server, member))
      .map((server) => ({
        ...server,
        workspaces: seenPart(server.workspaces, member),
        ...(mayChange(server, member) ? { memberMayChange: true as const } : {})
      })),
    ...(homes ? { projectBoundBotHomeKeys: homes.filter(member.has) } : {})
  }
}

/** The call as a member runs it; one that isn't about MCP servers is unchanged. */
export function withTeamMcpServers(method: RpcMethod, member: Member): RpcMethod {
  if (method.name === 'mcpServers.list') {
    return {
      ...method,
      handler: async (params, context) =>
        // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: this method's own answer.
        listForMember((await method.handler(params, context)) as McpHostList, member)
    }
  }
  if (method.name === 'mcpServers.discover') {
    // The server account's own agents and every project's files; only the owner and admins take from them.
    return { ...method, handler: async () => ({ servers: [] }) }
  }
  const check = CHECKS[method.name]
  return check
    ? {
        ...method,
        handler: async (params, context) => method.handler(await check(params, member), context)
      }
    : method
}
