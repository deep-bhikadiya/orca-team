// Which way a desktop app opens the browser tabs of a team server, decided from what the server says it can do.
// Only the owner and admins may use the server's network from their own computer, so a member's tabs are
// drawn on the server and held to their projects. Mia has the project `login`, Ben has `billing`.
import { afterEach, beforeEach, expect, it } from 'vitest'
import type { OrcaRuntimeService } from '../../runtime/orca-runtime'
import { getRuntimeBrowserPageRegistry } from '../../runtime/browser/client-pages/runtime-browser-page-registry'
import { eraseRpcMethods, type RpcResponse } from '../../runtime/rpc/core'
import { RpcDispatcher } from '../../runtime/rpc/dispatcher'
import { loadAllRpcMethods } from '../../runtime/rpc/methods/rpc-method-registry'
import { noClientBrowserPages } from '../../runtime/rpc/testing/no-client-browser-pages.test-fixtures'
import {
  BROWSER_CLIENT_HOSTING_RUNTIME_CAPABILITIES,
  expectsBrowserClientHosting
} from '../../../shared/browser/client-hosting/browser-client-hosting-eligibility'
import { BROWSER_SCREENCAST_RUNTIME_CAPABILITY } from '../../../shared/browser/runtime/browser-runtime-capabilities'
import { NETWORK_PORT_FORWARD_RUNTIME_CAPABILITY } from '../../../shared/remote-runtime/protocol/workspace-ports-runtime-capabilities'
import { callFrom, signInTeam, type Person } from '../attribution/signed-in-team.test-support'
import { setActiveTeamDirectory } from './team-directory'

const ALL_RPC_METHODS = await loadAllRpcMethods()

const CAPABILITIES = [
  ...BROWSER_CLIENT_HOSTING_RUNTIME_CAPABILITIES,
  BROWSER_SCREENCAST_RUNTIME_CAPABILITY,
  NETWORK_PORT_FORWARD_RUNTIME_CAPABILITY
]

const PAGES: Record<string, string> = {
  'page-mia': 'login::/work/login',
  'page-ben': 'billing::/work/billing'
}

/** The pages the server opened or sent pictures of. */
let drawn: unknown[]
beforeEach(() => {
  drawn = []
  signInTeam({ projects: { mia: ['login'], ben: ['billing'] } })
})
afterEach(() => setActiveTeamDirectory(null))

// oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: what these calls read of the server.
const runtime = {
  parts: {
    browser: noClientBrowserPages,
    // No agent program was updated here.
    chats: { structuredAgentSessionLaunchContinuation: { continued: new Promise(() => {}) } },
    host: {
      getRuntimeId: () => 'server',
      machineNameReady: async () => {},
      getStatus: () => ({ runtimeId: 'server', capabilities: CAPABILITIES })
    },
    layout: {
      answerLayoutWrite: async (write: () => Promise<object>) => ({
        ...(await write()),
        frameSeq: 1
      })
    },
    window: { getGraphStatus: () => 'ready' }
  },
  browserTabCreate: async ({ worktree }: { worktree: string }) => {
    drawn.push(worktree)
    return { browserPageId: 'page-new' }
  },
  browserScreencast: async ({ page }: { page: string }) => {
    drawn.push(page)
  }
} as unknown as OrcaRuntimeService
getRuntimeBrowserPageRegistry(runtime).getPage = (id) =>
  // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: only the workspace id is read.
  (PAGES[id] ? { workspaceId: PAGES[id] } : null) as never
const dispatcher = new RpcDispatcher({ runtime, methods: eraseRpcMethods(ALL_RPC_METHODS) })
const call = (person: Person, method: string, params: object) =>
  dispatcher.dispatch({ id: '1', authToken: '', method, params }, callFrom(person))

async function capabilitiesFor(person: Person): Promise<string[]> {
  const answer = await call(person, 'status.get', {})
  if (!answer.ok) {
    throw new Error(answer.error.message)
  }
  // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: the status above.
  return (answer.result as { capabilities: string[] }).capabilities
}
const drawsOnTheirComputer = (capabilities: string[]): boolean =>
  expectsBrowserClientHosting({
    enabled: true,
    preference: 'auto',
    deviceScope: 'runtime',
    capabilities
  })

it("draws a member's tabs on the server, since the server's network is not theirs to use", async () => {
  const mias = await capabilitiesFor('mia')
  expect(drawsOnTheirComputer(mias)).toBe(false)
  // The server still draws pages, and localhost links still find their way to the previews.
  expect(mias).toContain(BROWSER_SCREENCAST_RUNTIME_CAPABILITY)
  expect(mias).toContain(NETWORK_PORT_FORWARD_RUNTIME_CAPABILITY)
  expect(await call('mia', 'network.browserTunnel', {})).toMatchObject({
    ok: false,
    error: { message: 'Only team admins can do this (network.browserTunnel).' }
  })
  expect(await call('mia', 'status.get', { probe: true })).toMatchObject({ ok: true })

  for (const person of ['sam', 'olivia'] as const) {
    expect(drawsOnTheirComputer(await capabilitiesFor(person)), person).toBe(true)
  }
})

it('opens and shows a desktop only the pages of the projects its member has', async () => {
  const refusal = 'You do not have access to that project. Ask a team admin to add you.'
  const open = async (worktree: string) => {
    const answer = await call('mia', 'browser.tabCreate', { worktree, url: 'https://example.com' })
    return answer.ok ? 'opened' : answer.error.message
  }
  const watch = async (page: string) => {
    const answers: RpcResponse[] = []
    await dispatcher.dispatchStreamingObjects(
      { id: '2', authToken: '', method: 'browser.screencast', params: { page } },
      (answer) => answers.push(answer),
      callFrom('mia')
    )
    return answers.flatMap((answer) => (answer.ok ? [] : [answer.error.message]))
  }
  expect(await open('id:billing::/work/billing')).toBe(refusal)
  expect(await watch('page-ben')).toEqual([refusal])
  expect(drawn).toEqual([])

  expect(await open('id:login::/work/login')).toBe('opened')
  expect(await watch('page-mia')).toEqual([])
  expect(drawn).toEqual(['id:login::/work/login', 'page-mia'])
})
