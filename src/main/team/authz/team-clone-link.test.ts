import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import type { OrcaRuntimeService } from '../../runtime/orca-runtime'
import type { RpcContext, RpcMethod } from '../../runtime/rpc/core'
import { RpcDispatcher } from '../../runtime/rpc/dispatcher'
import { loadAllRpcMethods } from '../../runtime/rpc/methods/rpc-method-registry'
import { noClientBrowserPages } from '../../runtime/rpc/testing/no-client-browser-pages.test-fixtures'
import { setTeamRuntime, type TeamRuntime } from '../admin/team-runtime'
import { TeamDirectory, setActiveTeamDirectory } from './team-directory'
import { EVERY_METHOD, textFields } from './team-method-census.test-support'
import { admitTeamProjectCall } from './team-project-scope'

const ALL_RPC_METHODS = await loadAllRpcMethods()

const owner = { id: 'owner' }
const linkClone = vi.fn(async (_actor: unknown, _project: string, _address: string) => {})

beforeEach(() => {
  linkClone.mockReset()
  setActiveTeamDirectory(new TeamDirectory())
  // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: a clone reaches nothing else.
  setTeamRuntime({
    store: { getOwner: async () => owner },
    repositories: { linkClone }
  } as unknown as TeamRuntime)
})
afterEach(() => {
  setActiveTeamDirectory(null)
  setTeamRuntime(null)
})

/** Names the new project in both ways Orca's calls do. */
const ANSWER = { repo: { id: 'new' }, result: { repo: { id: 'new' } } }

/** As the owner, whose calls no project rule holds back. */
async function call(name: string, params: object): Promise<unknown> {
  // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: a minimal unary method.
  const method = { name, handler: async () => ANSWER } as unknown as RpcMethod
  const admitted = admitTeamProjectCall({ kind: 'owner' }, method, params)
  if ('refusal' in admitted) {
    throw new Error('refused')
  }
  // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: the method above reads neither.
  return admitted.method.handler(params as never, {} as RpcContext)
}

const url = 'https://github.com/example/app'
const APP = { id: 'app', path: '/work/app', displayName: 'app' }

it.each([
  ['repo.clone', {}],
  ['repo.cloneCancellable', { operationId: '11111111-1111-4111-8111-111111111111' }],
  ['projectHostSetup.clone', { projectId: 'app', hostId: 'local' }]
])('links the project to its repository when it comes through %s', async (method, more) => {
  // Orca's own calls; only the git clone itself is left out.
  const runtime = {
    parts: {
      browser: noClientBrowserPages,
      host: { getRuntimeId: () => 'server', requireStore: () => ({ getSettings: () => null }) }
    },
    cloneRepo: async () => APP,
    cloneRepoForDevice: async () => APP,
    setupProjectClone: async () => ({ project: { id: 'app' }, setup: {}, repo: APP })
  }
  const dispatcher = new RpcDispatcher({
    // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: a clone reaches nothing else.
    runtime: runtime as unknown as OrcaRuntimeService,
    methods: ALL_RPC_METHODS
  })
  const answer = await dispatcher.dispatch(
    { id: '1', authToken: '', method, params: { url, destination: '/work', ...more } },
    { callerScope: { kind: 'owner' }, pairedDeviceId: 'laptop' }
  )
  expect(answer).toMatchObject({ ok: true })
  expect(linkClone.mock.calls).toEqual([[owner, 'app', url]])
})

it('links the repository that a pasted web page is about, which is the one Orca clones', async () => {
  await call('repo.clone', { url: ` ${url}/tree/main`, destination: '/work' })
  expect(linkClone.mock.calls).toEqual([[owner, 'new', url]])
})

// Written by hand on purpose: a call that Orca adds to clone something must link what it brought, or be named
// here because it brings no project.
const BRINGS_NO_PROJECT = [
  'browser.tabProfileClone',
  'repo.checkCloneTarget',
  'repo.cloneCancel',
  'repo.cloneProgress'
]

it('knows every call that can clone a repository', async () => {
  const unlinked: string[] = []
  for (const { name, params } of EVERY_METHOD) {
    const fields = textFields(params)
    if (/clone/i.test(name) || (fields.includes('url') && fields.includes('destination'))) {
      linkClone.mockClear()
      await call(name, { url, destination: '/work' })
      if (linkClone.mock.calls.length === 0) {
        unlinked.push(name)
      }
    }
  }
  expect(
    unlinked.toSorted(),
    'Does the new call bring a project? Then add it to CLONES in team-clone-link.ts and to CREATIONS in team-project-creation.ts.'
  ).toEqual(BRINGS_NO_PROJECT)
})

it('keeps the clone when it can not be linked, and links nothing for other calls', async () => {
  const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
  linkClone.mockRejectedValueOnce(new Error('no account'))
  expect(await call('repo.clone', { url: 'x' })).toBe(ANSWER)
  expect(warn).toHaveBeenCalled()
  linkClone.mockClear()
  await call('repo.add', { url: 'x', path: '/w' })
  expect(linkClone).not.toHaveBeenCalled()
  warn.mockRestore()
})
