// A private terminal ends with the server's container. When its tab opens again it must still be its person's
// and shared as it was, whoever opens the tab first. What the server works with and what the team's file says must
// be the same.
import { afterEach, beforeEach, expect, it } from 'vitest'
import {
  OTHER_PANE,
  PANE,
  SavedTeam,
  THEIRS,
  as,
  reopen,
  start,
  type Name
} from './saved-panes.test-support'
import { paneWithSettings, savedForCaller, savedForPane, startSavedPane } from './team-saved-panes'

let team: SavedTeam
beforeEach(async () => {
  team = new SavedTeam()
  await team.startServer()
})
afterEach(() => team.close())

it("stays its person's and shared as it was when a colleague opens the tab first", async () => {
  expect(as('mia', () => start('term_1'))).toBe(team.id.mia)
  await team.share('term_1', 'view')
  await team.startServer()

  expect(await as('ben', () => reopen('term_2'))).toEqual({ runsAs: team.id.mia, mayUse: false })
  expect(await team.access('term_2')).toEqual({ owner: 'mia', mia: 'owner', ben: 'view' })
  expect(team.directory.terminalInPane(PANE.leafId)).toBe('term_2')

  // Once more, now by herself: what was shared goes along each time.
  await team.startServer()
  expect(await as('mia', () => reopen('term_3'))).toEqual({ runsAs: team.id.mia, mayUse: true })
  expect(await team.access('term_3')).toEqual({ owner: 'mia', mia: 'owner', ben: 'view' })
  // The log says what people did. Ben started nothing.
  expect(team.startsInLog()).toEqual(['mia for mia', 'mia for mia'])
})

it("stays its person's when the server or an admin starts it again", async () => {
  as('mia', () => start('term_1'))
  await team.startServer()
  // Agents that were working go on by themselves when the server is back.
  expect(await reopen('term_2')).toMatchObject({ runsAs: team.id.mia })
  expect(await as('sam', () => reopen('term_3'))).toEqual({ runsAs: team.id.mia, mayUse: true })
  expect(await team.access('term_3')).toEqual({ owner: 'mia', mia: 'owner', ben: null })
  // Nobody asked for the first of the two.
  expect(team.startsInLog()).toEqual(['mia for mia', 'sam for mia'])
})

it('lets nobody but those who may type in it start something else there', async () => {
  as('mia', () => start('term_1'))
  await team.share('term_1', 'view')
  await team.startServer()
  expect(() => as('ben', () => start('term_2'))).toThrow(THEIRS)
  expect(await team.access('term_2')).toEqual({ owner: undefined, mia: null, ben: null })
  await team.share('term_1', 'control')
  expect(as('ben', () => start('term_2'))).toBe(team.id.mia)
  expect(await team.access('term_2')).toEqual({ owner: 'mia', mia: 'owner', ben: 'control' })
  // The log says who did it, and for whom.
  expect(team.startsInLog()).toEqual(['mia for mia', 'ben for mia'])
})

it("does not take over a colleague's terminal when a call is sent again for another pane", async () => {
  as('mia', () => start('term_1'))
  as('ben', () => start('term_2', OTHER_PANE))
  expect(() => as('ben', () => start('term_1', OTHER_PANE))).toThrow(THEIRS)
  expect(await team.access('term_1')).toEqual({ owner: 'mia', mia: 'owner', ben: null })
  expect(as('ben', () => start('term_2', OTHER_PANE))).toBe(team.id.ben)
})

it('does not share it again with someone whose access an admin ended', async () => {
  as('mia', () => start('term_1'))
  await team.share('term_1', 'control')
  await as('mia', () => reopen('term_2'))
  team.store.revokeSessionAccess(team.id.ben, 'term_2')
  await team.reload()
  // A pane that slept wakes under its old name, one that ended gets a new one.
  await as('mia', () => reopen('term_2'))
  expect(await team.access('term_2')).toEqual({ owner: 'mia', mia: 'owner', ben: null })
  await as('mia', () => reopen('term_3'))
  expect(await team.access('term_3')).toEqual({ owner: 'mia', mia: 'owner', ben: null })
})

it.each([
  ['left the team', () => team.store.setUserStatus(team.id.mia, 'suspended', team.id.olivia)],
  ['lost the project', () => team.store.revokeProjectAccess(team.id.mia, 'shop')]
])(
  'goes to the admin who opens it once its person %s, and is no longer shared',
  async (_why, end) => {
    as('mia', () => start('term_1'))
    await team.share('term_1', 'view')
    end()
    await team.startServer()
    await expect(as('ben', () => reopen('term_2'))).rejects.toThrow(THEIRS)
    expect(await as('sam', () => reopen('term_2'))).toEqual({ runsAs: team.id.sam, mayUse: true })
    expect(await team.access('term_2')).toEqual({ owner: 'sam', mia: null, ben: null })
  }
)

it('knows a terminal from before the update that slept, and gives any other to who opens it', async () => {
  as('mia', () => start('term_1', {}))
  await team.share('term_1', 'view')
  await team.startServer()
  expect(team.directory.terminalInPane(PANE.leafId)).toBeUndefined()
  await expect(as('ben', async () => start('term_1'))).rejects.toThrow(THEIRS)
  expect(as('mia', () => start('term_1'))).toBe(team.id.mia)
  expect(await team.access('term_1')).toEqual({ owner: 'mia', mia: 'owner', ben: 'view' })
  expect(team.store.listTerminalOwners()).toEqual([
    expect.objectContaining({ handle: 'term_1', leafId: PANE.leafId, projectId: 'shop' })
  ])

  // Without a person's word the server can't know whose it is, so this one is still for who opens it.
  expect(start('term_8', OTHER_PANE)).toBe(team.id.olivia)
  expect(team.directory.terminalInPane(OTHER_PANE.leafId)).toBeUndefined()
  expect(as('ben', () => start('term_9', OTHER_PANE))).toBe(team.id.ben)
  expect(team.directory.terminalInPane(OTHER_PANE.leafId)).toBe('term_9')
})

it('is not shared any more with someone who lost the project before it ended', async () => {
  as('mia', () => start('term_1'))
  await team.share('term_1', 'control')
  team.store.revokeProjectAccess(team.id.ben, 'shop')
  await team.startServer()
  expect(await team.access('term_1')).toEqual({ owner: 'mia', mia: 'owner', ben: null })
  expect(await as('mia', () => reopen('term_2'))).toMatchObject({ runsAs: team.id.mia })
  expect(await team.access('term_2')).toEqual({ owner: 'mia', mia: 'owner', ben: null })
})

const SAVED = {
  paneKey: `tab:${PANE.leafId}`,
  worktreeId: PANE.worktreeId,
  launchConfig: { agentCommand: 'claude --verbose' },
  providerSession: {
    key: 'session_id' as const,
    id: 'conversation-1',
    permissionMode: 'bypassPermissions',
    cwd: '/home/mia/elsewhere'
  }
}
const ONLY_THE_CONVERSATION = {
  ...SAVED,
  launchConfig: undefined,
  providerSession: { key: 'session_id', id: 'conversation-1' }
}

it("goes on with its person's own settings only as that person", async () => {
  const goesOnWith: unknown[] = []
  const open = (name: Name, handle = 'term_1') =>
    as(name, () =>
      startSavedPane(PANE, async () => {
        goesOnWith.push(savedForPane(SAVED, SAVED))
        start(handle)
      })
    )
  as('mia', () => start('term_1'))
  await open('mia')
  await open('sam')
  await open('ben')
  expect(goesOnWith.splice(0)).toEqual([SAVED, SAVED, SAVED])
  // A colleague who goes on with her conversation in a pane of their own.
  expect(as('ben', () => savedForCaller(SAVED, SAVED))).toEqual(ONLY_THE_CONVERSATION)
  // In her pane it goes on as her, also when somebody else restarts it.
  expect(as('sam', () => savedForPane(SAVED, SAVED))).toEqual(SAVED)
  expect(as('ben', () => paneWithSettings(SAVED.paneKey))).toBeNull()
  expect(as('mia', () => paneWithSettings(SAVED.paneKey))).toBe(SAVED.paneKey)

  // Whoever has the pane after her doesn't get them either, not even later when it has long been theirs.
  team.store.revokeProjectAccess(team.id.mia, 'shop')
  await team.reload()
  await open('sam')
  await open('sam', 'term_2')
  await team.startServer()
  await open('sam', 'term_3')
  expect(await team.access('term_3')).toEqual({ owner: 'sam', mia: null, ben: null })
  expect(goesOnWith).toEqual([ONLY_THE_CONVERSATION, ONLY_THE_CONVERSATION, ONLY_THE_CONVERSATION])
  expect(as('sam', () => paneWithSettings(SAVED.paneKey))).toBeNull()
})

it('goes on in the folder its agent was in, when that is part of the workspace', () => {
  as('mia', () => start('term_1'))
  const folderFor = (cwd: string) =>
    as('ben', () => savedForCaller({ providerSession: { ...SAVED.providerSession, cwd } }, SAVED))
      .providerSession.cwd
  expect(folderFor('/work/shop/docs')).toBe('/work/shop/docs')
  expect(folderFor('/work/shopping')).toBeUndefined()
  expect(folderFor('/work/shop/../payroll')).toBeUndefined()
})

it.each(['term_1', 'term_2'])(
  'waits for an admin once its person lost the project, and the server does not start %s by itself',
  async (handle) => {
    // Agent Sleep keeps the old handle, any other restart gets a new one.
    as('mia', () => start('term_1'))
    team.store.revokeProjectAccess(team.id.mia, 'shop')
    await team.startServer()
    await expect(reopen(handle)).rejects.toThrow('It starts when an admin opens it.')
    // The same when the server restarts what still runs in it.
    expect(() => start(handle)).toThrow('It starts when an admin opens it.')
    expect(await as('sam', () => reopen(handle))).toEqual({ runsAs: team.id.sam, mayUse: true })
    expect(await team.access(handle)).toEqual({ owner: 'sam', mia: null, ben: null })
  }
)
