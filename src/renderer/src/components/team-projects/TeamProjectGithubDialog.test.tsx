// @vitest-environment happy-dom

import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import type { TeamProjectGithub } from '../../../../shared/team/team-records'
import { TeamProjectGithubDialog } from './TeamProjectGithubDialog'

const client = vi.hoisted(() => ({
  readTeamProjectGithub: vi.fn(),
  linkTeamProjectRepository: vi.fn(),
  unlinkTeamProjectRepository: vi.fn()
}))
vi.mock('../settings/team/team-client', () => client)

const target = { kind: 'local' } as const
const before: TeamProjectGithub = {
  linked: [],
  found: [
    { remote: 'origin', fullName: 'example/app', canLink: true },
    { remote: 'upstream', fullName: 'other/app', canLink: false }
  ],
  canUnlink: false
}
const show = () =>
  render(<TeamProjectGithubDialog target={target} projectId="app" name="App" onClose={() => {}} />)

afterEach(cleanup)

it('links only what the person may, and keeps the list when the server refuses', async () => {
  client.readTeamProjectGithub.mockResolvedValue(before)
  client.linkTeamProjectRepository
    .mockRejectedValueOnce(new Error('Connect your GitHub account first.'))
    .mockResolvedValueOnce({
      linked: [{ repoId: 1, fullName: 'example/app', canPush: false, addedBy: 'Mia' }],
      found: [],
      canUnlink: false
    })
  show()
  const link = await screen.findByRole('button', { name: 'Link' })
  expect(screen.getByText('other/app')).toBeTruthy()
  fireEvent.click(link)
  expect((await screen.findByRole('alert')).textContent).toBe('Connect your GitHub account first.')
  fireEvent.click(screen.getByRole('button', { name: 'Link' }))
  expect(await screen.findByText('Linked by Mia')).toBeTruthy()
  expect(client.linkTeamProjectRepository).toHaveBeenLastCalledWith(target, 'app', 'example/app')
  expect(screen.getByText('Read only')).toBeTruthy()
  expect(screen.getByRole('button', { name: 'Allow pushing' })).toBeTruthy()
  expect(screen.queryByRole('alert')).toBeNull()
  expect(screen.queryByRole('button', { name: 'Unlink' })).toBeNull()
})
