// @vitest-environment happy-dom
// Orca must know a page of Settings in five places. Where one is missing, the page is gone or empty without an error.
import { fireEvent, screen } from '@testing-library/react'
import { afterEach, expect, it } from 'vitest'
import type { TeamUser } from '../../../../../shared/team/team-records'
import { startServer } from '../team/team-server.test-support'
import { openPage, pageNames } from '../team/team-settings-walk.test-support'
import { goTo, openSettings, quitApp, SLOWLY } from '../team/team-settings.test-support'

const person = (id: string, displayName: string, role: TeamUser['role']): TeamUser => ({
  id,
  email: `${id}@example.com`,
  displayName,
  gitName: null,
  gitEmail: null,
  role,
  status: 'active',
  hasPassword: true,
  createdAt: 1,
  updatedAt: 1,
  lastSignInAt: null
})
const PEOPLE = {
  'team.members.list': {
    members: [person('olivia', 'Olivia', 'owner'), person('sam', 'Sam', 'member')]
  },
  'team.invites.list': { invites: [] }
}

const teamPages = (): string[] =>
  pageNames().filter((name) => name === 'Team' || name === 'Your account')

afterEach(quitApp)

it.each([
  { app: 'desktop', role: 'member', pages: ['Your account'] },
  { app: 'desktop', role: 'admin', pages: ['Your account', 'Team'] },
  // Where the app signs in to a team server.
  { app: 'desktop', role: null, pages: ['Your account'] },
  { app: 'browser', role: 'member', pages: ['Your account'] },
  { app: 'browser', role: 'owner', pages: ['Your account', 'Team'] },
  { app: 'browser', role: null, pages: [] }
] as const)(
  'Settings in a $app lists the pages of a team for the role $role (null: no team)',
  async ({ app, role, pages }) => {
    startServer(app, role)
    await openSettings(app)
    expect(teamPages()).toEqual(pages)
  }
)

it('the page Team shows an admin the people and lets them invite somebody', async () => {
  startServer('desktop', 'admin', PEOPLE)
  await openSettings('desktop')
  await openPage('Team')
  expect(screen.getByText('Olivia')).toBeTruthy()
  expect(screen.getByText('sam@example.com', { exact: false })).toBeTruthy()
  fireEvent.click(screen.getByRole('button', { name: 'Invite' }))
  expect(await screen.findByRole('dialog', {}, SLOWLY)).toBeTruthy()
})

it('a link in the app leads a member to their own account, where they can change their password', async () => {
  startServer('desktop', 'member')
  await openSettings('desktop')
  await goTo('team-account')
  expect(screen.getByText('mia@example.com')).toBeTruthy()
  fireEvent.click(screen.getByRole('button', { name: 'Change password' }))
  expect(await screen.findByRole('dialog', {}, SLOWLY)).toBeTruthy()
})
