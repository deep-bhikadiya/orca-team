// @vitest-environment happy-dom
// On a shared computer, the next person must not stay signed in as the last one.
import { act, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { ConfirmationDialogProvider } from '../dismiss/confirmation/confirmation-dialog'
import { startServer, type App } from '../settings/team/team-server.test-support'
import {
  connectApp,
  quitApp,
  settlePage,
  SLOWLY
} from '../settings/team/team-settings.test-support'
import { useTeamHosts } from '../settings/team/use-team-host'
import { TooltipProvider } from '../ui/tooltip'
import { AppRail } from './AppRail'

const went: string[] = []

beforeEach(() => {
  went.length = 0
  vi.spyOn(window.location, 'replace').mockImplementation((to) => void went.push(String(to)))
})
afterEach(quitApp)

/** Settings and the team notices look for team servers too, and their answers stay known. */
function TeamServerSearch(): null {
  useTeamHosts(true)
  return null
}

async function openAccountMenu(app: App): Promise<void> {
  connectApp(app)
  render(
    <ConfirmationDialogProvider>
      <TooltipProvider>
        <TeamServerSearch />
        <AppRail listVisible />
      </TooltipProvider>
    </ConfirmationDialogProvider>
  )
  await settlePage()
  await act(async () => {
    const button = document.querySelector('[data-app-rail-item="account"]')
    if (button) {
      fireEvent.keyDown(button, { key: 'Enter' })
    }
  })
  await settlePage()
}

const LOG_OUT = { name: /^Log out/ }
const leftForSignIn = (): Promise<void> =>
  vi.waitFor(() => expect(went).toEqual(['/team/sign-in?signed-out']), SLOWLY)

async function press(control: HTMLElement): Promise<void> {
  await act(async () => {
    fireEvent.click(control)
  })
  await settlePage()
}

it('a person logs out of the team server from the account menu of their browser', async () => {
  const calls = startServer('browser', 'member', { 'team.account.signOut': {} })
  localStorage.setItem('draft', 'of Mia')
  sessionStorage.setItem('tab', 'of Mia')
  await openAccountMenu('browser')
  const logOut = await screen.findByRole('menuitem', LOG_OUT, SLOWLY)
  expect(logOut.textContent).toContain('Mia')
  await press(logOut)
  await leftForSignIn()
  expect(calls.filter(({ method }) => method === 'team.account.signOut')).toHaveLength(1)
  expect(localStorage.length + sessionStorage.length).toBe(0)
})

it('a person can still log out here when the team server does not answer', async () => {
  startServer('browser', 'member')
  localStorage.setItem('draft', 'of Mia')
  await openAccountMenu('browser')
  await press(await screen.findByRole('menuitem', LOG_OUT, SLOWLY))
  const anyway = await screen.findByRole('button', { name: 'Log out here' }, SLOWLY)
  expect(localStorage.getItem('draft')).toBe('of Mia')
  await press(anyway)
  await leftForSignIn()
  expect(localStorage.length).toBe(0)
})

it.each(['desktop', 'browser'] as const)(
  'there is no log out in a %s that no team server lets in',
  async (app) => {
    startServer(app, null)
    await openAccountMenu(app)
    const items = await screen.findAllByRole('menuitem', {}, SLOWLY)
    expect(items.length).toBeGreaterThan(1)
    expect(screen.queryByRole('menuitem', LOG_OUT)).toBeNull()
    // A browser signs in on the server's own page.
    expect(screen.queryAllByRole('menuitem', { name: /^Sign in to a team server/ })).toHaveLength(
      app === 'desktop' ? 1 : 0
    )
  }
)
