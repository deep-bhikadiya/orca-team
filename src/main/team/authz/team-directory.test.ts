import { describe, expect, it } from 'vitest'
import type { TeamRole, TeamUser, TeamUserStatus } from '../store/team-store-types'
import { TeamDirectory } from './team-directory'

const user = (id: string, role: TeamRole, status: TeamUserStatus = 'active'): TeamUser => ({
  id,
  email: `${id}@example.com`,
  displayName: id,
  gitName: null,
  gitEmail: null,
  role,
  status,
  hasPassword: true,
  createdAt: 0,
  updatedAt: 0,
  lastSignInAt: null
})
const access = (userId: string, projectId: string) => ({ userId, projectId })

it("counts a person's chats without a project as theirs, beside the owner and admins", () => {
  const directory = new TeamDirectory()
  const team = [user('olivia', 'owner'), user('ann', 'admin'), user('mia', 'member')]
  directory.replace([...team, user('ben', 'member'), user('sam', 'member', 'suspended')], [])
  expect(directory.activeUserIdsFor('no-project:mia')).toEqual(['olivia', 'ann', 'mia'])
  expect(directory.activeUserIdsFor('no-project:sam')).toEqual(['olivia', 'ann'])
})

it("keeps a person's chats without a project theirs without a grant, also when an admin becomes a member", () => {
  const directory = new TeamDirectory()
  const team = [user('olivia', 'owner'), user('ben', 'member')]
  directory.replace([...team, user('ann', 'admin')], [])
  directory.noteOwnChats(new Map([['ann', new Set(['folder:chat'])]]))
  directory.replace([...team, user('ann', 'member')], [], [access('ann', 'a')])
  expect([...directory.projectsOf('ann')]).toEqual(['a', 'folder:chat'])
  expect(directory.activeUserIdsFor('folder:chat')).toEqual(['olivia', 'ann'])
  expect([directory.isOwnChat('folder:chat'), directory.isOwnChat('a')]).toEqual([true, false])
  // A chat that was deleted leaves nothing behind.
  directory.noteProjects('ann', ['b'])
  directory.noteOwnChats(new Map())
  expect([...directory.projectsOf('ann')]).toEqual(['a', 'b'])
})

describe('TeamDirectory.replace', () => {
  it('names exactly the people whose access changed', () => {
    const directory = new TeamDirectory()
    const [ann, ben] = [user('ann', 'member'), user('ben', 'admin')]
    expect(directory.replace([ann, ben], [], [access('ann', 'a')])).toEqual([])
    expect(directory.replace([ann, ben], [], [access('ann', 'a')])).toEqual([])
    expect(directory.replace([ann, ben], [], [access('ann', 'a'), access('ann', 'b')])).toEqual([
      'ann'
    ])
    expect(directory.replace([ann, ben], [], [access('ann', 'b')])).toEqual(['ann'])
    expect(directory.replace([ann, user('ben', 'member')], [], [access('ann', 'b')])).toEqual([
      'ben'
    ])
    expect(
      directory.replace(
        [user('ann', 'member', 'suspended'), user('ben', 'member')],
        [],
        [access('ann', 'b')]
      )
    ).toEqual(['ann'])
  })

  it('notices the first grant to someone who joined since the last load', () => {
    const directory = new TeamDirectory()
    directory.replace([], [])
    directory.noteLink('device', user('new', 'member'))
    expect(directory.replace([user('new', 'member')], [], [access('new', 'a')])).toEqual(['new'])
  })

  it('notices a terminal grant given and taken away', () => {
    const directory = new TeamDirectory()
    const ann = user('ann', 'member')
    const grants = [{ userId: 'ann', agentSessionId: 'term', level: 'view' as const }]
    directory.replace([ann], [])
    expect(directory.replace([ann], [], [], { grants })).toEqual(['ann'])
    expect(directory.replace([ann], [], [], { grants: [] })).toEqual(['ann'])
  })

  it("ends a member's grant on a terminal with their access to its project", () => {
    const projects: Record<string, string> = { 'term-a': 'a' }
    const directory = new TeamDirectory((handle) => projects[handle])
    const people = [user('ann', 'member'), user('sam', 'admin')]
    const grants = ['ann', 'sam'].flatMap((userId) =>
      ['term-a', 'term-loose'].map((agentSessionId) => ({
        userId,
        agentSessionId,
        level: 'control' as const
      }))
    )
    directory.replace(people, [], [access('ann', 'a')], { grants })
    expect(directory.terminalAccess('ann', 'term-a')).toBe('control')
    directory.replace(people, [], [], { grants })
    expect(directory.terminalAccess('ann', 'term-a')).toBeNull()
    // Admins have every project, and this terminal is in none.
    expect(directory.terminalAccess('sam', 'term-a')).toBe('control')
    expect(directory.terminalAccess('ann', 'term-loose')).toBe('control')
  })

  it('names everyone of a role whose permissions changed', () => {
    const directory = new TeamDirectory()
    const people = [user('ann', 'member'), user('sam', 'admin')]
    directory.replace(people, [], [], {}, { admin: ['members.invite'], member: [] })
    expect(directory.replace(people, [], [], {}, { admin: [], member: [] })).toEqual(['sam'])
  })
})
