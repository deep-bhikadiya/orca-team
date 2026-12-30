// A browser page can be open on somebody's own computer. That computer answers calls about it, so they never
// reach the method's own code. Mia has the project `login`, Ben has `billing`.
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, afterEach, beforeEach, expect, it } from 'vitest'
import type { OrcaRuntimeService } from '../../runtime/orca-runtime'
import { getRuntimeBrowserPageRegistry } from '../../runtime/browser/client-pages/runtime-browser-page-registry'
import { eraseRpcMethods } from '../../runtime/rpc/core'
import { RpcDispatcher } from '../../runtime/rpc/dispatcher'
import { loadAllRpcMethods } from '../../runtime/rpc/methods/rpc-method-registry'
import { callFrom, signInTeam, type Person } from '../attribution/signed-in-team.test-support'
import { setActiveTeamDirectory } from './team-directory'
import { setTeamOpenFolders } from './team-path-scope'

const ALL_RPC_METHODS = await loadAllRpcMethods()

const base = realpathSync(mkdtempSync(join(tmpdir(), 'orca-team-pages-')))
const folders: Record<string, string> = {
  login: join(base, 'login'),
  billing: join(base, 'billing')
}
for (const folder of Object.values(folders)) {
  mkdirSync(folder)
  writeFileSync(join(folder, 'report.pdf'), 'report')
}
afterAll(() => rmSync(base, { recursive: true, force: true }))

const PAGES: Record<string, string> = {
  'page-mia': `login::${folders.login}`,
  'page-ben': `billing::${folders.billing}`
}

/** The calls that somebody's own computer answered. */
let answered: string[]
let dispatcher: RpcDispatcher
beforeEach(() => {
  answered = []
  signInTeam({ projects: { mia: ['login'], ben: ['billing'] } })
  setTeamOpenFolders(async (project) => [folders[project] ?? base])
  // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: what these calls read of the server.
  const runtime = {
    parts: {
      host: { getRuntimeId: () => 'server' },
      catalog: {
        showManagedWorktree: async (selector: string) => {
          const project = Object.keys(folders).find((name) => selector === `path:${folders[name]}`)
          if (!project) {
            throw new Error('selector_not_found')
          }
          return { id: `${project}::${folders[project]}`, path: folders[project] }
        }
      },
      browser: {
        browserRpcRouting: {
          routeToClientPages: async (method: string) => {
            answered.push(method)
            return { handled: true, result: { done: true } }
          }
        }
      }
    }
  } as unknown as OrcaRuntimeService
  getRuntimeBrowserPageRegistry(runtime).getPage = (id) =>
    // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: only the workspace id is read.
    (PAGES[id] ? { workspaceId: PAGES[id] } : null) as never
  dispatcher = new RpcDispatcher({ runtime, methods: eraseRpcMethods(ALL_RPC_METHODS) })
})
afterEach(() => {
  setActiveTeamDirectory(null)
  setTeamOpenFolders(null)
})

/** 'answered', or the words the person is refused with. */
async function call(person: Person, method: string, params: object): Promise<string> {
  const answer = await dispatcher.dispatch(
    { id: '1', authToken: '', method, params },
    callFrom(person)
  )
  return answer.ok ? 'answered' : answer.error.message
}
const NOT_HERS = 'You do not have access to that project. Ask a team admin to add you.'

it("a member can't look at or act on a page in a project they don't have", async () => {
  for (const [method, rest] of [
    ['browser.screenshot', {}],
    ['browser.eval', { expression: 'document.title' }],
    ['browser.goto', { url: 'https://example.com' }]
  ] as const) {
    expect(await call('mia', method, { page: 'page-ben', ...rest }), method).toBe(NOT_HERS)
    // Any way to name the workspace counts, not only its id.
    const worktree = `path:${folders.billing}`
    expect(await call('mia', method, { worktree, ...rest }), method).toBe(NOT_HERS)
  }
  expect(answered).toEqual([])

  expect(await call('mia', 'browser.screenshot', { page: 'page-mia' })).toBe('answered')
  expect(await call('mia', 'browser.eval', { page: 'page-mia', expression: '1' })).toBe('answered')
  expect(await call('sam', 'browser.screenshot', { page: 'page-ben' })).toBe('answered')
})

it('puts only files of their own projects into a page, and saves only there', async () => {
  const outside = 'That file is not in a project folder that is open to you on this server.'
  const upload = (file: string) =>
    call('mia', 'browser.upload', { page: 'page-mia', element: '@e1', files: [file] })
  const download = (path: string) =>
    call('mia', 'browser.download', { page: 'page-mia', selector: '@e1', path })
  expect(await upload(join(folders.billing, 'report.pdf'))).toBe(outside)
  expect(await upload(join(base, 'settings.json'))).toBe(outside)
  expect(await download(join(folders.billing, 'saved.pdf'))).toBe(outside)
  expect(answered).toEqual([])

  expect(await upload(join(folders.login, 'report.pdf'))).toBe('answered')
  expect(await download(join(folders.login, 'saved.pdf'))).toBe('answered')
})
