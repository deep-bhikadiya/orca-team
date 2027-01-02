// Orca Team: whose work is whose, with their pictures, in the built phone page.
import { once } from 'node:events'

const PICTURE = 'img[src^="data:image/jpeg"]'

export const teamPeopleScenario = {
  id: 'team-people',
  routes: ['/h/[hostId]', '/h/[hostId]/session/[worktreeId]'],
  initialRoute: { pathname: '/h/mock-host' },
  mockOptions: { team: true },
  async run({ page, calls }) {
    const workspace = page.getByRole('button', { name: /^manta-1,.*Made by Sam, Also here: You/ })
    await workspace.locator(PICTURE).waitFor({ state: 'attached' })
    const described = once(calls, 'team.terminals.describe')
    await workspace.click()
    await described
    await page.getByText('Sam’s session · You can type').waitFor()
    const title = page.getByRole('button', { name: /Started by Sam/ })
    await title.locator(PICTURE).waitFor({ state: 'attached' })
  }
}
