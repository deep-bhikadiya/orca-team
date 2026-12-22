// @vitest-environment happy-dom

import { act, cleanup, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { noteTeamMemberHost } from '@/runtime/team/team-admins-only'
import { TeamAdminOnly } from './TeamAdminOnly'

const { web } = vi.hoisted(() => ({ web: { value: false } }))
vi.mock('@/app-shell/platform/web-client-location', () => ({
  isWebClientLocation: () => web.value
}))

const NOTE = 'Only team admins can change this.'
const server = { kind: 'environment', environmentId: 'team' } as const
const local = { kind: 'local' } as const
// happy-dom's :disabled ignores the fieldset around a button.
const off = (name: string): boolean =>
  screen.getByRole('button', { name }).closest('fieldset[disabled]') !== null

beforeEach(() => {
  web.value = false
})
afterEach(() => {
  cleanup()
  noteTeamMemberHost(server, false)
  noteTeamMemberHost(local, false)
})

it("follows the person's role on that server, and leaves other hosts alone", () => {
  render(
    <>
      <TeamAdminOnly target={server}>
        <TeamAdminOnly target={server}>
          <button>Team server</button>
        </TeamAdminOnly>
      </TeamAdminOnly>
      <TeamAdminOnly target={{ kind: 'environment', environmentId: 'mine' }}>
        <button>My server</button>
      </TeamAdminOnly>
      <TeamAdminOnly onServer>
        <button>This computer</button>
      </TeamAdminOnly>
    </>
  )
  expect(off('Team server')).toBe(false)
  act(() => noteTeamMemberHost(server, true))
  expect(off('Team server')).toBe(true)
  expect(screen.getAllByText(NOTE)).toHaveLength(1)
  expect(off('My server')).toBe(false)
  expect(off('This computer')).toBe(false)
  act(() => noteTeamMemberHost(server, false))
  expect(off('Team server')).toBe(false)
  expect(screen.queryByText(NOTE)).toBeNull()
})

it('in a browser turns off what its server owns, not what the browser keeps', () => {
  web.value = true
  noteTeamMemberHost(local, true)
  render(
    <>
      <TeamAdminOnly target={local} onServer>
        <button>Server account</button>
      </TeamAdminOnly>
      <TeamAdminOnly target={local}>
        <button>Browser setting</button>
      </TeamAdminOnly>
    </>
  )
  expect(off('Server account')).toBe(true)
  expect(off('Browser setting')).toBe(false)
})
