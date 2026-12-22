import { mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, afterEach, expect, it } from 'vitest'
import type { RpcContext, RpcMethod } from '../../runtime/rpc/core'
import { setTeamOpenFolders, withTeamPathScope } from './team-path-scope'

const base = realpathSync(mkdtempSync(join(tmpdir(), 'orca-team-paths-')))
const [alpha, beta] = [join(base, 'alpha'), join(base, 'beta')]
mkdirSync(alpha)
mkdirSync(beta)
writeFileSync(join(beta, 'notes.txt'), 'secret')
symlinkSync(join(beta, 'notes.txt'), join(alpha, 'link.txt'))
symlinkSync(beta, join(alpha, 'folder'))
afterAll(() => rmSync(base, { recursive: true, force: true }))
afterEach(() => setTeamOpenFolders(null))

const member = { projects: () => new Set(['a']), has: (project?: string) => project === 'a' }
// oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: the scope reads only these fields.
const context = {
  runtime: { showManagedWorktree: async () => ({ path: alpha }) }
} as unknown as RpcContext

function call(name: string, params: Record<string, unknown>): Promise<unknown> {
  // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: the scope reads only these fields.
  const method = { name, handler: async () => 'done' } as unknown as RpcMethod
  return Promise.resolve(
    withTeamPathScope(method, member).handler({ worktree: 'id:a::/x', ...params }, context)
  )
}

it('follows links, and refuses what leaves the open folders', async () => {
  expect(await call('files.read', { relativePath: 'link.txt' })).toBe('done')
  setTeamOpenFolders(async (project) => (project === 'a' ? [alpha] : []))
  expect(await call('files.read', { relativePath: 'new.txt' })).toBe('done')
  for (const [name, params] of [
    ['files.read', { relativePath: 'link.txt' }],
    ['files.write', { relativePath: 'folder/new.txt' }],
    ['files.copy', { sourceRelativePath: 'folder/notes.txt', destinationRelativePath: 'x' }],
    ['git.diff', { filePath: 'link.txt' }],
    ['git.discard', { filePath: 'folder/notes.txt' }],
    ['files.readTerminalArtifact', { absolutePath: join(beta, 'notes.txt') }],
    ['files.browseServerDir', { path: beta }],
    ['agentSession.send', { attachments: [{ path: `file://${beta}/notes.txt` }] }],
    ['repo.add', { path: '/etc' }]
  ] as const) {
    await expect(call(name, params), name).rejects.toMatchObject({ code: 'forbidden' })
  }
  // The link itself is the member's to stage or delete.
  expect(await call('git.stage', { filePath: 'link.txt' })).toBe('done')
  expect(await call('files.delete', { relativePath: 'link.txt' })).toBe('done')
})

it('refuses a workspace whose folder is not open', async () => {
  setTeamOpenFolders(async () => [])
  await expect(call('files.list', {})).rejects.toMatchObject({ code: 'forbidden' })
})
