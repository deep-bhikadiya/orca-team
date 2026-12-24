// What a member may reach over their own connection. It fails when a sync loses the team's server class,
// its role check or its project check, wherever in Orca those are switched on.
import { randomUUID } from 'node:crypto'
import { expect, test } from '@stablyai/playwright-test'
import {
  createStructuredAgentSessionOperationId,
  structuredAgentSessionCreateFingerprint
} from '../../src/shared/agent-session/lifecycle/operations/structured-agent-session-mutation'
import {
  addProject,
  everythingListed,
  expectReadsNotes,
  grantProject,
  joinTeam,
  readNotes,
  revokeProject,
  signIn,
  signInOwner,
  type Person,
  type Project
} from './helpers/team-people'
import { openTerminal, runInTerminal, screenOf } from './helpers/team-terminal'
import { startTeamServer, type TeamServer } from './helpers/team-server'

const NOT_YOUR_PROJECT = 'You do not have access to that project'
const SOMEONE_ELSES = "someone else's"

let server: TeamServer
let owner: Person
let mia: Person
let ben: Person
let alpha: Project
let beta: Project
let shared: Project

test.describe.configure({ mode: 'serial' })

test.beforeAll(async () => {
  server = await startTeamServer()
  owner = await signInOwner(server)
  mia = await joinTeam(server, owner, 'Mia')
  ben = await joinTeam(server, owner, 'Ben')
  alpha = await addProject(server, owner, 'alpha', [mia])
  beta = await addProject(server, owner, 'beta', [ben])
  shared = await addProject(server, owner, 'shared', [mia, ben])
})

test.afterAll(async () => {
  for (const person of [owner, mia, ben]) {
    person?.close()
  }
  await server?.dispose()
})

function newChat(project: Project): object {
  const sessionId = randomUUID()
  const chat = { worktree: project.worktree, agent: 'claude' as const }
  return {
    envelope: {
      sessionId,
      clientOperationId: createStructuredAgentSessionOperationId(randomUUID),
      expectedRuntimeFence: null,
      payloadFingerprint: structuredAgentSessionCreateFingerprint({ sessionId, ...chat })
    },
    ...chat
  }
}

test('a member sees and opens only the projects they were given', async () => {
  const forOwner = await everythingListed(owner)
  const forMia = await everythingListed(mia)
  for (const project of [alpha, beta, shared]) {
    expect(forOwner).toContain(project.name)
  }
  expect(forMia).toContain(alpha.name)
  expect(forMia).toContain(shared.name)
  expect(forMia).not.toContain(beta.name)

  await expectReadsNotes(mia, alpha)
  await expectReadsNotes(ben, beta)
  for (const [method, params] of [
    ['files.read', { worktree: beta.worktree, relativePath: 'notes.txt' }],
    ['files.write', { worktree: beta.worktree, relativePath: 'notes.txt', content: 'changed' }],
    ['worktree.list', { repo: `id:${beta.id}` }],
    ['terminal.create', { worktree: beta.worktree }],
    ['agentSession.create', newChat(beta)]
  ] as const) {
    expect(await mia.refusal(method, params), method).toContain(NOT_YOUR_PROJECT)
  }
  await expectReadsNotes(ben, beta)
})

test('a member can not run the server or the team', async () => {
  for (const [method, params] of [
    ['settings.update', { theme: 'dark' }],
    ['team.invites.create', { role: 'admin' }],
    ['team.members.setRole', { userId: mia.id, role: 'admin' }],
    ['team.projects.grant', { userId: mia.id, projectId: beta.id, level: 'use' }],
    ['team.providerKeys', null]
  ] as const) {
    expect(await mia.refusal(method, params), method).toMatch(/admin|can not|can't|cannot/i)
  }
  // Only a shell on the server may do this, whoever asks.
  await owner.refusal('team.owner.resetPassword', { password: 'a-new-password' })
  expect((await mia.call<{ user: { role: string } }>('team.me')).user.role).toBe('member')
})

test("a terminal belongs to its person until it's shared", async () => {
  const terminal = await openTerminal(mia, shared)
  expect(await runInTerminal(mia, terminal, 'echo "$GIT_AUTHOR_EMAIL $ORCA_TEAM_USER_ID"')).toBe(
    `${mia.email} ${mia.id}`
  )
  const send = { terminal, text: 'echo from-ben', enter: true }
  expect(await everythingListed(ben)).not.toContain(terminal)
  expect(await ben.refusal('terminal.read', { terminal })).toContain(SOMEONE_ELSES)
  expect(await ben.refusal('terminal.send', send)).toContain(SOMEONE_ELSES)
  expect(await ben.refusal('terminal.close', { terminal })).toContain(SOMEONE_ELSES)

  await owner.call('team.sessionAccess.grant', { userId: ben.id, terminal, level: 'view' })
  await expect.poll(() => screenOf(ben, terminal).catch(String)).toContain(mia.id)
  expect(await ben.refusal('terminal.send', send)).toContain('You can watch this session')

  await owner.call('team.sessionAccess.grant', { userId: ben.id, terminal, level: 'control' })
  await expect.poll(() => runInTerminal(ben, terminal, 'echo typed').catch(String)).toBe('typed')

  await owner.call('team.sessionAccess.revoke', { userId: ben.id, terminal })
  await expect
    .poll(() => screenOf(ben, terminal).then(() => 'reads it', String))
    .toContain(SOMEONE_ELSES)

  // The server restarts for every update; the terminal lives on and must still be Mia's.
  await server.restart()
  await expect
    .poll(() => screenOf(mia, terminal).catch(String), { timeout: 60_000 })
    .toContain('typed')
  expect(await ben.refusal('terminal.read', { terminal })).toContain(SOMEONE_ELSES)
})

test('taking a project away counts at once, and giving it back needs no new sign-in', async () => {
  const outcome = (): Promise<string> => readNotes(mia, shared).then(() => 'reads it', String)
  expect(await outcome()).toBe('reads it')
  await revokeProject(owner, mia, shared.id)
  await expect.poll(outcome).toContain(NOT_YOUR_PROJECT)
  expect(await everythingListed(mia)).not.toContain(shared.name)
  await grantProject(owner, mia, shared.id)
  await expect.poll(outcome).toBe('reads it')
})

test('a suspended member is out until an admin lets them back in', async () => {
  await owner.call('team.members.setStatus', { userId: ben.id, status: 'suspended' })
  await expect.poll(() => readNotes(ben, beta).then(() => 'reads it', String)).not.toBe('reads it')
  await expect(signIn(server, ben)).rejects.toThrow(/suspended|email or password/i)
  await owner.call('team.members.setStatus', { userId: ben.id, status: 'active' })
  const back = await signIn(server, ben)
  await expectReadsNotes(back, beta)
  back.close()

  const log = JSON.stringify(await owner.call('team.audit.list', {}))
  for (const person of [mia, ben]) {
    expect(log).toContain(person.id)
  }
})
