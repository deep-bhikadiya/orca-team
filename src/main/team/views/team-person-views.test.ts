import { mkdtempSync } from 'node:fs'
import { rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { getDefaultUIState } from '../../../shared/orca-profiles/constants'
import { TeamPersonViews } from './team-person-views'

const dirs: string[] = []
afterEach(async () => {
  await Promise.all(dirs.splice(0).map((dir) => rm(dir, { recursive: true, force: true })))
})

describe('view settings on a team server', () => {
  it('starts each person with the defaults, keeps theirs, and shares only the board', async () => {
    const folder = mkdtempSync(join(tmpdir(), 'orca-team-views-'))
    dirs.push(folder)
    const server = {
      ...getDefaultUIState(),
      activeView: 'settings' as const,
      lastActiveRepoId: 'not-theirs',
      workspaceStatuses: [{ id: 'todo', label: 'Everyone sees this' }]
    }
    const views = new TeamPersonViews(folder)
    await views.load()

    expect(views.read('mia', server)).toMatchObject({
      activeView: getDefaultUIState().activeView,
      lastActiveRepoId: null,
      workspaceStatuses: server.workspaceStatuses
    })

    const forServer = views.write('mia', {
      activeView: 'tasks',
      lastActiveRepoId: 'hers',
      browserKagiSessionLink: 'https://kagi.com/search?token=secret',
      workspaceStatuses: []
    })
    expect(forServer).toEqual({ workspaceStatuses: [] })
    expect(views.read('ben', server).lastActiveRepoId).toBeNull()

    await vi.waitFor(async () => {
      const restarted = new TeamPersonViews(folder)
      await restarted.load()
      const mine = restarted.read('mia', server)
      expect(mine).toMatchObject({ activeView: 'tasks', lastActiveRepoId: 'hers' })
      expect(JSON.stringify(mine)).not.toContain('token=secret')
    })
  })
})
