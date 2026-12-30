import { vi } from 'vitest'
import { publicRuntimeEnvironment } from '@/runtime/rpc/testing/paired-runtime-environment-test-fixture'
import { createCompatibleRuntimeStatusResponse } from '@/runtime/rpc/testing/runtime-compatibility-test-fixture'
import { noteTeamMemberHost } from '@/runtime/team/team-admins-only'
import { forgetTeamPictures } from '@/components/team-people/team-pictures'
import { noteTeamProjectPlaces } from '@/runtime/team/team-project-places'
import { forgetTeamWorkspaceMakers } from '@/components/team-people/team-workspace-makers'
import { useAppStore } from '@/store'
import { createFallbackProxy, getFallbackResult } from '@/web/preload-api/web-fallback-api'
import type { RuntimeRpcResponse } from '../../../../shared/remote-runtime/rpc/runtime-rpc-envelope'
import type { TeamRole } from '../../../../shared/team/team-records'
import { TEAM_ADMIN_CHOICES } from '../../../../shared/team/team-role-permissions'
import type { TeamMe } from '../settings/team/team-client'

export const TEAM_SERVER = { kind: 'environment', environmentId: 'team' } as const
export type ServerCall = { method: string; params: unknown }
/** For what Orca loads only once it is opened, such as a menu or a dialog. */
export const SLOWLY = { timeout: 10_000 }

/** `team.me` for Mia. */
export function mia(role: TeamRole, more: Partial<TeamMe> = {}): TeamMe {
  return {
    user: {
      id: 'user-mia',
      email: 'mia@example.com',
      displayName: 'Mia',
      gitName: null,
      gitEmail: null,
      role,
      status: 'active',
      hasPassword: true,
      createdAt: 0,
      updatedAt: 0,
      lastSignInAt: null
    },
    permissions: role === 'member' ? [] : [...TEAM_ADMIN_CHOICES],
    ...more
  }
}

type StreamCallbacks = { onResponse: (response: RuntimeRpcResponse<unknown>) => void }

/**
 * A desktop window that is paired with one server. The server gives these answers, or what they return
 * for the call's params, and refuses every other call. A subscription gets its answer as the first
 * event. Returns the calls the server gets, in order.
 */
export function openWindowOnServer(answers: Record<string, unknown>): ServerCall[] {
  const calls: ServerCall[] = []
  const call = async ({ method, params }: ServerCall): Promise<RuntimeRpcResponse<unknown>> => {
    if (method === 'status.get') {
      return createCompatibleRuntimeStatusResponse('team')
    }
    calls.push({ method, params })
    const answer = answers[method]
    return answer === undefined
      ? {
          id: '1',
          ok: false,
          error: { code: 'method_not_found', message: `Unknown method: ${method}` },
          _meta: { runtimeId: 'team' }
        }
      : {
          id: '1',
          ok: true,
          result: await (typeof answer === 'function' ? answer(params) : answer),
          _meta: { runtimeId: 'team' }
        }
  }
  vi.stubGlobal(
    'api',
    createFallbackProxy([], (path, args) => {
      if (path.join('.') === 'runtimeEnvironments.call') {
        // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: the bridge's one argument for this method.
        return call(args[0] as ServerCall)
      }
      if (path.at(-1) === 'subscribe') {
        if (path[0] === 'runtimeEnvironments') {
          // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: the bridge's two arguments for this method.
          const [request, { onResponse }] = args as [ServerCall, StreamCallbacks]
          if (request.method in answers) {
            void call(request).then(onResponse)
          }
        }
        return Promise.resolve({ unsubscribe: () => {}, sendBinary: () => {} })
      }
      return getFallbackResult(path, args)
    })
  )
  useAppStore.setState({
    runtimeEnvironments: [publicRuntimeEnvironment({ id: 'team', name: 'Team server' })]
  })
  return calls
}

export function closeWindow(): void {
  noteTeamMemberHost(TEAM_SERVER, false)
  noteTeamProjectPlaces(TEAM_SERVER, undefined)
  forgetTeamPictures()
  forgetTeamWorkspaceMakers()
  vi.unstubAllGlobals()
  useAppStore.setState(useAppStore.getInitialState(), true)
}
