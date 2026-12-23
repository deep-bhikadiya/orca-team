import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { gitCallerOf } from './go-between-callers'
import { oneTimeGitEnv, setGitDoor } from './go-between-config'

const people = new Map([['mia', { id: 'mia', displayName: 'Mia' }]])
let having: string[]
let running: boolean
let writer: string | null
const readOnly = {
  directory: {
    user: (id: string) => people.get(id),
    activeUserIdsFor: () => having
  },
  accountOfProject: (project: string) => (project === 'app' ? 30_001 : undefined),
  projectOfChat: (id: string) => (id === 'chat' ? 'app' : id === 'other' ? 'new' : undefined),
  isAgentRunning: () => running,
  writerOf: () => writer
}
// oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: only a person's id and name are read.
const known = readOnly as unknown as Parameters<typeof gitCallerOf>[1]

beforeEach(() => {
  having = ['mia']
  running = true
  writer = 'mia'
  setGitDoor({
    port: 1,
    projectOf: () => 'app',
    addressStarts: () => [],
    root: '/nowhere',
    letRead: async () => {},
    user: () => undefined,
    writerOf: () => writer
  })
})
afterEach(() => setGitDoor(null))

it('is the last writer of a chat, or nobody', () => {
  const mia = {
    project: 'app',
    account: 30_001,
    isChat: true,
    mayPush: true,
    person: { id: 'mia', name: 'Mia' }
  }
  expect(gitCallerOf('chat', known)).toEqual(mia)
  writer = null
  expect(gitCallerOf('chat', known)).toEqual({ ...mia, person: null })
})

it('is refused once the agent stops or its writer loses the project', () => {
  having = []
  expect(gitCallerOf('chat', known)?.refuse).toMatch(/^Mia no longer has this project/)
  running = false
  expect(gitCallerOf('chat', known)?.refuse).toMatch(/not running/)
})

it('knows no other id, nor a project without an account', () => {
  expect(gitCallerOf('made-up', known)).toBeUndefined()
  expect(gitCallerOf('other', known)).toBeUndefined()
})

it('is the person a command runs for, only while it runs', () => {
  running = false
  const { env, end } = oneTimeGitEnv({ project: 'app', userId: 'mia', mayPush: false })
  const id = /http:\/\/(once-[\w-]+):x@/.exec(env.GIT_CONFIG_PARAMETERS ?? '')?.[1] ?? ''
  expect(gitCallerOf(id, known)).toMatchObject({
    isChat: false,
    mayPush: false,
    person: { id: 'mia' }
  })
  expect(gitCallerOf(id, known)?.refuse).toBeUndefined()
  end()
  expect(gitCallerOf(id, known)).toBeUndefined()
})

it('forgets the id of a command that hangs', () => {
  vi.useFakeTimers()
  try {
    const { env } = oneTimeGitEnv({ project: 'app', userId: 'mia', mayPush: true })
    const id = /http:\/\/(once-[\w-]+):x@/.exec(env.GIT_CONFIG_PARAMETERS ?? '')?.[1] ?? ''
    vi.advanceTimersByTime(60 * 60_000)
    expect(gitCallerOf(id, known)).toBeDefined()
    vi.advanceTimersByTime(60 * 60_000)
    expect(gitCallerOf(id, known)).toBeUndefined()
  } finally {
    vi.useRealTimers()
  }
})
