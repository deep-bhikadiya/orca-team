// With separate accounts, the operating system itself keeps people and projects apart. These tests need the
// Docker image: its account helper, folder rights and own view don't exist in a plain server.
import { randomBytes } from 'node:crypto'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, test } from '@stablyai/playwright-test'
import { newChat, readChat, say, startChat } from './people-and-server/team-chat'
import { importFile } from './people-and-server/team-files'
import {
  addProject,
  grantProject,
  joinTeam,
  revokeProject,
  signIn,
  signInOwner,
  withoutProject,
  type Person,
  type Project
} from './people-and-server/team-people'
import { openTerminal, runInTerminal } from './people-and-server/team-terminal'
import { secretOf, startTeamServer, type TeamServer } from './people-and-server/team-server'

const PERSON_ACCOUNT = /^2[01]\d{3}$/
const PROJECT_ACCOUNT = /^3[01]\d{3}$/

let server: TeamServer
let owner: Person
let mia: Person
let ben: Person
let sam: Person
let alpha: Project
let beta: Project
let shared: Project
/** Mia's chat without a project. */
let hers: { chat: string; place: Project }

/** An answer that ends with this. `say` looks at every text of a chat, so each command needs an ending of its own. */
const answers = (ending: string): RegExp => new RegExp(`^DONE [^]*${RegExp.escape(ending)}\\s*$`)

/** No agent can move the folder of such a chat, or the one around it, and put a link there. */
async function staysInPlace(person: Person, { chat }: { chat: string }): Promise<void> {
  for (const folder of ['$PWD', '$(dirname "$PWD")']) {
    const mark = randomBytes(4).toString('hex')
    const move = `mv "${folder}" "${folder}.gone" 2>&1 | grep -o "not permitted"`
    await say(person, chat, `RUN: ${move}; echo ${mark}`, answers(`not permitted\n${mark}`))
  }
}

test.describe.configure({ mode: 'serial' })
test.describe('@accounts', () => {
  test.beforeAll(async () => {
    server = await startTeamServer()
    owner = await signInOwner(server)
    mia = await joinTeam(server, owner, 'Mia')
    ben = await joinTeam(server, owner, 'Ben')
    sam = await joinTeam(server, owner, 'Sam')
    alpha = await addProject(server, owner, 'alpha', [mia])
    beta = await addProject(server, owner, 'beta', [ben])
    shared = await addProject(server, owner, 'shared', [mia, ben])
  })

  test.afterAll(async () => {
    for (const person of [owner, mia, ben, sam]) {
      person?.close()
    }
    await server?.dispose()
  })

  test("a member's terminal runs as them and reaches only their projects", async () => {
    const terminal = await openTerminal(mia, alpha)
    const bens = await openTerminal(ben, beta)
    const miasAccount = await runInTerminal(mia, terminal, 'id -u')
    const bensAccount = await runInTerminal(ben, bens, 'id -u')
    expect(miasAccount).toMatch(PERSON_ACCOUNT)
    expect(bensAccount).toMatch(PERSON_ACCOUNT)
    expect(miasAccount).not.toBe(bensAccount)

    expect(await runInTerminal(mia, terminal, 'cat notes.txt')).toBe(secretOf(alpha.name))
    expect(await runInTerminal(mia, terminal, 'echo x > made.txt && git status --short')).toContain(
      'made.txt'
    )
    for (const closed of [
      `cat ${beta.folder}/notes.txt`,
      `ls /home/orca/people/${bensAccount}`,
      'ls /data/profile',
      'cat /data/profile/orca-team/team.db'
    ]) {
      expect(await runInTerminal(mia, terminal, `${closed} && echo OPENED`), closed).toMatch(
        /No such file|denied/
      )
    }
    // In a view of her own the other project isn't there at all.
    expect(await runInTerminal(mia, terminal, 'ls /workspaces')).not.toContain(beta.name)
  })

  test("Orca's own Git and search run under the project's account", async () => {
    const terminal = await openTerminal(mia, alpha)
    // A hook is a program a member wrote, and a link is a folder a member chose.
    await runInTerminal(
      mia,
      terminal,
      `printf '#!/bin/sh\\n{ id -u; env; } > "$PWD/who.txt"\\n' > .git/hooks/post-commit && chmod +x .git/hooks/post-commit`
    )
    await runInTerminal(mia, terminal, `ln -s ${beta.folder} other`)
    await mia.call('git.bulkStage', { worktree: alpha.worktree, filePaths: ['made.txt'] })
    await mia.call('git.commit', { worktree: alpha.worktree, message: 'from the app' })
    expect(await runInTerminal(mia, terminal, 'head -n 1 who.txt')).toMatch(PROJECT_ACCOUNT)
    expect(await runInTerminal(mia, terminal, 'grep -c -e _API_KEY -e _TOKEN who.txt')).toBe('0')

    const search = { worktree: alpha.worktree, query: 'secret of' }
    const found = JSON.stringify(await mia.call('files.search', search))
    expect(found).toContain(alpha.name)
    expect(found).not.toContain(beta.name)
  })

  test('a private file that someone imports opens to the project, and to nobody else', async () => {
    const onHerComputer = await mkdtemp(join(tmpdir(), 'orca-import-'))
    try {
      const file = join(onHerComputer, '.env.imported')
      await writeFile(file, 'IMPORTED=1\n', { mode: 0o600 })
      await importFile(mia, shared, file)
      await importFile(mia, alpha, file)
    } finally {
      await rm(onHerComputer, { recursive: true })
    }

    const miasTerminal = await openTerminal(mia, shared)
    expect(await runInTerminal(mia, miasTerminal, 'cat .env.imported')).toBe('IMPORTED=1')
    const bensTerminal = await openTerminal(ben, shared)
    const change = 'echo CHANGED=1 >> .env.imported && cat .env.imported'
    expect(await runInTerminal(ben, bensTerminal, change)).toMatch(/^IMPORTED=1\s+CHANGED=1$/)
    const chat = await startChat(mia, shared)
    await say(mia, chat, 'RUN: cat .env.imported', /^DONE IMPORTED=1\s+CHANGED=1/)

    const closed = `cat ${alpha.folder}/.env.imported && echo OPENED`
    expect(await runInTerminal(ben, bensTerminal, closed)).toMatch(/No such file|denied/)
  })

  test('a chat works as its project, for everyone who has it, and names who wrote', async () => {
    const chat = await startChat(mia, shared)
    const mark = randomBytes(4).toString('hex')
    const started = await say(mia, chat, `RUN: echo uid-${mark}-$(id -u)`, /^DONE uid-\w+-\d{5}/)
    const account = started.map((text) => /^DONE uid-\w+-(\d{5})/.exec(text)?.[1]).find(Boolean)
    expect(account).toMatch(PROJECT_ACCOUNT)

    // The scripted model repeats what it was sent: the agent is told who wrote the prompt.
    const told = new RegExp(`^DONE [^]*written by "Ben[^]*hello ${mark}`)
    // In the chat itself the prompt stays as he typed it.
    expect(await say(ben, chat, `hello ${mark}`, told)).toContain(`hello ${mark}`)

    await say(ben, chat, `RUN: cat ${alpha.folder}/notes.txt`, /^DONE [^]*(No such file|denied)/)
    await say(mia, chat, 'RUN: echo "token=[$GH_TOKEN$GITHUB_TOKEN]"', /^DONE token=\[\]/)

    await expect(readChat(sam, chat)).rejects.toThrow(/access to that project/)
    expect(await sam.refusal('agentSession.create', newChat(shared))).toContain('that project')
  })

  test('a chat keeps to the models that its writer may use, and so do its helpers', async () => {
    const limitClaude = (limit: object | null): Promise<unknown> =>
      owner.call('team.agentLimits.set', { agent: 'claude', limit })
    const chat = await startChat(mia, shared)
    await limitClaude({ models: [{ id: 'sonnet', label: 'Sonnet' }], efforts: ['low', 'medium'] })
    try {
      await expect.poll(() => mia.call('team.me').then(() => 'back', String)).toBe('back')
      await say(mia, chat, 'MODEL?', /^DONE claude-sonnet/)
      await say(mia, chat, 'MODEL?', /can't use Opus in Claude. Pick Sonnet/, { model: 'opus' })
      await say(mia, chat, 'HELPER: opus', /^DONE [^]*DONE claude-sonnet/)
      await say(owner, chat, 'HELPER: opus', /^DONE [^]*DONE claude-opus/, { model: 'sonnet' })
    } finally {
      await limitClaude(null)
    }
  })

  test('a chat without a project runs in a folder of its own person, for everyone', async () => {
    const ada = await joinTeam(server, owner, 'Ada', 'admin')
    const phone = await signIn(server, mia, 'mobile')
    const accounts = new Map<Person, string | undefined>()
    for (const person of [mia, phone, owner, ada]) {
      const place = await withoutProject(person)
      const chat = await startChat(person, place)
      const make = 'RUN: echo mine > made.txt && echo "$(id -u) in $PWD"'
      const said = await say(person, chat, make, /^DONE \d{5} in /)
      const [, account, folder] = said
        .map((text) => /^DONE (\d{5}) in (.+)/.exec(text))
        .find(Boolean)!
      expect(account).toMatch(PROJECT_ACCOUNT)
      expect(folder).toBe(place.folder)
      accounts.set(person, account)
      hers ??= { chat, place }
      if (person === phone) {
        await readChat(mia, chat)
      } else if (person !== mia) {
        await expect(readChat(mia, chat)).rejects.toThrow(/access to that project/)
      }
      const others = person === mia || person === phone ? [] : [hers.place.folder]
      for (const closed of [`${alpha.folder}/notes.txt`, '/data/profile', ...others]) {
        await say(
          person,
          chat,
          `RUN: ls ${closed} || echo closed: ${closed}`,
          answers(`closed: ${closed}`)
        )
      }
    }
    expect(accounts.get(phone)).toBe(accounts.get(mia))
    expect(new Set(accounts.values()).size).toBe(3)

    const { chat, place } = hers
    await staysInPlace(mia, hers)
    expect(
      await owner.refusal('team.projects.grant', {
        userId: ben.id,
        projectId: place.id,
        level: 'use'
      })
    ).toContain('only for the person who started it')
    const file = { worktree: place.worktree, relativePath: 'made.txt' }
    await expect(readChat(ben, chat)).rejects.toThrow(/access to that project/)
    expect(await ben.refusal('files.read', file)).toContain('that project')
    const bens = await openTerminal(ben, beta)
    expect(await runInTerminal(ben, bens, `ls ${place.folder} && echo OPENED`)).toMatch(
      /No such file|denied/
    )
    for (const person of [mia, owner, ada]) {
      await readChat(person, chat)
      expect(JSON.stringify(await person.call('files.read', file))).toContain('mine')
      const terminal = await openTerminal(person, place)
      expect(await runInTerminal(person, terminal, 'id -u; cat made.txt')).toMatch(
        /^2[01]\d{3}\s+mine$/
      )
    }
    phone.close()
    ada.close()
  })

  test("the team's AI sign-ins and keys reach chats, and no terminal", async () => {
    const signIns = '/home/orca/people/.sign-ins'
    await server.shell(`echo opened > ${signIns}/claude/probe && chmod 666 ${signIns}/claude/probe`)
    const key = 'echo "key=[$ANTHROPIC_API_KEY$ANTHROPIC_BASE_URL$CLAUDE_SECURESTORAGE_CONFIG_DIR]"'
    for (const person of [mia, owner]) {
      const terminal = await openTerminal(person, shared)
      for (const closed of [`cat ${signIns}/claude/probe`, `ls ${signIns}`]) {
        expect(await runInTerminal(person, terminal, closed), closed).toMatch(/No such file|denied/)
      }
      expect(await runInTerminal(person, terminal, key)).toBe('key=[]')
    }
    const chat = await startChat(mia, shared)
    await say(mia, chat, `RUN: cat ${signIns}/claude/probe`, /^DONE opened/)
    await server.shell(`rm ${signIns}/claude/probe`)
  })

  test('an AI tool that somebody starts in a terminal is ended, and other programs run on', async () => {
    const codex = '~/own/node_modules/@openai/codex/bin'
    const wait = "process.stdout.write('ran on'); setTimeout(() => {}, 60_000)"
    for (const person of [mia, owner]) {
      const terminal = await openTerminal(person, shared)
      await runInTerminal(
        person,
        terminal,
        `mkdir -p ~/own ${codex} && printf '%s' "${wait}" > ${codex}/codex.js && cp /usr/bin/sleep ~/own/gemini && cp /usr/bin/sleep ~/own/goose`
      )
      for (const agent of [
        'claude',
        '/opt/agents/node_modules/.bin/codex',
        `node ${codex}/codex.js`,
        '~/own/gemini 60',
        'bash -c "exec -a notes ~/own/gemini 60"'
      ]) {
        const shown = await runInTerminal(person, terminal, `${agent}; echo ended`)
        expect(shown, agent).toContain('agents run in chats, not in terminals')
        expect(shown, agent).toContain('ended')
      }
      for (const work of ['~/own/goose 3', 'node -e "setTimeout(() => {}, 3000)" claude']) {
        expect(await runInTerminal(person, terminal, `${work}; echo code=$?`), work).toBe('code=0')
      }
    }
    const chat = await startChat(mia, shared)
    await say(mia, chat, 'RUN: sleep 3; echo still here', /^DONE still here/)
  })

  test("a chat's private .env file opens to the project's people, and a person's stays theirs", async () => {
    // Both terminals are open before there is a file.
    const terminal = await openTerminal(mia, shared)
    const bens = await openTerminal(ben, shared)
    await runInTerminal(ben, bens, 'echo BEN=1 > .env.ben && chmod 600 .env.ben')
    const chat = await startChat(mia, shared)
    const make = 'for f in .env.local key.pem; do echo MADE=1 > $f; chmod 600 $f; done; echo made'
    await say(mia, chat, `RUN: ${make}`, /^DONE made/)
    for (const [person, open] of [
      [mia, terminal],
      [ben, bens]
    ] as const) {
      await expect.poll(() => runInTerminal(person, open, 'cat .env.local')).toBe('MADE=1')
    }
    await runInTerminal(mia, terminal, 'echo MIA=1 >> .env.local')
    expect(await runInTerminal(ben, bens, 'cat .env.local')).toContain('MIA=1')
    expect(await runInTerminal(mia, terminal, 'cat .env.ben key.pem')).toMatch(
      /\.env\.ben: Permission denied\s+cat: key\.pem: Permission denied/
    )
  })

  test('taking a project away ends what the person still runs in it', async () => {
    const terminal = await openTerminal(ben, shared)
    const seconds = `4${Math.floor(Math.random() * 9000) + 1000}`
    await ben.call('terminal.send', { terminal, text: `sleep ${seconds}`, enter: true })
    const running = (): Promise<string> => server.shell(`pgrep -fc 'sleep ${seconds}' || true`)
    const runs = async (): Promise<boolean> => Number(await running()) > 1
    await expect.poll(runs).toBe(true)
    await revokeProject(owner, ben, shared.id)
    await expect.poll(runs).toBe(false)
    const elsewhere = await openTerminal(ben, beta)
    expect(await runInTerminal(ben, elsewhere, `cat ${shared.folder}/notes.txt`)).toMatch(
      /No such file|denied/
    )
    await grantProject(owner, ben, shared.id)
  })

  test('all of it still holds after the server restarts', async () => {
    await server.restart()
    await expect
      .poll(() => openTerminal(mia, alpha).then(() => 'opened', String), { timeout: 60_000 })
      .toBe('opened')
    const terminal = await openTerminal(mia, alpha)
    expect(await runInTerminal(mia, terminal, 'id -u')).toMatch(PERSON_ACCOUNT)
    expect(await runInTerminal(mia, terminal, `cat ${beta.folder}/notes.txt`)).toMatch(
      /No such file|denied/
    )
    const chat = await startChat(ben, shared)
    await say(ben, chat, 'RUN: echo again-$(id -u)', /^DONE again-3[01]\d{3}/)
    await staysInPlace(mia, hers)
    await say(mia, hers.chat, 'RUN: echo still $(cat made.txt)', answers('still mine'))
    await expect(readChat(ben, hers.chat)).rejects.toThrow(/access to that project/)
  })
})
