// The app reads and saves its view settings (widths, filters, what it has shown already) with the ui.*
// calls. On a team server each of them must reach the caller's own settings, or everybody would keep
// rearranging the owner's Orca.
import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { expect, it, vi } from 'vitest'
import { z } from 'zod'
import { root } from '../../runtime/agent-session/lifecycle/structured-agent-session-tab-authority.test-support'
import { MIA, SAM, startTeamServer, type Connection } from '../team-server-people.test-support'
import { TeamPersonViews, setTeamPersonViews } from './team-person-views'

const View = z.object({
  ui: z.looseObject({
    sidebarWidth: z.number(),
    rightSidebarWidth: z.number(),
    workspaceStatuses: z.array(z.looseObject({ label: z.string() })).optional(),
    featureInteractions: z.record(z.string(), z.unknown()).optional()
  })
})

type Caller = Pick<Connection, 'call'>
async function viewOf(person: Caller) {
  const { ui } = View.parse(await person.call('ui.get'))
  return {
    left: ui.sidebarWidth,
    right: ui.rightSidebarWidth,
    board: ui.workspaceStatuses?.map((status) => status.label),
    hasUsedTasks: 'tasks' in (ui.featureInteractions ?? {})
  }
}

it(
  'people change their own view of Orca, and only the board is shared',
  async () => {
    const team = await startTeamServer()
    const folder = join(root, 'views')
    setTeamPersonViews(new TeamPersonViews(folder))
    const { owner } = team
    const [mia, sam] = [await team.connect(MIA), await team.connect(SAM)]
    await owner.call('ui.set', { sidebarWidth: 300, rightSidebarWidth: 500 })
    const board = [
      { id: 'todo', label: 'Seeds' },
      { id: 'done', label: 'Harvested' }
    ]

    await mia.call('ui.set', { sidebarWidth: 400, workspaceStatuses: board })
    await mia.call('ui.set', { rightSidebarWidth: 450 })
    await mia.call('ui.recordFeatureInteraction', 'tasks')
    await sam.call('ui.set', { sidebarWidth: 320 })
    // A change that also trusts a project's scripts, as an admin may, takes another way through the server.
    await sam.call('ui.set', { rightSidebarWidth: 420, trustedOrcaHooks: {} })

    const labels = ['Seeds', 'Harvested']
    expect({ owner: await viewOf(owner), mia: await viewOf(mia), sam: await viewOf(sam) }).toEqual({
      owner: { left: 300, right: 500, board: labels, hasUsedTasks: false },
      mia: { left: 400, right: 450, board: labels, hasUsedTasks: true },
      sam: { left: 320, right: 420, board: labels, hasUsedTasks: false }
    })

    // The owner's own first use of a feature is still counted, and not as Mia's or Sam's.
    await owner.call('ui.recordFeatureInteraction', 'tasks')
    expect([(await viewOf(owner)).hasUsedTasks, (await viewOf(sam)).hasUsedTasks]).toEqual([
      true,
      false
    ])
    // Saved a moment later. Waiting for each person's last change keeps the test from ending before it.
    const saved = async ({ id }: typeof MIA): Promise<unknown> =>
      JSON.parse(await readFile(join(folder, `${id}.json`), 'utf8'))
    await vi.waitFor(async () => {
      expect(await saved(MIA)).toMatchObject({ featureInteractions: { tasks: expect.anything() } })
      expect(await saved(SAM)).toMatchObject({ sidebarWidth: 320 })
    }, 10_000)
  },
  /* It starts a whole server. */ 120_000
)
