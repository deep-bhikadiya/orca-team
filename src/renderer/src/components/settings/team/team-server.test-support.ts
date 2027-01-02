// A made-up team server and an app connected to it: the desktop app, or a browser. The server refuses a member what
// the real one refuses and notes every call, so a test sees what a press does and not how a page is built.
import { vi } from 'vitest'
import { publicRuntimeEnvironment } from '@/runtime/rpc/testing/paired-runtime-environment-test-fixture'
import { createCompatibleRuntimeStatusResponse } from '@/runtime/rpc/testing/runtime-compatibility-test-fixture'
import type { StoredWebRuntimeEnvironment } from '@/web/pairing/web-runtime-environment'
import { createFallbackProxy } from '@/web/preload-api/web-fallback-api'
import {
  manuallyDisconnectedEnvironmentIds,
  webRuntimeState
} from '@/web/runtime/client/web-runtime-session'
import { installWebPreloadApi } from '@/web/web-preload-api'
import { GOOGLE_CONNECT_RUNTIME_CAPABILITY } from '../../../../../shared/google/google-connect-types'
import type { RuntimeRpcResponse } from '../../../../../shared/remote-runtime/rpc/runtime-rpc-envelope'
import { isRefusedToMembers } from '../../../../../shared/team/member-refused-settings.test-support'
import type { TeamRole } from '../../../../../shared/team/team-records'
import { TEAM_ADMIN_CHOICES } from '../../../../../shared/team/team-role-permissions'
import type { TeamMe } from './team-client'
import { APP_SETTINGS, MIAS_MCP_SERVER, SERVER_ANSWERS } from './team-server-answers.test-support'

export type App = 'desktop' | 'browser'
export type ServerCall = { method: string; params: unknown }
type Respond = (response: RuntimeRpcResponse<unknown>) => void

export const TEAM_HOST = { kind: 'environment', environmentId: 'team' } as const
export const SERVER = publicRuntimeEnvironment({
  id: 'team',
  name: 'Team server',
  endpoints: [{ id: 'ws-1', kind: 'websocket', label: 'Web', endpoint: 'wss://team.example.com' }]
})

const me = (role: TeamRole): TeamMe => ({
  user: {
    id: 'mia',
    email: 'mia@example.com',
    displayName: 'Mia',
    gitName: null,
    gitEmail: null,
    role,
    status: 'active',
    hasPassword: true,
    createdAt: 1,
    updatedAt: 1,
    lastSignInAt: null
  },
  permissions: role === 'member' ? [] : ['team.settings.manage', ...TEAM_ADMIN_CHOICES],
  limitsAgents: true
})

export const status = () => {
  const response = createCompatibleRuntimeStatusResponse('team')
  response.result.capabilities?.push(GOOGLE_CONNECT_RUNTIME_CAPABILITY)
  return response
}

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null

const fail = (code: string, message: string): RuntimeRpcResponse<unknown> => ({
  id: '1',
  ok: false,
  error: { code, message }
})

let asked = 0
/** Grows with every call, so that a test can wait until the app is done. */
export const callCount = (): number => asked

/** What the real server refuses a member: see team-rpc-gate.ts, team-mcp-servers.ts for MCP servers, and
 *  team-server-wide.ts for usage. */
export function isRefused({ method, params }: ServerCall): boolean {
  if (method === 'mcpServers.add') {
    const places = isObject(params) ? params.workspaces : undefined
    return !isObject(places) || places.later !== false
  }
  if (/^mcpServers\.(update|remove|set|sign(In\.start|Out))/.test(method)) {
    return !JSON.stringify(params ?? {}).includes(MIAS_MCP_SERVER)
  }
  if (method === 'usage.call') {
    const asked = isObject(params) ? String(params.method) : ''
    return !/:(getScanState|getDaily|getApiSpend)$/.test(asked)
  }
  return isRefusedToMembers(method)
}

/** `role` is null for a server without a team. The calls it gets land in the list that comes back. */
export function startServer(
  app: App,
  role: TeamRole | null,
  answers: Readonly<Record<string, unknown>> = {}
): ServerCall[] {
  const calls: ServerCall[] = []
  const known: Readonly<Record<string, unknown>> = {
    ...SERVER_ANSWERS,
    ...(role ? { 'team.me': me(role) } : {}),
    ...answers
  }
  const call = async (method: string, params?: unknown): Promise<RuntimeRpcResponse<unknown>> => {
    calls.push({ method, params })
    asked++
    if (method === 'status.get') {
      return status()
    }
    if (role === 'member' && isRefused({ method, params })) {
      return fail('forbidden', `Only team admins can do this (${method}).`)
    }
    return method in known
      ? { id: '1', ok: true, result: known[method], _meta: { runtimeId: 'team' } }
      : fail('unanswered', `The made-up server has no answer to ${method}.`)
  }
  const subscribe = async (method: string, params: unknown, respond: Respond) => {
    const response = await call(method, params)
    queueMicrotask(() => respond(response))
    return { unsubscribe: () => {}, sendBinary: () => true }
  }
  // A window wide enough for the sidebar.
  const size = new DOMRect(0, 0, 1280, 800)
  vi.spyOn(Element.prototype, 'getBoundingClientRect').mockReturnValue(size)
  // Shows every part of a page at once, instead of each when it is scrolled to.
  vi.stubGlobal('IntersectionObserver', undefined)
  // Links must not open, and nothing may reach a network.
  vi.stubGlobal('open', () => null)
  if (app === 'browser') {
    startBrowser(call, subscribe)
  } else {
    vi.stubGlobal('api', desktopApi(call, subscribe))
  }
  return calls
}

type Call = (method: string, params?: unknown) => Promise<RuntimeRpcResponse<unknown>>
type Subscribe = (method: string, params: unknown, respond: Respond) => Promise<unknown>

/** The browser's real way to its server, with the connection itself replaced. */
function startBrowser(call: Call, subscribe: Subscribe): void {
  const [endpoint] = SERVER.endpoints
  const saved: StoredWebRuntimeEnvironment = {
    ...SERVER,
    endpoints: [{ ...endpoint, kind: 'websocket', deviceToken: 'token', publicKeyB64: 'key' }]
  }
  localStorage.setItem('orca.web.runtimeEnvironment.v1', JSON.stringify(saved))
  vi.stubGlobal('__ORCA_WEB_CLIENT__', true)
  vi.stubGlobal('api', undefined)
  installWebPreloadApi()
  const connection = {
    call,
    subscribe: (method: string, params: unknown, { onResponse }: { onResponse: Respond }) =>
      subscribe(method, params, onResponse),
    close: () => {},
    statusOwner: { read: () => null, refresh: async () => status() }
  }
  Object.assign(webRuntimeState, { activeClient: connection, activeClientEnvironmentId: 'team' })
}

/** The desktop app's own answers: it passes on what is for the server and otherwise stays silent. */
function desktopApi(call: Call, subscribe: Subscribe): unknown {
  const own: Readonly<Record<string, () => unknown>> = {
    'runtimeEnvironments.getStatus': async () => status(),
    'runtimeEnvironments.getStatusSnapshots': async () => [],
    'runtimeEnvironments.list': async () => [SERVER],
    'session.listUnsavedServerFiles': async () => [],
    'settings.set': async () => APP_SETTINGS,
    'pty.management.restart': async () => ({ success: true })
  }
  return createFallbackProxy([], (path, args) => {
    const name = path.join('.')
    const [request, callbacks] = args
    const params = isObject(request) ? request : {}
    if (name === 'runtimeEnvironments.call') {
      return call(String(params.method), params.params)
    }
    if (name === 'runtimeEnvironments.subscribe') {
      const respond = isObject(callbacks) ? callbacks.onResponse : undefined
      return subscribe(String(params.method), params.params, (response) => {
        if (typeof respond === 'function') {
          respond(response)
        }
      })
    }
    if (name in own) {
      return own[name]()
    }
    if (/^on[A-Z]/.test(path.at(-1) ?? '')) {
      return () => {}
    }
    if (request === 'runtime:team') {
      return call(name, args.slice(1)).then((response) => {
        if (response.ok) {
          return response.result
        }
        throw new Error(response.error.message)
      })
    }
    return new Promise(() => {})
  })
}

export function stopServer(): void {
  Object.assign(webRuntimeState, { activeEnvironment: null, activeClient: null })
  manuallyDisconnectedEnvironmentIds.clear()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
  localStorage.clear()
}
