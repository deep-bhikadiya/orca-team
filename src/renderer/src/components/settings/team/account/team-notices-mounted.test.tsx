// @vitest-environment happy-dom
import { act, cleanup, render, renderHook, screen, waitFor } from '@testing-library/react'
import { toast } from 'sonner'
import { afterEach, beforeEach, expect, it } from 'vitest'
import AppShellDeferredServices from '@/app-shell/AppShellDeferredServices'
import { Toaster } from '@/components/ui/sonner'
import { useTeamMemberHosts } from '@/runtime/team/team-admins-only'
import { useTeamProjectPlaces } from '@/runtime/team/team-project-places'
import { useAppStore } from '@/store'
import type { TeamAccessNotice } from '../../../../../../shared/team/team-access'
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
    <>
      <Toaster />
      <AppShellDeferredServices />
    </>
  )
}

it('tells a member what changed for them while Orca was closed, and that GitHub is not connected', async () => {
  openOrca([{ kind: 'project-added', projectId: 'shop', projectName: 'Shop', at: 150 }])
  await screen.findByText('You now have access to Shop')
  await screen.findByText('Connect your GitHub account')
})

it('tells a member that a team admin suspended them', async () => {
  openOrca([])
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
              teamAccessEnded: 'suspended',
              transport: 'ready'
            }
          }
        ]
      ])
    })
  )
  await screen.findByText('Your account on Team server is suspended')
})

it('learns what the person may do on the server without them opening Settings', async () => {
  openOrca([])
  const { result } = renderHook(() => ({
    isMember: useTeamMemberHosts()(TEAM_SERVER),
    places: useTeamProjectPlaces('team')
  }))
  await waitFor(() => expect(result.current).toEqual({ isMember: true, places: ['/srv/projects'] }))
})
