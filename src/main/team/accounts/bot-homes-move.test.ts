// Bots' homes from before separate accounts move once. Cut off anywhere, a bot must still have all it had.
import {
  existsSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  readlinkSync,
  renameSync,
  rmSync,
  symlinkSync,
  writeFileSync
} from 'node:fs'
import { join } from 'node:path'
import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  changeBotToolCredentials,
  readBotToolCredential,
  useBotToolCredentialsRoot
} from '../../bots/tools/bot-tool-credentials'
import { pinAgentSessionRecordLaunchDirectory } from '../../runtime/agent-session/records/agent-session-record-launch-directory-pin'
import { moveBotHomes, type BotHomesMove } from './bot-homes-move'
import { findBotHomes, teamBotHome } from './bot-homes-place'
import type * as GivenFiles from './given-files'

const disk = await vi.hoisted(async () => {
  const { mkdtempSync, realpathSync } = await import('node:fs')
  const { tmpdir } = await import('node:os')
  return { root: realpathSync(mkdtempSync(`${tmpdir()}/orca-bot-move-`)) }
})
vi.mock('./given-files', async (original) => ({
  ...(await original<typeof GivenFiles>()),
  BOT_HOMES: `${disk.root}/orca/bots`
}))

const from = join(disk.root, 'profile', 'bots')
const to = join(disk.root, 'orca', 'bots')
const claudeProjects = join(disk.root, 'claude')
const bucket = (path: string): string => path.replaceAll(/[^a-zA-Z0-9]/g, '-')
const text = (...path: string[]): string => readFileSync(join(...path), 'utf8')
const put = (path: string, content: string): void => {
  mkdirSync(join(path, '..'), { recursive: true })
  writeFileSync(path, content)
}
/** As the next start finds it. */
const homeOf = async (folder: string): Promise<string> => {
  await findBotHomes(from)
  return teamBotHome(to, folder)
}

let workspaces: { id: string; folderPath: string }[]
let chats: { sessionId: string; launchDirectory?: string }[]

async function started(): Promise<void> {
  await findBotHomes(from)
  const move = {
    from,
    claudeProjects,
    store: {
      getBotsIncludingPending: () => [{ folder: 'pip' }],
      getFolderWorkspaces: () => workspaces,
      updateFolderWorkspace: (id: string, { folderPath }: { folderPath: string }) => {
        workspaces = workspaces.map((one) => (one.id === id ? { id, folderPath } : one))
      }
    },
    records: async () => ({
      readOnly: false,
      listRecords: () => chats,
      pinLaunchDirectory: async (sessionId: string, folder: string) => {
        chats = chats.map((chat) =>
          chat.sessionId === sessionId
            ? // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: the pin reads only this field.
              pinAgentSessionRecordLaunchDirectory(chat as never, folder, 1)
            : chat
        )
      }
    })
  }
  // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: only what the move reads of bots, workspaces and chats.
  return moveBotHomes(move as unknown as BotHomesMove)
}

beforeEach(() => {
  rmSync(disk.root, { recursive: true, force: true })
  vi.stubEnv('ORCA_TEAM_ACCOUNTS', '1')
  vi.spyOn(console, 'warn').mockImplementation(() => {})
  useBotToolCredentialsRoot(join(disk.root, 'credentials'))
  workspaces = [
    { id: 'home', folderPath: join(from, 'pip') },
    { id: 'room', folderPath: join(from, 'group-crew') }
  ]
  chats = [{ sessionId: 'chat', launchDirectory: join(from, 'pip') }]
  put(join(from, 'pip/MEMORY.md'), 'what it knows')
  put(join(from, 'pip/memory/people.md'), 'Mia')
  symlinkSync(join(from, 'pip/memory'), join(from, 'pip/notes'))
  put(join(from, 'group-crew/plan.md'), 'the plan')
  put(join(from, 'not-a-bot/file'), 'left alone')
  put(join(claudeProjects, bucket(join(from, 'pip')), 'chat.jsonl'), 'hello')
  const saved = { url: 'https://tools.example.com/mcp', headers: {} }
  changeBotToolCredentials(join(from, 'pip'), new Map([['one', saved]]))
})
afterAll(() => {
  useBotToolCredentialsRoot(null)
  vi.unstubAllEnvs()
  vi.restoreAllMocks()
  rmSync(disk.root, { recursive: true, force: true })
})

const expectMoved = (): void => {
  const pip = join(to, 'pip')
  expect(teamBotHome(to, 'pip')).toBe(pip)
  expect([text(pip, 'MEMORY.md'), text(pip, 'notes/people.md')]).toEqual(['what it knows', 'Mia'])
  expect(readlinkSync(join(pip, 'notes'))).toBe(join(pip, 'memory'))
  expect(readBotToolCredential(pip, 'one')?.url).toBe('https://tools.example.com/mcp')
  expect(text(to, 'group-crew/plan.md')).toBe('the plan')
  expect(workspaces.map(({ folderPath }) => folderPath)).toEqual([pip, join(to, 'group-crew')])
  expect(chats[0]?.launchDirectory).toBe(pip)
  expect(text(claudeProjects, bucket(pip), 'chat.jsonl')).toBe('hello')
}

describe.skipIf(process.platform !== 'linux')("the move of bots' homes", () => {
  it('takes along their files, tool credentials and chats, and deletes nothing', async () => {
    // Going through these, it would never end.
    symlinkSync(join(from, 'pip'), join(from, 'pip/self'))
    symlinkSync(disk.root, join(from, 'pip/out'))
    await started()
    expectMoved()
    expect(['self', 'out'].map((name) => readlinkSync(join(to, 'pip', name)))).toEqual([
      join(to, 'pip'),
      disk.root
    ])
    expect(text(disk.root, 'profile/bots-moved/pip/MEMORY.md')).toBe('what it knows')
    expect(text(from, 'not-a-bot/file')).toBe('left alone')
    writeFileSync(join(to, 'pip/MEMORY.md'), 'learned since')
    await started()
    expect(text(to, 'pip/MEMORY.md')).toBe('learned since')
  })

  it('is finished at the next start when it was cut off', async () => {
    put(join(to, '.moving/pip/half'), '')
    expect(await homeOf('pip')).toBe(join(from, 'pip'))
    await started()
    expectMoved()
    expect(existsSync(join(to, 'pip/half'))).toBe(false)
    // Right after the home stood in the new place, with all else left to do.
    renameSync(join(disk.root, 'profile/bots-moved/pip'), join(from, 'pip'))
    workspaces = [{ id: 'home', folderPath: join(from, 'pip') }, ...workspaces.slice(1)]
    chats = [{ sessionId: 'chat', launchDirectory: join(from, 'pip') }]
    expect(await homeOf('pip')).toBe(join(to, 'pip'))
    await started()
    expectMoved()
    expect(existsSync(join(from, 'pip'))).toBe(false)
  })

  it('stays done when an older server made a folder in the usual place since', async () => {
    const kept = join(disk.root, 'profile/bots-moved')
    const journal = 'memory/journal/2027-01.md'
    await started()
    put(join(from, 'pip', journal), 'closed an item')
    expect(await homeOf('pip')).toBe(join(to, 'pip'))
    await started()
    expectMoved()
    const again = readdirSync(kept).find((name) => name.startsWith('pip-')) ?? ''
    expect(text(kept, again, journal)).toBe('closed an item')
    // The kept folders may be deleted once the bots work.
    rmSync(kept, { recursive: true })
    put(join(from, 'pip', journal), 'closed another')
    await started()
    expectMoved()
    expect(text(kept, 'pip', journal)).toBe('closed another')
  })

  it('leaves a home that can not move where it is', async () => {
    writeFileSync(join(disk.root, 'orca'), 'in the way')
    await started()
    expect(await homeOf('pip')).toBe(join(from, 'pip'))
    expect(text(from, 'pip/MEMORY.md')).toBe('what it knows')
    expect(workspaces[0]?.folderPath).toBe(join(from, 'pip'))
    expect(chats[0]?.launchDirectory).toBe(join(from, 'pip'))
  })
})
