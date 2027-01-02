import { describe, expect, it } from 'vitest'
import type { TeamAccessNoticesFrame } from '../../../shared/team/team-access'
import type { TeamUser } from '../store/team-store-types'
import { TeamDirectory } from '../authz/team-directory'
import {
  TeamAccessNotices,
  addStoppedNotices,
  teamProjectName,
  withProjectNotice
} from './team-access-notices'

const person = (id: string, role: TeamUser['role']): TeamUser => ({
  id,
  email: `${id}@example.com`,
  displayName: id,
  gitName: null,
  gitEmail: null,
  role,
  status: 'active',
  hasPassword: true,
  createdAt: 0,
  updatedAt: 0,
  lastSignInAt: null
})

describe('team access notices', () => {
  it('gives a returning client exactly what it missed, even within one millisecond', () => {
    const notices = new TeamAccessNotices(() => 1_000)
    const frames: TeamAccessNoticesFrame[] = []
    notices.add('mia', { kind: 'role-changed', role: 'admin' })
    notices.watch('mia', (frame) => frames.push(frame))()
    const lastSeen = frames[0].cursor
    notices.add('mia', { kind: 'role-changed', role: 'member' })
    notices.add('other', { kind: 'role-changed', role: 'admin' })
    notices.watch('mia', (frame) => frames.push(frame))
    expect(frames[1].notices.filter(({ at }) => at > lastSeen)).toMatchObject([
      { kind: 'role-changed', role: 'member' }
    ])
  })

  it('tells a member about a project only when an admin really gave or took it', async () => {
    const directory = new TeamDirectory()
    directory.replace(
      [person('mia', 'member'), person('sam', 'admin')],
      [],
      [{ userId: 'mia', projectId: 'folder:alpha' }]
    )
    const notices = new TeamAccessNotices(() => 1_000)
    const told: string[] = []
    for (const id of ['mia', 'sam']) {
      notices.watch(id, (frame) => told.push(...frames(frame).map((change) => `${id} ${change}`)))
    }
    const runtime = {
      parts: { catalog: { listRepos: () => [] } },
      listFolderWorkspaces: () => [
        { id: 'alpha', name: 'Alpha' },
        { id: 'beta', name: 'Beta' }
      ]
    }
    const change = (kind: 'project-added' | 'project-removed', userId: string, projectId: string) =>
      withProjectNotice(
        { directory, notices },
        runtime,
        kind,
        { userId, projectId },
        async () => {}
      )
    await change('project-added', 'mia', 'folder:alpha')
    await change('project-added', 'mia', 'folder:beta')
    await change('project-added', 'sam', 'folder:beta')
    await change('project-removed', 'mia', 'folder:alpha')
    expect(told).toEqual(['mia project-added Beta', 'mia project-removed Alpha'])
    // What was stopped in someone's chats without a project has no project to name.
    expect(teamProjectName(runtime, 'no-project:ann')).toBe('Chats without a project')
    expect(teamProjectName(runtime, 'folder:gone')).toBeNull()
  })

  it('names what was stopped, a chat or a terminal, and skips projects that are gone', () => {
    const notices = new TeamAccessNotices()
    const pane = '6de6e05e-d702-4084-9022-a5e75735fe95:2d21e82d-e5ee-4883-b154-5c98e19a56b6'
    const work = [
      { key: '2d21e82d-e5ee-4883-b154-5c98e19a56b6', project: 'repo-a' },
      { key: pane, project: 'repo-a' },
      { key: pane, project: 'gone' }
    ]
    addStoppedNotices(notices, 'mia', work, (id) => (id === 'repo-a' ? 'Alpha' : null))
    const frames: TeamAccessNoticesFrame[] = []
    notices.watch('mia', (frame) => frames.push(frame))
    expect(frames[0].notices).toHaveLength(2)
    expect(frames[0].notices).toMatchObject([
      { kind: 'stopped', what: 'agent', projectName: 'Alpha' },
      { kind: 'stopped', what: 'terminal', projectName: 'Alpha' }
    ])
  })
})

const frames = ({ notices }: TeamAccessNoticesFrame): string[] =>
  notices.map((notice) => `${notice.kind} ${'projectName' in notice ? notice.projectName : ''}`)
