import { afterEach, expect, it, vi } from 'vitest'
import { TabWorkspaceMoves } from '../../runtime/workspace-layout/tab-workspace-moves'
import { signInTeam } from '../attribution/signed-in-team.test-support'
import { setActiveTeamDirectory } from './team-directory'

afterEach(() => setActiveTeamDirectory(null))

/** Moves a tab as the server does, and says whether that was let through. */
async function move(kind: 'agent-session' | 'browser', from: string, to: string) {
  const moveChat = vi.fn(async () => 'moved')
  const no = (): boolean => false
  const deps = {
    catalog: {
      resolveWorkspaceIdentity: (id: string) => id,
      worktreeCatalog: { fromId: () => ({}) }
    },
    chats: () => ({ workspaceChatRecords: { moveChat } }),
    restarts: () => ({}),
    sessions: { isRemovingTabWorkspace: no },
    window: { windowOwnership: { isArchivedWorkspace: no, isBotHomeTab: no } }
  }
  const tab = { id: 'tab', entityId: 'chat', kind }
  const moves = new TabWorkspaceMoves(
    // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: what a move of one idle tab reads.
    deps as unknown as ConstructorParameters<typeof TabWorkspaceMoves>[0],
    // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: a move reads only these fields.
    { tabOf: () => tab as never, activeGroupOf: () => undefined }
  )
  const answer = await moves.apply(
    {
      type: 'moveTabToWorkspace',
      workspace: from,
      toWorkspace: to,
      tabs: [{ tabId: 'tab', newTabId: 'tab', newEntityId: 'chat' }]
    },
    undefined,
    // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: only `ok` is read here.
    async () => ({ ok: true }) as never
  )
  const wasRecorded = moveChat.mock.calls.length > 0
  return answer.ok ? 'moved' : `${answer.code}${wasRecorded ? ', but its record moved' : ''}`
}

it('a chat stays in its project, whoever moves its tab', async () => {
  signInTeam()
  expect(await move('agent-session', 'shop::/work/shop', 'site::/work/site')).toBe('tab_stays')
  expect(await move('agent-session', 'worktree:shop::/work/shop', 'folder:notes')).toBe('tab_stays')
  expect(await move('agent-session', 'shop::/work/shop', 'shop::/work/copy')).toBe('moved')
  expect(await move('browser', 'shop::/work/shop', 'site::/work/site')).toBe('moved')
})

it('a chat may go to another project where there is no team', async () => {
  expect(await move('agent-session', 'shop::/work/shop', 'site::/work/site')).toBe('moved')
})
