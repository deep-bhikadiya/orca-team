// @vitest-environment happy-dom
import { cleanup, render, screen } from '@testing-library/react'
import { afterEach, expect, it } from 'vitest'
import { useAppStore } from '@/store'
import { toRemoteRuntimePtyId } from '#shared/remote-runtime/remote-runtime-pty-id'
import { closeWindow, openWindowOnServer } from './team-server-window.test-support'
import { TeamWorkspacePeople } from './TeamWorkspacePeople'

const ID = 'shop::/srv/projects/prices'
const BEN = { id: 'user-ben', displayName: 'Ben' }
const SAM = { id: 'user-sam', displayName: 'Sam' }

afterEach(() => {
  cleanup()
  closeWindow()
})

const card = (instanceId: string) => (
  <TeamWorkspacePeople card={{ worktree: { id: ID, instanceId, hostId: 'runtime:team' } }} />
)

/** The name the card shows, next to the pictures. */
const nameOn = (label: HTMLElement): string =>
  label.querySelector(':scope > [aria-hidden]:last-child:not(:has(*))')?.textContent ?? ''

it("shows a maker's name, and never that of someone who only has a terminal there", async () => {
  // Ben's workspace was deleted later, and an agent made another one at its path.
  let madeBy: object | null = { ...BEN, isYou: false }
  openWindowOnServer({
    'team.terminals.describe': {
      terminals: [{ terminal: 'sams', owner: SAM, access: 'view' }],
      canShare: false
    },
    'team.workspaces.describe': () => ({ workspaces: [{ workspace: ID, madeBy }] })
  })
  useAppStore.setState({
    // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: only the tab's id is read here.
    tabsByWorktree: { [ID]: [{ id: 'tab' }] } as unknown as ReturnType<
      typeof useAppStore.getState
    >['tabsByWorktree'],
    ptyIdsByTabId: { tab: [toRemoteRuntimePtyId('sams', 'team')] }
  })
  const { rerender } = render(card('first'))
  expect(nameOn(await screen.findByTitle('Made by Ben · Also here: Sam'))).toBe('Ben')

  madeBy = null
  rerender(card('second'))
  expect(nameOn(await screen.findByTitle('Terminals and chats of: Sam'))).toBe('')
})
