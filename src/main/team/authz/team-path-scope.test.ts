import { mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, afterEach, expect, it } from 'vitest'
import { installFakeAppEnvironment } from '../../../../config/scripts/test-runtime/environment/vitest-host-ports-setup'
import { nativeChatScratchFolderFor } from '../../native-chat/conversation-files/native-chat-scratch-folder'
import { initOrcaProfilePaths } from '../../orca-profiles/profile-storage-paths'
import { MobileMarkdownTabs } from '../../runtime/files/paths/runtime-markdown-tab-operations'
import type { RpcContext, RpcMethod } from '../../runtime/rpc/core'
import { setTeamOpenFolders, withTeamPathScope } from './team-path-scope'

const base = realpathSync(mkdtempSync(join(tmpdir(), 'orca-team-paths-')))
const [alpha, beta] = [join(base, 'alpha'), join(base, 'beta')]
mkdirSync(alpha)
mkdirSync(beta)
writeFileSync(join(beta, 'notes.txt'), 'secret')
symlinkSync(join(beta, 'notes.txt'), join(alpha, 'link.txt'))
symlinkSync(beta, join(alpha, 'folder'))

installFakeAppEnvironment({ getPath: () => base })
initOrcaProfilePaths()
const [own, others] = ['chat-a', 'chat-b'].map((chat) => nativeChatScratchFolderFor(base, chat))
for (const folder of [own, others]) {
  mkdirSync(folder, { recursive: true })
}
symlinkSync(beta, join(own, 'beta'))
symlinkSync(alpha, join(own, 'alpha'))
symlinkSync(others, join(own, 'chat'))
const chats = [
  { sessionId: 'chat-a', location: { workspaceId: 'a::/x' } },
  { sessionId: 'chat-b', location: { workspaceId: 'b::/x' } },
  { sessionId: 'fork', location: { workspaceId: 'a::/x' }, forkedFrom: { sessionId: 'chat-a' } }
]
const store = {
  listConversations: () => chats,
  getConversation: (id: string) => chats.find(({ sessionId }) => sessionId === id) ?? null
}

afterAll(() => rmSync(base, { recursive: true, force: true }))
afterEach(() => setTeamOpenFolders(null))

const member = {
  projects: () => new Set(['a']),
  has: (project?: string) => project === 'a',
  terminal: () => null
}
/** Tabs that the member's own app made, each with the file it was told to show. */
const MARKDOWN_TABS = [
  'README.md',
  '../beta/notes.txt',
  '../beta/none.md',
  'link.txt',
  '../../../etc/passwd'
].map((id) => ({
  id,
  type: 'markdown',
  mode: 'edit',
  language: 'markdown',
  filePath: join(alpha, id)
}))
// oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: a tab's file is looked up in these fields alone.
const mobileMarkdownTabs = new MobileMarkdownTabs({
  resolveWorktreeId: async () => 'a::/x',
  getSnapshot: () => ({ tabs: MARKDOWN_TABS }),
  disk: {
    getWorkspaceSessionForWorktree: () => ({ openFilesByWorktree: { 'a::/x': MARKDOWN_TABS } })
  }
} as unknown as ConstructorParameters<typeof MobileMarkdownTabs>[0])
// oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: the scope reads only these fields.
const context = {
  runtime: {
    parts: {
      catalog: {
        showManagedWorktree: async (selector: string) => {
          if (selector !== 'id:a::/x') {
            throw new Error('selector_not_found')
          }
          return { path: alpha }
        }
      },
      commands: {
        resolveRuntimeFileTarget: async (selector: string) => {
          if (selector !== 'id:global-floating-terminal') {
            throw new Error('selector_not_found')
          }
          return { worktree: { path: base } }
        },
        mobileMarkdownTabs
      },
      host: { openAgentSessionRecordStore: async () => store },
      tabs: { callerTabLists: { selectorOf: async (workspace: string) => workspace } }
    }
  }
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
    ['agentSession.send', { attachments: [{ path: `file://${beta}/notes.txt` }] }],
    ['repo.add', { path: '/etc' }]
  ] as const) {
    await expect(call(name, params), name).rejects.toMatchObject({ code: 'forbidden' })
  }
  // The link itself is the member's to stage or delete.
  expect(await call('git.stage', { filePath: 'link.txt' })).toBe('done')
  expect(await call('files.delete', { relativePath: 'link.txt' })).toBe('done')
})

it('opens the file of a Markdown tab only in the open folders, whatever the tab was made to show', async () => {
  setTeamOpenFolders(async () => [alpha])
  for (const name of ['markdown.readTab', 'markdown.saveTab']) {
    expect(await call(name, { tabId: 'README.md' }), name).toBe('done')
    // Also one that isn't there: the answer must not tell her which files other projects have.
    for (const { id: tabId } of MARKDOWN_TABS.slice(1)) {
      await expect(call(name, { tabId }), `${name} ${tabId}`).rejects.toMatchObject({
        code: 'forbidden'
      })
    }
  }
})

it('refuses a workspace whose folder is not open', async () => {
  setTeamOpenFolders(async () => [])
  await expect(call('files.list', {})).rejects.toMatchObject({ code: 'forbidden' })
})

it("opens a chat's scratch folder only for the chat's project, and follows links out of it", async () => {
  setTeamOpenFolders(async (project) => (project === 'a' ? [alpha] : []))
  const worktree = `path:${own}`
  expect(await call('files.read', { worktree, relativePath: 'page.html' })).toBe('done')
  expect(await call('files.read', { worktree, relativePath: 'alpha/new.txt' })).toBe('done')
  for (const [name, params] of [
    ['files.read', { worktree, relativePath: 'beta/notes.txt' }],
    ['files.write', { worktree, relativePath: 'beta/notes.txt' }],
    ['files.readDir', { worktree, relativePath: 'chat' }],
    ['files.readDir', { worktree: `path:${others}`, relativePath: '' }],
    ['files.readChatImage', { path: join(others, 'x.png') }],
    ['files.readChatImage', { path: join(own, '..') }]
  ] as const) {
    await expect(call(name, params), name).rejects.toMatchObject({ code: 'forbidden' })
  }
})

it('never opens files in a workspace it could not check', async () => {
  setTeamOpenFolders(async () => [alpha])
  await expect(
    call('files.readDir', { worktree: 'id:global-floating-terminal', relativePath: '' })
  ).rejects.toMatchObject({ code: 'forbidden' })
  await expect(call('files.read', { worktree: 'name:gone', relativePath: 'x' })).rejects.toThrow(
    'selector_not_found'
  )
  // A terminal outside any project still finds a project's file.
  const terminal = { worktree: 'id:global-floating-terminal', cwd: alpha, pathText: 'x.txt' }
  expect(await call('files.resolveTerminalPath', terminal)).toBe('done')
})

it("shows a chat's page only images the member may open, however they are spelled", async () => {
  setTeamOpenFolders(async (project) => (project === 'a' ? [alpha] : []))
  const image = (src: string, chat: Record<string, string> = { sessionId: 'chat-a' }) =>
    call('agentSession.readVisualImage', { worktree: undefined, ...chat, src })
  expect(await image('chart.png')).toBe('done')
  expect(await image(join(alpha, 'design.png'))).toBe('done')
  const denied = { ok: false, error: 'denied' }
  expect(await image(join(beta, 'design.png'))).toEqual(denied)
  expect(await image(`file://${beta}/design.png`)).toEqual(denied)
  expect(await image(encodeURIComponent(join(beta, 'design.png')))).toEqual(denied)
  expect(await image('beta/design.png')).toEqual(denied)
  expect(await image('beta/design.png', { sessionId: 'fork' })).toEqual(denied)
  expect(await image('chart.png', { scratchFolder: `path:${others}` })).toEqual(denied)
})
