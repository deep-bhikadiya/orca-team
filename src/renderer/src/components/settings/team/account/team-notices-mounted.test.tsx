// @vitest-environment happy-dom
import {
  act,
  cleanup,
  fireEvent,
  render,
  renderHook,
  screen,
  waitFor
} from '@testing-library/react'
import { toast } from 'sonner'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import AppShellDeferredServices from '@/app-shell/AppShellDeferredServices'
import { ConfirmationDialogProvider } from '@/components/dismiss/confirmation/confirmation-dialog'
import { Toaster } from '@/components/ui/sonner'
import { useTeamMemberHosts } from '@/runtime/team/team-admins-only'
import { useTeamProjectPlaces } from '@/runtime/team/team-project-places'
import { useAppStore } from '@/store'
import { TeamSignInDialogHost } from '../app-sign-in/TeamSignInDialogHost'
import type { TeamAccessEnded, TeamAccessNotice } from '../../../../../../shared/team/team-access'
import {
  closeWindow,
  mia,
  openWindowOnServer,
  TEAM_SERVER
} from '../../../team-sessions/team-server-window.test-support'

beforeEach(() => localStorage.clear())
afterEach(() => {
  toast.dismiss()
  cleanup()
  closeWindow()
  localStorage.clear()
})

/** Orca's window for Mia, a member, who last had it open at the time 100. */
function openOrca(notices: TeamAccessNotice[]): void {
  localStorage.setItem('orca.team.accessSeen.runtime:team.user-mia', '100')
  openWindowOnServer({
    'team.me': mia('member', { projectPlaces: ['/srv/projects'] }),
    'team.account.watchAccess': { notices, cursor: 200 },
    'team.github.status': { connected: false, login: null }
  })
  useAppStore.setState({ workspaceSessionReady: true })
  render(
    <ConfirmationDialogProvider>
      <Toaster />
      <AppShellDeferredServices />
      <TeamSignInDialogHost />
    </ConfirmationDialogProvider>
  )
}

it('tells a member what changed for them while Orca was closed, and that GitHub is not connected', async () => {
  openOrca([{ kind: 'project-added', projectId: 'shop', projectName: 'Shop', at: 150 }])
  await screen.findByText('You now have access to Shop')
  await screen.findByText('Connect your GitHub account')
})

/** The server refuses this computer, with the reason it gives. */
function refuse(teamAccessEnded?: TeamAccessEnded): void {
  act(() =>
    useAppStore.setState({
      runtimeStatusByEnvironmentId: new Map([
        [
          'team',
          {
            status: null,
            checkedAt: 1,
            snapshot: {
              environmentId: 'team',
              pairingRevision: 1,
              sequence: 1,
              checkedAt: 1,
              status: null,
              verification: 'blocked',
              blockedReason: 'access-revoked',
              teamAccessEnded,
              transport: 'ready'
            }
          }
        ]
      ])
    })
  )
}

it('tells a member that a team admin suspended them', async () => {
  openOrca([])
  await screen.findByText('Connect your GitHub account')
  refuse('suspended')
  await screen.findByText('Your account on Team server is suspended')
  // That notice is for someone who is signed in. It comes back once they are.
  await waitFor(() => expect(screen.queryByText('Connect your GitHub account')).toBeNull())
  expect(localStorage.getItem('orca.team.githubNoticeSeen.user-mia')).toBeNull()
})

it('leads a signed-out member back in, with their password or with a code from the sign-in page', async () => {
  openOrca([])
  const opened: string[] = []
  const shell = { openUrl: async (url: string) => opened.push(url) }
  vi.stubGlobal(
    'api',
    new Proxy(window.api, {
      get: (api, name) => (name === 'shell' ? shell : Reflect.get(api, name))
    })
  )
  // A server that no longer knows the device gives no reason.
  refuse()
  fireEvent.click(await screen.findByRole('button', { name: 'Sign in again' }))
  await screen.findByRole('dialog', { name: 'Sign in to Team server again' }, { timeout: 10_000 })
  expect(screen.getByLabelText('Password')).toBeTruthy()
  fireEvent.click(screen.getByRole('button', { name: 'Use a code instead' }))
  await screen.findByRole('dialog', { name: 'Re-pair Team server' })
  expect(screen.queryByText(/Share this computer|orca pair/)).toBeNull()
  fireEvent.click(screen.getByRole('button', { name: 'Open sign-in page' }))
  expect(opened).toEqual(['http://server/team/sign-in?for=app'])
})

it('learns what the person may do on the server without them opening Settings', async () => {
  openOrca([])
  const { result } = renderHook(() => ({
    isMember: useTeamMemberHosts()(TEAM_SERVER),
    places: useTeamProjectPlaces('team')
  }))
  await waitFor(() => expect(result.current).toEqual({ isMember: true, places: ['/srv/projects'] }))
})
