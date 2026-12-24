import { beforeEach, expect, it, vi } from 'vitest'
import type { McpServer, McpServerWorkspaces } from '../../../shared/mcp-servers/mcp-servers'
import type { RpcContext, RpcMethod } from '../../runtime/rpc/core'
import { withTeamMcpServers } from './team-mcp-servers'

const { servers } = vi.hoisted((): { servers: McpServer[] } => ({ servers: [] }))
vi.mock('../../mcp-servers/mcp-host-list', () => ({
  readMcpHostList: async () => ({ servers, agentFiles: {} })
}))

const member = { has: (id: string) => ['a', 'b'].includes(id), projects: () => new Set(['a', 'b']) }
const on = (...projects: string[]): McpServerWorkspaces => ({ later: false, on: projects, off: [] })
const everywhere: McpServerWorkspaces = { later: true, on: [], off: [] }
const server = (id: string, workspaces: McpServerWorkspaces, more = {}): McpServer => ({
  id,
  name: id,
  detail: '',
  transport: 'http',
  remote: true,
  agentsOff: [],
  sharedProcess: false,
  workspaces,
  ...more
})

const handler = vi.fn(async () => ({ servers, agentFiles: {} }))
function call(name: string, params: unknown): Promise<unknown> {
  // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: only the name and handler are read.
  const method = { name: `mcpServers.${name}`, handler } as unknown as RpcMethod
  // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: the context is only passed on.
  return Promise.resolve(withTeamMcpServers(method, member).handler(params, {} as RpcContext))
}

beforeEach(() => {
  handler.mockClear()
  servers.splice(
    0,
    servers.length,
    server('mine', on('a')),
    server('partly', on('a', 'x')),
    server('all', everywhere),
    server('others', on('x')),
    server('command', on('a'), { transport: 'command' })
  )
})

it('shows members the servers of their projects, without the ids of other projects', async () => {
  const list = await call('list', {})
  expect(list).toMatchObject({
    servers: [
      { id: 'mine', memberMayChange: true },
      { id: 'partly', workspaces: on('a') },
      { id: 'all' },
      { id: 'command' }
    ]
  })
  expect(JSON.stringify(list).match(/memberMayChange/g)).toHaveLength(1)
  await expect(call('details', { id: 'others' })).rejects.toThrow('gone')
  await call('problems', { ids: ['mine', 'others', 'command'] })
  expect(handler).toHaveBeenLastCalledWith({ ids: ['mine'] }, {})
})

it('lets members add web addresses to projects they have, and nothing else', async () => {
  const web = { name: 'voice', url: 'https://mcp.example.com', headers: [] }
  await call('add', { config: web, workspaces: on('a') })
  await call('add', { source: 'https://mcp.example.com', name: 'voice', workspaces: on('b') })
  expect(handler).toHaveBeenCalledTimes(2)
  for (const workspaces of [undefined, everywhere, on(), on('a', 'x')]) {
    await expect(call('add', { config: web, workspaces })).rejects.toThrow('project you have')
  }
  const command = { name: 'run', command: 'sh', args: [], env: [] }
  await expect(call('add', { config: command, workspaces: on('a') })).rejects.toThrow('command')
  await expect(call('add', { source: 'npx tool', workspaces: on('a') })).rejects.toThrow('command')
  await expect(call('update', { id: 'mine', config: command })).rejects.toThrow('command')
  expect(handler).toHaveBeenCalledTimes(2)
})

it('lets members change only servers that no other project uses', async () => {
  for (const name of ['remove', 'signIn.start', 'signOut', 'setAgentEnabled']) {
    await call(name, { id: 'mine' })
    for (const id of ['partly', 'all', 'others', 'command']) {
      await expect(call(name, { id })).rejects.toThrow('projects you have')
    }
  }
  await call('setWorkspaces', { id: 'mine', workspaces: on('a', 'b') })
  for (const workspaces of [everywhere, on('a', 'x'), on()]) {
    await expect(call('setWorkspaces', { id: 'mine', workspaces })).rejects.toThrow()
  }
  expect(handler).toHaveBeenCalledTimes(5)
})
