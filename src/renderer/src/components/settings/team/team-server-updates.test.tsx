// @vitest-environment happy-dom
import { act, cleanup, render, screen } from '@testing-library/react'
import { afterEach, expect, it } from 'vitest'
import { TooltipProvider } from '@/components/ui/tooltip'
import { publicRuntimeEnvironment } from '@/runtime/rpc/testing/paired-runtime-environment-test-fixture'
import { noteTeamMemberHost } from '@/runtime/team/team-admins-only'
import { useAppStore } from '@/store'
import { checkingRemoteServerUpdateEntry } from '../../../../../shared/remote-runtime/host-updates/remote-server-update-coordinator'
import {
  closeWindow,
  openWindowOnServer,
  TEAM_SERVER
} from '../../team-sessions/team-server-window.test-support'
import { RemoteServerUpdateDialog } from '../runtime-environments/updates/RemoteServerUpdateDialog'
import { GeneralRemoteServerUpdates } from '../updates/GeneralRemoteServerUpdates'

afterEach(() => {
  cleanup()
  closeWindow()
})

const PLACES = {
  'the update dialog': { Place: RemoteServerUpdateDialog, offer: 'Update server' },
  'the General page of Settings': { Place: GeneralRemoteServerUpdates, offer: 'Update Team server' }
}

it.each(Object.entries(PLACES))(
  'only an admin is offered an update of the team server: %s',
  (_name, { Place, offer }) => {
    openWindowOnServer({})
    useAppStore.setState({
      remoteServerUpdates: new Map([
        [
          'team',
          {
            ...checkingRemoteServerUpdateEntry(
              publicRuntimeEnvironment({ id: 'team', name: 'Team server' })
            ),
            phase: 'available',
            currentVersion: '1.4.270',
            targetVersion: '1.4.276'
          }
        ]
      ]),
      remoteServerUpdateDialogOpen: true
    })
    render(
      <TooltipProvider>
        <Place />
      </TooltipProvider>
    )
    const isOffered = (): boolean => screen.queryByRole('button', { name: offer }) !== null
    expect(isOffered()).toBe(true)
    act(() => noteTeamMemberHost(TEAM_SERVER, true))
    expect(isOffered()).toBe(false)
    act(() => noteTeamMemberHost(TEAM_SERVER, false))
    expect(isOffered()).toBe(true)
  }
)
