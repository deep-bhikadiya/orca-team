// @vitest-environment happy-dom
// A member may change an MCP server that only their own projects use. The team server says which: `memberMayChange`.
import { act, fireEvent, screen } from '@testing-library/react'
import { afterEach, expect, it } from 'vitest'
import type { McpServer } from '../../../../../shared/mcp-servers/mcp-servers'
import { startServer, type ServerCall } from '../team/team-server.test-support'
import { canPress, openPage } from '../team/team-settings-walk.test-support'
import { goTo, openSettings, quitApp, settlePage, SLOWLY } from '../team/team-settings.test-support'

const server = (name: string): McpServer => ({
  id: name,
  name,
  detail: 'https://mcp.example.com/mcp',
  transport: 'http',
  remote: true,
  agentsOff: [],
  workspaces: { later: true, on: [], off: [] },
  sharedProcess: false,
  signIn: { state: 'signed-out' }
})
const TWO_SERVERS = {
  'mcpServers.list': {
    servers: [
      server('shared'),
      {
        ...server('mias'),
        workspaces: { later: false, on: ['website', 'api'], off: [] },
        memberMayChange: true
      }
    ],
    agentFiles: { grok: false, cursor: false, droid: false, antigravity: false }
  }
}

const buttons = (name: string | RegExp): HTMLElement[] => screen.queryAllByRole('button', { name })
const button = (name: string | RegExp): HTMLElement => screen.getByRole('button', { name })
const press = async (control: HTMLElement): Promise<void> => {
  await act(async () => {
    fireEvent.click(control)
  })
  await settlePage()
}

async function openMcpServers(role: 'admin' | 'member', answers = {}): Promise<ServerCall[]> {
  const calls = startServer('desktop', role, { ...TWO_SERVERS, ...answers })
  await openSettings('desktop')
  await goTo('mcp-servers')
  return calls
}

afterEach(quitApp)

it.each([
  { role: 'admin', signIns: 2, adds: 1, moves: 1, sharedOpen: true },
  { role: 'member', signIns: 1, adds: 0, moves: 0, sharedOpen: false }
] as const)(
  'the MCP servers of a team server give the role $role what the server lets them change',
  async ({ role, signIns, adds, moves, sharedOpen }) => {
    await openMcpServers(role)
    expect(buttons('Sign in')).toHaveLength(signIns)
    expect(buttons('Add a server')).toHaveLength(adds)
    expect(buttons('Move to Orca')).toHaveLength(moves)

    await press(button(/^Shared/))
    expect(canPress(button('Sign in'))).toBe(sharedOpen)
    expect(canPress(screen.getByRole('switch', { name: 'Claude' }))).toBe(sharedOpen)
    expect(canPress(button('Remove server'))).toBe(sharedOpen)

    await press(button('Back to MCP servers'))
    await press(button(/^Mias/))
    expect(canPress(button('Sign in'))).toBe(true)
    expect(canPress(screen.getByRole('switch', { name: 'Claude' }))).toBe(true)
    expect(canPress(button('Remove server'))).toBe(true)
  }
)

it.each([
  { role: 'admin', usable: true },
  { role: 'member', usable: false }
] as const)(
  'a team server without MCP servers lets the role $role add the first: $usable',
  async ({ role, usable }) => {
    await openMcpServers(role, {
      'mcpServers.list': { servers: [] },
      'mcpServers.discover': { servers: [] }
    })
    expect(canPress(button('Add a server'))).toBe(usable)
  }
)

it('a member turns their own server off for their project there, and adds one for it', async () => {
  const calls = await openMcpServers('member')
  await openPage('Website')
  await press(button(/^MCP servers/))
  expect(canPress(screen.getByRole('switch', { name: 'Shared' }))).toBe(false)
  expect(buttons('Sign in')).toHaveLength(1)
  await press(screen.getByRole('switch', { name: 'Mias' }))
  expect(calls).toContainEqual({
    method: 'mcpServers.setWorkspaces',
    params: expect.objectContaining({
      id: 'mias',
      workspaces: { later: false, on: ['api'], off: [] }
    })
  })
  await press(button('Add a server for this repo'))
  expect(await screen.findByRole('dialog', {}, SLOWLY)).toBeTruthy()
})
