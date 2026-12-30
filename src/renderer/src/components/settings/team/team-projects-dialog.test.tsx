// @vitest-environment happy-dom
import { cleanup, render, screen } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import { TooltipProvider } from '@/components/ui/tooltip'
import {
  closeWindow,
  mia,
  openWindowOnServer,
  TEAM_SERVER
} from '../../team-sessions/team-server-window.test-support'
import { readTeamProjectNames } from './team-client'
import { TeamProjectsDialog } from './TeamProjectsDialog'

afterEach(() => {
  cleanup()
  closeWindow()
})

const folder = (id: string, projectGroupId: string, name: string): object => ({
  id,
  projectGroupId,
  name,
  folderPath: `/srv/${id}`
})

it("leaves chats without a project out of a person's projects, and names them in the activity", async () => {
  openWindowOnServer({
    'repo.list': { repos: [{ id: 'shop', displayName: 'Shop', path: '/srv/shop' }] },
    'folderWorkspace.list': {
      folderWorkspaces: [
        folder('both', 'group-1', 'Shop and API'),
        folder('chat', 'thread-home-1', 'Plan the holidays')
      ]
    },
    'team.projects.list': { grants: [{ userId: 'user-mia', projectId: 'folder:chat' }] }
  })
  render(
    <TooltipProvider>
      <TeamProjectsDialog target={TEAM_SERVER} member={mia('member').user} onClose={vi.fn()} />
    </TooltipProvider>
  )
  const rows = (await screen.findAllByRole('listitem')).map((row) => row.textContent)
  expect(rows).toEqual(['Shop/srv/shop', 'Shop and API/srv/both'])
  expect((await readTeamProjectNames(TEAM_SERVER)).get('folder:chat')).toBe('Plan the holidays')
})
