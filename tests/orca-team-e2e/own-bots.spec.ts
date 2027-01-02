// A bot belongs to the person who made it: others neither see it nor reach it, and it reaches no more than they do.
import { randomBytes } from 'node:crypto'
import { expect, test } from '@stablyai/playwright-test'
import { readChat, say } from './people-and-server/team-chat'
import {
  addProject,
  everythingListed,
  joinTeam,
  signInOwner,
  type Person,
  type Project
} from './people-and-server/team-people'
import { secretOf, startTeamServer, type TeamServer } from './people-and-server/team-server'

type BotOwner = { displayName: string; isYou: boolean; status: string }
type Bot = { id: string; name: string; teamOwner?: BotOwner }

const mark = (): string => randomBytes(4).toString('hex')

let server: TeamServer
let owner: Person
let mia: Person
let ben: Person
let alpha: Project
let beta: Project
let miasBot: Bot
let bensBot: Bot

async function makeBot(person: Person, name: string): Promise<Bot> {
  const unique = `${name}-${mark()}`
  const { bot } = await person.call<{ bot: Bot }>('bots.create', { name: unique, agent: 'claude' })
  return bot
}

const botsOf = async (person: Person): Promise<Bot[]> =>
  (await person.call<{ bots: Bot[] }>('bots.list', {})).bots

const openBotChat = async (person: Person, bot: Bot): Promise<string> =>
  (await person.call<{ sessionId: string }>('bots.session.start', { botId: bot.id })).sessionId

/** What a command answers that the bot runs in a chat of its own. */
async function botRuns(person: Person, bot: Bot, command: string): Promise<string> {
  const id = mark()
  const chat = await openBotChat(person, bot)
  const answer = new RegExp(`^DONE [^]*${id}`)
  const texts = await say(person, chat, `RUN: ${command} 2>&1; echo ${id}`, answer)
  return texts.find((text) => answer.test(text)) ?? ''
}

test.describe.configure({ mode: 'serial' })

test.beforeAll(async () => {
  server = await startTeamServer()
  owner = await signInOwner(server)
  mia = await joinTeam(server, owner, 'Mia')
  ben = await joinTeam(server, owner, 'Ben')
  alpha = await addProject(server, owner, 'alpha', [mia])
  beta = await addProject(server, owner, 'beta', [ben])
  miasBot = await makeBot(mia, 'Miabot')
  bensBot = await makeBot(ben, 'Benbot')
})

test.afterAll(async () => {
  for (const person of [owner, mia, ben]) {
    person?.close()
  }
  await server?.dispose()
})

test('each member has their own bots, and the owner sees whose each one is', async () => {
  expect((await botsOf(mia)).map(({ name }) => name)).toEqual([miasBot.name])
  expect((await botsOf(ben)).map(({ name }) => name)).toEqual([bensBot.name])
  expect(await everythingListed(ben)).not.toContain(miasBot.name)
  const seen = (await botsOf(owner)).find(({ id }) => id === miasBot.id)
  expect(seen?.teamOwner).toMatchObject({ displayName: 'Mia', isYou: false })

  for (const [method, params] of [
    ['bots.update', { botId: miasBot.id, updates: { name: 'Taken' } }],
    ['bots.delete', { botId: miasBot.id }],
    ['bots.session.start', { botId: miasBot.id }],
    ['bots.chats', { botId: miasBot.id }],
    ['bots.memory.history', { botId: miasBot.id }],
    ['bots.items.owner.list', { botId: miasBot.id }]
  ] as const) {
    expect(await ben.refusal(method, params), method).toContain("isn't yours")
  }
  await mia.call('bots.update', { botId: miasBot.id, updates: { paused: true } })
  await mia.call('bots.update', { botId: miasBot.id, updates: { paused: false } })
})

// Chats need the container, which has an agent and a model.
test.describe('@accounts', () => {
  test('a bot answers its person, and nobody else reads along', async () => {
    const chat = await openBotChat(mia, miasBot)
    const word = mark()
    await say(mia, chat, `hello ${word}`, new RegExp(`^DONE [^]*hello ${word}`))
    await expect(readChat(ben, chat)).rejects.toThrow(/access to that project/)
  })

  test("what a bot runs itself reaches its person's things and no one else's", async () => {
    const bots = await botRuns(mia, miasBot, 'orca bot list')
    expect(bots).toContain(miasBot.name)
    expect(bots).not.toContain(bensBot.name)
    const others = await botRuns(mia, miasBot, `orca bot chats --bot ${bensBot.id}`)
    expect(others).toContain('No bot named')
  })

  test('a bot stops with its person, and goes on when they are back', async () => {
    const chat = await openBotChat(ben, bensBot)
    await say(ben, chat, 'hello', /^DONE [^]*hello/)
    await owner.call('team.members.setStatus', { userId: ben.id, status: 'suspended' })
    await expect(say(owner, chat, 'go on', /go on/)).rejects.toThrow('This bot has stopped')
    await owner.call('team.members.setStatus', { userId: ben.id, status: 'active' })
    await expect
      .poll(async () => (await botsOf(owner)).find(({ id }) => id === bensBot.id)?.teamOwner)
      .toMatchObject({ status: 'active' })
    await say(owner, chat, 'go on', /^DONE [^]*go on/)
  })

  test('a bot works under an account of its own, in no project by itself', async () => {
    const account = /\b([3-5]\d{4})\b/.exec(await botRuns(mia, miasBot, 'id -u'))?.[1]
    expect(account).toBeDefined()
    for (const closed of [
      `cat ${alpha.folder}/notes.txt`,
      `cat ${beta.folder}/notes.txt`,
      'ls /data/profile'
    ]) {
      const shown = await botRuns(mia, miasBot, closed)
      expect(shown, closed).toMatch(/No such file|denied/)
      expect(shown, closed).not.toContain(secretOf(beta.name))
    }
    expect(await botRuns(mia, miasBot, 'ls /home/orca/orca/bots')).not.toMatch(/benbot/i)
  })

  test("a bot's commands see its person's projects, and open no terminal", async () => {
    const projects = await botRuns(mia, miasBot, 'orca repo list')
    expect(projects).toContain(alpha.name)
    expect(projects).not.toContain(beta.name)
    const terminal = `orca terminal create --worktree ${alpha.worktree} --command id`
    expect(await botRuns(mia, miasBot, terminal)).toContain("A bot can't do this on this server")
  })
})
