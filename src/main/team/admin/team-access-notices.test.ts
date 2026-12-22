import { describe, expect, it } from 'vitest'
import type { TeamAccessNoticesFrame } from '../../../shared/team/team-access'
import type { TeamUser } from '../store/team-store-types'
import { TeamDirectory } from '../authz/team-directory'
import { TeamAccessNotices, withProjectNotice } from './team-access-notices'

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
    const seen = (): number => frames.at(-1)?.cursor ?? 0
    notices.add('mia', { kind: 'role-changed', role: 'admin' })
    notices.watch('mia', null, (frame) => frames.push(frame))()
    expect(frames.at(-1)?.notices).toEqual([])
    notices.add('mia', { kind: 'role-changed', role: 'member' })
    notices.add('other', { kind: 'role-changed', role: 'admin' })
    notices.watch('mia', seen(), (frame) => frames.push(frame))
    expect(frames.at(-1)?.notices).toMatchObject([{ kind: 'role-changed', role: 'member' }])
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
      notices.watch(id, 0, (frame) =>
        told.push(...frames(frame).map((change) => `${id} ${change}`))
      )
    }
    const runtime = {
      listRepos: () => [],
      // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: only the id and name are read.
      listFolderWorkspaces: () =>
        [
          { id: 'alpha', name: 'Alpha' },
          { id: 'beta', name: 'Beta' }
        ] as never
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
  })
})

const frames = ({ notices }: TeamAccessNoticesFrame): string[] =>
  notices.map((notice) => `${notice.kind} ${'projectName' in notice ? notice.projectName : ''}`)
