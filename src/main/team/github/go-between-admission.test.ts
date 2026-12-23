import { createServer, request, type ClientRequest, type Server } from 'node:http'
import { setTimeout as sleep } from 'node:timers/promises'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { startGoBetween, type GoBetween } from './go-between'

const CHAT = 'chat-in-app'
const PUSH = '/example/app.git/git-receive-pack'
const LIST = '/example/app.git/info/lfs/objects/batch'

let github: Server
let door: GoBetween
let writer: string
let refuse: string | undefined
/** `<token> <body>` of every call that GitHub got all of. */
let taken: string[]
let started: number

beforeEach(async () => {
  // Only what checks a call that is held open.
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
  writer = 'mia'
  refuse = undefined
  taken = []
  started = 0
  github = createServer(async (asked, answer) => {
    started += 1
    let body = ''
    try {
      for await (const chunk of asked) {
        body += String(chunk)
      }
    } catch {
      return
    }
    const basic = asked.headers.authorization?.replace('Basic ', '') ?? ''
    taken.push(`${Buffer.from(basic, 'base64').toString().split(':')[1]} ${body}`)
    answer.end('taken')
  })
  await new Promise<void>((resolve) => github.listen(0, '127.0.0.1', resolve))
  const address = github.address()
  door = await startGoBetween({
    github: `http://127.0.0.1:${typeof address === 'object' ? address?.port : ''}`,
    callerOf: () => ({
      project: 'app',
      account: 30_001,
      isChat: true,
      mayPush: true,
      person: { id: writer, name: writer },
      refuse
    }),
    accountOfConnection: async () => 30_001,
    tokenOf: async (userId) => `token-of-${userId}`,
    linkFor: async () => ({ fullName: 'example/app', canPush: true }),
    noteChange: () => {}
  })
})
afterEach(async () => {
  vi.useRealTimers()
  await door.close()
  github.closeAllConnections()
  github.close()
})

/** Long enough for the door to have taken what was sent. */
const doorHasIt = (): Promise<void> =>
  // ast-grep-ignore: test-no-real-time-wait -- the door shows nothing when a part of a body reaches it.
  sleep(100)

function start(path: string): { call: ClientRequest; said: Promise<string> } {
  const call = request({
    port: door.port,
    host: '127.0.0.1',
    method: 'POST',
    path: `http://github.com${path}`,
    headers: { 'proxy-authorization': `Basic ${btoa(`${CHAT}:x`)}` }
  })
  const said = new Promise<string>((resolve, reject) => {
    call.on('error', reject)
    call.on('response', async (answer) => {
      let text = ''
      for await (const chunk of answer) {
        text += String(chunk)
      }
      resolve(`${answer.statusCode} ${text}`)
    })
  })
  return { call, said }
}

it('asks for large files as whoever wrote last once all of the list is here', async () => {
  const { call, said } = start(LIST)
  call.write('{"operation":')
  await doorHasIt()
  writer = 'sam'
  call.end('"upload"}')
  expect(await said).toBe('200 taken')
  expect(taken).toEqual(['token-of-sam {"operation":"upload"}'])
})

it.each([
  ['someone else wrote', () => (writer = 'sam'), 'more', /^403 Someone else wrote in this chat/],
  ['the person lost the project', () => (refuse = 'Mia lost it.'), 'more', /^403 Mia lost it\./],
  [
    'the person lost it before the end',
    () => (refuse = 'Mia lost it.'),
    'end',
    /^403 Mia lost it\./
  ],
  ['nothing more comes', () => {}, 'nothing', /^403 This call to GitHub stopped halfway/]
])('ends a push that is held open once %s', async (_name, change, then, sentence) => {
  const { call, said } = start(PUSH)
  call.write('half of ')
  await vi.waitFor(() => expect(started).toBe(1))
  vi.advanceTimersByTime(60_000)
  call.write('all ')
  await doorHasIt()
  // One that is still coming goes on.
  vi.advanceTimersByTime(115_000)
  change()
  if (then === 'more') {
    call.write('of ')
  } else if (then === 'end') {
    call.end()
  } else {
    vi.advanceTimersByTime(10_000)
  }
  expect(await said).toMatch(sentence)
  call.end('it')
  await doorHasIt()
  expect(taken).toEqual([])
})
