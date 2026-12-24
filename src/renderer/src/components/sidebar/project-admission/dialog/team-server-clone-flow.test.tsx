// @vitest-environment happy-dom
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, expect, it } from 'vitest'
import {
  closeWindow,
  openWindowOnServer,
  TEAM_SERVER,
  type ServerCall
} from '@/components/team-sessions/team-server-window.test-support'
import { TooltipProvider } from '@/components/ui/tooltip'
import { createCompatibleRuntimeStatusResponse } from '@/runtime/rpc/testing/runtime-compatibility-test-fixture'
import { noteTeamProjectPlaces } from '@/runtime/team/team-project-places'
import { useAppStore } from '@/store'
import AddRepoDialog from './AddRepoDialog'

afterEach(() => {
  cleanup()
  closeWindow()
})

it('a clone on the team server goes to the place for members, shows how far it is and can be cancelled', async () => {
  let end = (_result: unknown): void => {}
  const calls: ServerCall[] = openWindowOnServer({
    'repo.checkCloneTarget': { target: { status: 'available' } },
    'repo.cloneCancellable': () => new Promise((resolve) => (end = resolve)),
    'repo.cloneProgress': { progress: { phase: 'Receiving objects', percent: 42 } },
    'repo.cloneCancel': () => {
      end({ cancelled: true })
      return { cancelled: true, outcome: 'cancelled' }
    }
  })
  const cloneCalls = (): ServerCall[] =>
    calls.filter(({ method }) => method.startsWith('repo.clone'))
  noteTeamProjectPlaces(TEAM_SERVER, ['/srv/projects'])
  useAppStore.setState({
    runtimeStatusByEnvironmentId: new Map([
      [
        'team',
        {
          status: createCompatibleRuntimeStatusResponse('team').result,
          checkedAt: 1,
          connectionGeneration: 1
        }
      ]
    ])
  })
  act(() =>
    useAppStore.getState().openModal('add-repo', {
      entryRequest: {
        id: 1,
        kind: 'clone',
        hostId: 'runtime:team',
        cloneUrl: 'https://github.com/example/shop.git'
      }
    })
  )
  render(
    <TooltipProvider>
      <AddRepoDialog />
    </TooltipProvider>
  )

  fireEvent.click(await screen.findByRole('button', { name: 'Clone' }))
  await waitFor(() => expect(cloneCalls()).toHaveLength(1))
  const [{ method, params }] = cloneCalls()
  expect(method).toBe('repo.cloneCancellable')
  expect(params).toMatchObject({
    url: 'https://github.com/example/shop.git',
    destination: '/srv/projects'
  })
  await screen.findByText('42%', undefined, { timeout: 5_000 })

  fireEvent.click(screen.getByRole('button', { name: 'Cancel clone' }))
  await screen.findByRole('button', { name: 'Clone' })
  expect(cloneCalls().at(-1)).toEqual({
    method: 'repo.cloneCancel',
    params: { operationId: Reflect.get(Object(params), 'operationId') }
  })
})
