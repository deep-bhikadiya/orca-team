// The team's file can be full or busy when a terminal starts, and it can be read while one does. What the server
// knows of the start must survive that, and so must what an admin changes in the meantime.
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { TeamAccessService } from '../admin/team-access-service'
import { reloadTeamDirectory } from '../team-mode'
import { OTHER_PANE, PANE, SavedTeam, as, reopen, start } from './saved-panes.test-support'

let team: SavedTeam
beforeEach(async () => {
  vi.useFakeTimers()
  vi.spyOn(console, 'warn').mockImplementation(() => {})
  team = new SavedTeam()
  await team.startServer()
})
afterEach(() => {
  team.close()
  vi.useRealTimers()
  vi.restoreAllMocks()
})

const HOUR = 60 * 60_000
const sam = () => team.store.listUsers().find(({ id }) => id === team.id.sam)!

it("is written down as soon as the team's file can be written again", async () => {
  team.isFull = true
  as('mia', () => start('term_1'))
  as('ben', () => start('term_2', OTHER_PANE))
  // Mia opened another one there since. What an earlier one was must not come back.
  as('mia', () => start('term_3'))
  await vi.advanceTimersByTimeAsync(26 * HOUR)
  expect(team.store.listTerminalOwners()).toEqual([])
  team.isFull = false
  await vi.advanceTimersByTimeAsync(HOUR)
  expect(team.store.listTerminalOwners()).toEqual([
    expect.objectContaining({ handle: 'term_2', userId: team.id.ben, projectId: 'shop' }),
    expect.objectContaining({ handle: 'term_3', userId: team.id.mia, projectId: 'shop' })
  ])
})

it('does not come back over a later one of someone else when the team list is read again', async () => {
  team.isFull = true
  as('mia', () => start('term_1'))
  await vi.advanceTimersByTimeAsync(0)
  team.isFull = false
  team.store.revokeProjectAccess(team.id.mia, 'shop')
  await team.reload()
  expect(as('sam', () => start('term_2'))).toBe(team.id.sam)
  await vi.advanceTimersByTimeAsync(0)
  await team.reload()
  expect(team.directory.terminalInPane(PANE.leafId)).toBe('term_2')
  await vi.advanceTimersByTimeAsync(HOUR)
  expect(team.store.listTerminalOwners()).toEqual([
    // Hers was never written down, but that it was hers is.
    expect.objectContaining({ handle: 'term_2', userId: team.id.sam, wasAnothers: true })
  ])
  expect(team.directory.wasAnothersPane(PANE.leafId)).toBe(true)
})

it("the file keeps that a pane was someone else's by itself, whatever a later start says", () => {
  const inPane = { leafId: PANE.leafId, replace: true }
  for (const [handle, userId] of [
    ['term_1', team.id.mia],
    ['term_2', team.id.sam],
    ['term_3', team.id.sam]
  ] as const) {
    team.store.recordTerminalOwner({ handle, userId, ...inPane })
  }
  expect(team.store.listTerminalOwners().map(({ wasAnothers }) => wasAnothers)).toEqual([
    false,
    true,
    true
  ])
})

it('does not come back over a later one while an admin looks up who sees what', async () => {
  team.isFull = true
  as('ben', () => start('term_1', OTHER_PANE))
  as('mia', () => start('term_2'))
  await vi.advanceTimersByTimeAsync(0)
  team.isFull = false
  const file = team.file()
  const write = file.recordTerminalOwner
  file.recordTerminalOwner = async (started) => {
    if (started.handle === 'term_1') {
      // Hers starts again while the one before it in the list is written.
      as('mia', () => start('term_3'))
    }
    return write(started)
  }
  await accessService(file).listSessionAccess(sam())
  await vi.advanceTimersByTimeAsync(0)
  await team.reload()
  expect(team.directory.terminalInPane(PANE.leafId)).toBe('term_3')
})

it('keeps who started a terminal while the team list was being read', async () => {
  const [asked, started] = [Promise.withResolvers<void>(), Promise.withResolvers<void>()]
  const slow = team.file()
  slow.listTerminalOwners = async () => {
    const before = team.store.listTerminalOwners()
    asked.resolve()
    await started.promise
    return before
  }
  const reading = reloadTeamDirectory(team.directory, slow)
  await asked.promise
  as('mia', () => start('term_1'))
  started.resolve()
  await reading
  expect(await team.access('term_1')).toEqual({ owner: 'mia', mia: 'owner', ben: null })
  expect(team.directory.terminalInPane(PANE.leafId)).toBe('term_1')
})

const accessService = (store = team.file()) =>
  new TeamAccessService({
    store,
    reloadDirectory: () => {},
    noteProjects: () => {},
    unsavedStarts: () => team.directory.unsavedStarts(),
    isOwnChat: () => false
  })

it('shows an admin with whom a terminal is shared, also before its start is written down', async () => {
  as('mia', () => start('term_1'))
  await team.share('term_1', 'control')
  team.isFull = true
  await as('mia', () => reopen('term_2'))
  await expect(accessService().listSessionAccess(sam())).rejects.toThrow('disk full')
  team.isFull = false
  expect(await accessService().listSessionAccess(sam())).toContainEqual(
    expect.objectContaining({ userId: team.id.ben, agentSessionId: 'term_2', level: 'control' })
  )
})

it.each<[string, 'control' | null, (access: TeamAccessService) => Promise<unknown>, string | null]>(
  [
    [
      'shares',
      null,
      (access) =>
        access.grantSessionAccess(sam(), {
          userId: team.id.ben,
          terminal: 'term_2',
          level: 'view'
        }),
      'view'
    ],
    [
      'stops sharing',
      'control',
      (access) => access.revokeSessionAccess(sam(), team.id.ben, 'term_2'),
      null
    ]
  ]
)('an admin %s a terminal whose start is not written down yet', async (_what, was, change, is) => {
  as('mia', () => start('term_1'))
  if (was) {
    await team.share('term_1', was)
  }
  team.isFull = true
  await as('mia', () => reopen('term_2'))
  const access = accessService()
  // Said instead of lost later.
  await expect(change(access)).rejects.toThrow('disk full')
  team.isFull = false
  await change(access)
  await team.reload()
  const expected = { owner: 'mia', mia: 'owner', ben: is }
  expect(await team.access('term_2')).toEqual(expected)
  // The start is tried again by itself too, and must not undo it.
  await vi.advanceTimersByTimeAsync(HOUR)
  expect(await team.access('term_2')).toEqual(expected)
})
