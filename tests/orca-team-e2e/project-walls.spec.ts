// What a member may reach over their own connection. It fails when a sync loses the team's server class,
// its role check or its project check, wherever in Orca those are switched on.
import { randomBytes } from 'node:crypto'
import { expect, test } from '@stablyai/playwright-test'
import { newChat } from './people-and-server/team-chat'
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
} from './people-and-server/team-people'
import {
  openTerminal,
  runInTerminal,
  screenOf,
  tabOf,
  terminalOf
} from './people-and-server/team-terminal'
import { startTeamServer, type TeamServer } from './people-and-server/team-server'

const NOT_YOUR_PROJECT = 'You do not have access to that project'
const SOMEONE_ELSES = "another person's session"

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
    expect(await mia.refusal(method, params), method).toMatch(
      /^Only team admins can|do not have permission|do not have access/
    )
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
  // Ben sees that there is a tab, but not its title, where agents say what they work on.
  const title = `invoices-${randomBytes(3).toString('hex')}`
  const [word, mark] = title.split('-')
  const setTitle = `printf '\\033]0;%s-%s\\007' ${word} ${mark}; read -r wait`
  await mia.call('terminal.send', { terminal, text: setTitle, enter: true })
  await expect.poll(() => everythingListed(mia)).toContain(title)
  expect(await everythingListed(ben)).not.toContain(title)
  expect(await ben.call('terminal.list', {})).toMatchObject({ terminals: [] })
  await mia.call('terminal.send', { terminal, text: 'go on', enter: true })

  const send = { terminal, text: 'echo from-ben', enter: true }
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

  // The server restarts for every update. In Docker the terminal ends with the container, and starts again when
  // somebody opens its tab. It must still be Mia's then, and shared as it was, also when that is Ben.
  await owner.call('team.sessionAccess.grant', { userId: ben.id, terminal, level: 'view' })
  const tab = await tabOf(mia, terminal)
  await server.restart()
  const open = { worktree: shared.worktree, ...tab, notifyClients: false }
  await expect
    .poll(() => ben.call('session.tabs.activate', open).then(() => 'open', String), {
      timeout: 60_000
    })
    .toBe('open')
  const again = await terminalOf(mia, tab)
  expect(again === terminal).toBe(server.keepsTerminals)
  expect(await runInTerminal(mia, again, 'echo "$ORCA_TEAM_USER_ID"')).toBe(mia.id)
  await expect.poll(() => screenOf(ben, again).catch(String)).toContain(mia.id)
  expect(await ben.refusal('terminal.send', { ...send, terminal: again })).toContain(
    'You can watch this session'
  )
  await owner.call('team.sessionAccess.revoke', { userId: ben.id, terminal: again })
  await expect
    .poll(() => screenOf(ben, again).then(() => 'reads it', String))
    .toContain(SOMEONE_ELSES)
})

test('an agent never opens in a terminal, for the owner either', async () => {
  for (const person of [owner, mia]) {
    for (const start of [{ command: 'claude', launchAgent: 'claude' }, { command: 'codex' }]) {
      const refused = await person.refusal('terminal.create', {
        worktree: shared.worktree,
        ...start
      })
      expect(refused).toContain('agents run in chats, not in terminals')
    }
    const terminal = await openTerminal(person, shared)
    const key = 'echo "key=[$ANTHROPIC_API_KEY$ANTHROPIC_BASE_URL]"'
    expect(await runInTerminal(person, terminal, key)).toBe('key=[]')
    // One that somebody installed themselves, and starts by typing.
    const own = `$(mktemp -d)/node_modules/@openai/codex/bin`
    const wait =
      'process.stdin.isTTY && process.stdin.setRawMode(true); setTimeout(() => {}, 60_000)'
    const made = `own=${own}; mkdir -p $own; echo '${wait}' > $own/codex.js`
    const typed = `${made}; sh -c "node $own/codex.js; stty -a"; echo ended`
    expect(await runInTerminal(person, terminal, typed)).toMatch(
      /agents run in chats, not in terminals[^]* icanon[^]*ended/
    )
    // Sent to the background, where it no longer belongs to the shell.
    for (const away of ['(node $own/codex.js &)', 'setsid -f node $own/codex.js']) {
      const shown = await runInTerminal(
        person,
        terminal,
        `${away}; sleep 8; echo left=$(pgrep -fc $own/codex.js)`
      )
      expect(shown, away).toContain('left=0')
    }
  }
})

test('taking a project away counts at once, and giving it back needs no new sign-in', async () => {
  const outcome = (): Promise<string> => readNotes(mia, shared).then(() => 'reads it', String)
  // The server may have only just started: every project stays closed until its folders are ready.
  await expect.poll(outcome, { timeout: 60_000 }).toBe('reads it')
  await revokeProject(owner, mia, shared.id)
  await expect.poll(outcome).toContain(NOT_YOUR_PROJECT)
  expect(await everythingListed(mia)).not.toContain(shared.name)
  await grantProject(owner, mia, shared.id)
  await expect.poll(outcome).toBe('reads it')
})

test('a suspended member is out until an admin lets them back in', async () => {
  await owner.call('team.members.setStatus', { userId: ben.id, status: 'suspended' })
  await expect.poll(() => readNotes(ben, beta).then(() => 'reads it', String)).not.toBe('reads it')
  await expect(signIn(server, ben)).rejects.toThrow('do not match an active team member')
  await owner.call('team.members.setStatus', { userId: ben.id, status: 'active' })
  const back = await signIn(server, ben)
  await expectReadsNotes(back, beta)
  back.close()

  const log = JSON.stringify(await owner.call('team.audit.list', {}))
  for (const person of [mia, ben]) {
    expect(log).toContain(person.id)
  }
})
