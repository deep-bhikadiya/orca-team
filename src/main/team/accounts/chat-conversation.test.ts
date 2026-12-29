import type { PathLike } from 'node:fs'
import type * as FilePromises from 'node:fs/promises'
import {
  appendFile,
  link,
  lstat,
  mkdir,
  readFile,
  readdir,
  rm,
  symlink,
  writeFile
} from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { AgentSessionProviderHandleLink } from '../../../shared/agent-session/lifecycle/provider-handles/agent-session-provider-handle'
import type * as AccountCommands from './account-commands'
import type * as AccountLaunch from './account-launch'
import { agentSessionAccountHome } from '../../../shared/agent-session/lifecycle/accounts/agent-session-account-home'
import type { AgentSessionRecord } from '../../../shared/agent-session/lifecycle/agent-session-record'
import { claudeProjectBuckets } from '../../ai-vault/scanners/claude/claude-project-dir-encoding'
import { CLAUDE_STRUCTURED_AGENT } from '../../claude/structured/claude-structured-agent-definition'
import type * as CodexSession from '../../codex/app-server/codex-app-server-session'
import { copyCodexConversation } from '../../codex/codex-conversation-copy'
import { setStructuredAgentSessionHost } from '../../native-chat/agent-session-wire/host/structured-agent-session-registry'
import type { StructuredAgentSessionHost } from '../../native-chat/agent-session-wire/host/structured-agent-session-host'
import { agentSessionRecordFixture } from '../../native-chat/testing/agent-session-record-test-fixture'
import type { OrcaRuntimeService } from '../../runtime/orca-runtime'
import { composeStructuredLaunch } from '../../runtime/agent-session/launch/structured-agent-launch-composition'
import { RpcDispatcher } from '../../runtime/rpc/dispatcher'
import { noClientBrowserPages } from '../../runtime/rpc/testing/no-client-browser-pages.test-fixtures'
import { AI_VAULT_METHODS } from '../../runtime/rpc/methods/history/ai-vault'
import { TeamDirectory, setActiveTeamDirectory } from '../authz/team-directory'
import { setTeamSessionEnv } from '../attribution/team-attribution'
import type * as GitDoor from '../github/go-between-config'
import { runWithActiveRpcCaller } from '../../runtime/rpc/callers/active-call'
import { handOverChatConversation, readyChatConversation } from './chat-conversation'
import { ChatMoves, setChatMoves } from './chat-moves'
import { lendChatConversation, lendConversationFile } from './conversation-lending'
import { setProjectChats } from './project-chats'

// Real files and the real shell script. Only who owns a file is pretended: that needs a container.
const disk = vi.hoisted(() => ({
  home: `${process.env.TMPDIR ?? '/tmp'}/chat-conversation-${process.pid}`,
  owners: new Map<string, number>(),
  // Linux gives a new file the number of one that was just deleted.
  idOf: ({ ino, birthtimeMs }: { ino: number; birthtimeMs: number }) => `${ino} ${birthtimeMs}`
}))
vi.mock('node:fs/promises', async (original) => {
  const fs = await original<typeof FilePromises>()
  const pretended = async (path: PathLike) => {
    const stat = await fs.lstat(path)
    stat.uid = disk.owners.get(disk.idOf(stat)) ?? stat.uid
    return stat
  }
  return { ...fs, lstat: pretended }
})
vi.mock('./account-launch', async (original) => ({
  ...(await original<typeof AccountLaunch>()),
  SERVER_HOME: disk.home,
  areTeamAccountsEnabled: () => true,
  personHome: (uid: number) => `${disk.home}/people/${uid}`
}))
vi.mock('./home-repair', () => ({ repairHome: async () => {} }))
vi.mock('./chat-folder', () => ({ openChatFolder: async () => {} }))
vi.mock('../github/go-between-config', async (original) => ({
  ...(await original<typeof GitDoor>()),
  projectOfAccount: (account: number) => (account === 30_001 ? 'shared' : undefined)
}))
const codex = vi.hoisted(() => ({ run: vi.fn() }))
vi.mock('../../codex/app-server/codex-app-server-session', async (original) => ({
  ...(await original<typeof CodexSession>()),
  runCodexAppServerSession: codex.run
}))
vi.mock('./account-commands', async (original) => {
  const real = await original<typeof AccountCommands>()
  return {
    ...real,
    runAccountCommand: async (_as: string, args: string[], input?: string | number) => {
      const [uid, , file, ...rest] = args
      if (file === real.SETFACL) {
        return ''
      }
      const said = await real.runAccountCommand(file, rest, input)
      for (const path of await filesIn(`people/${uid}`)) {
        const id = disk.idOf(await lstat(join(disk.home, `people/${uid}`, path)))
        disk.owners.set(id, disk.owners.get(id) ?? Number(uid))
      }
      return said
    }
  }
})

const SERVER = process.getuid?.() ?? 0
const MOVES = join(disk.home, 'moves/chat-moves.json')
const FOLDERS = [
  { path: '/w/shared', account: 30_001 },
  { path: '/w/shared/vendor/other', account: 30_009 },
  { path: '/w/shared-tree', account: 30_001 }
]
const [MIA, BEN, PROJECT, LATER_PROJECT] = [20_001, 20_002, 30_001, 30_002]
const THREAD = '01a2a243-8fc7-7a41-b106-2b123fe71150'
const PARENT = '01a2a243-0000-7a41-b106-2b123fe71150'
const rollout = (id: string, day = '23'): string =>
  `.codex/sessions/2026/12/${day}/rollout-2026-12-${day}T09-37-46-${id}.jsonl`
const claude = (name: string, folder = '-w-shared'): string => `.claude/projects/${folder}/${name}`

const at = (file: string, uid = SERVER): string =>
  join(disk.home, uid === SERVER ? '' : `people/${uid}`, file)
const ownerOf = async (file: string): Promise<number> => (await lstat(at(file))).uid
async function filesIn(folder: string): Promise<string[]> {
  const root = join(disk.home, folder)
  const found = await readdir(root, { recursive: true, withFileTypes: true }).catch(() => [])
  return found
    .filter((entry) => entry.isFile())
    .map((entry) => join(entry.parentPath, entry.name).slice(root.length + 1))
    .toSorted()
}

/** A conversation in someone's home, with the server's name for it. */
async function put(owner: number, file: string, text = `${file} of ${owner}\n`): Promise<void> {
  await mkdir(dirname(at(file)), { recursive: true })
  await mkdir(dirname(at(file, owner)), { recursive: true })
  await writeFile(at(file, owner), text)
  if (owner !== SERVER) {
    await link(at(file, owner), at(file))
  }
  disk.owners.set(disk.idOf(await lstat(at(file))), owner)
}
function thread(cwd = '/w/shared', base?: string): string {
  const history_base = base && { thread_id: base, end_ordinal_exclusive: 1, end_byte_offset: 1 }
  return `${JSON.stringify({ type: 'session_meta', payload: { cwd, history_base } })}\n{}\n`
}

function chain(
  agent: 'claude' | 'codex',
  nativeId: string,
  origin: 'created' | 'adopted' = 'created'
): AgentSessionProviderHandleLink[] {
  const transport = agent === 'codex' ? 'codex-app-server' : 'claude-sdk'
  const handle = { transport, agent, nativeId }
  return [{ linkId: 'link', handle, origin, mintedAtFence: 1, observedAt: 1 }]
}
const start = (
  providerHandleChain: AgentSessionProviderHandleLink[],
  uid = PROJECT,
  cwd = '/w/shared'
): Promise<Record<string, string>> =>
  handOverChatConversation({ sessionId: 'chat', providerHandleChain }, cwd, {
    ORCA_TEAM_ACCOUNT: String(uid)
  })
const startServer = (starter: number[] = [MIA]): void =>
  setChatMoves(
    new ChatMoves(
      MOVES,
      () => starter,
      async () => FOLDERS
    )
  )

beforeEach(async () => {
  await rm(disk.home, { recursive: true, force: true })
  await mkdir(disk.home, { recursive: true })
  disk.owners.clear()
  startServer()
  vi.spyOn(console, 'warn').mockImplementation(() => {})
})
afterEach(async () => {
  setChatMoves(null)
  vi.restoreAllMocks()
  await rm(disk.home, { recursive: true, force: true })
})

describe('a Codex chat', () => {
  it('moves with every part, and is lent the conversation it was forked from', async () => {
    const [first, rewound] = [
      rollout(THREAD),
      rollout(`${THREAD}_${PARENT.replace('0000', '1111')}`)
    ]
    await put(MIA, rollout(PARENT, '22'), thread())
    await put(SERVER, first, thread('/w/shared', PARENT))
    await put(MIA, rewound, thread('/w/shared', THREAD))
    await start(chain('codex', THREAD))

    const parts = [rollout(PARENT, '22'), first, rewound]
    expect(await filesIn(`people/${PROJECT}`)).toEqual(parts.toSorted())
    expect(await Promise.all(parts.map(ownerOf))).toEqual([MIA, PROJECT, PROJECT])
    // Mia's other conversations may have been forked from any of these, so none of them changes its name.
    expect(await filesIn(`people/${MIA}`)).toEqual([parts[0], rewound])
  })

  it('takes along what it was lent when its project gets another account', async () => {
    const files = [rollout(PARENT, '22'), rollout(THREAD)]
    await put(MIA, files[0], thread())
    await put(MIA, files[1], thread('/w/shared', PARENT))
    await start(chain('codex', THREAD))
    startServer()
    await start(chain('codex', THREAD), LATER_PROJECT)
    expect(await filesIn(`people/${LATER_PROJECT}`)).toEqual(files)
    expect(await Promise.all(files.map(ownerOf))).toEqual([MIA, LATER_PROJECT])
  })

  it('does not move without the conversation it was forked from', async () => {
    await put(BEN, rollout(PARENT, '22'), thread())
    await put(MIA, rollout(THREAD), thread('/w/shared', PARENT))
    await expect(start(chain('codex', THREAD))).rejects.toThrow('could not be moved')
    expect(await ownerOf(rollout(THREAD))).toBe(MIA)
  })

  it('moves when it began in another folder of the project, and says when it was another project', async () => {
    await put(MIA, rollout(THREAD), thread('/w/shared-tree/packages/api'))
    await start(chain('codex', THREAD))
    expect(await ownerOf(rollout(THREAD))).toBe(PROJECT)

    startServer()
    await put(MIA, rollout(PARENT), thread('/w/shared/vendor/other'))
    const other = { sessionId: 'other', providerHandleChain: chain('codex', PARENT) }
    const env = { ORCA_TEAM_ACCOUNT: String(PROJECT) }
    await expect(handOverChatConversation(other, '/w/shared', env)).rejects.toThrow(
      'could not be moved'
    )
    expect(await ownerOf(rollout(PARENT))).toBe(MIA)
  })

  it("leaves out parts of someone else's, and of another folder", async () => {
    await put(MIA, rollout(THREAD), thread())
    await put(BEN, rollout(THREAD, '24'), thread())
    await put(MIA, rollout(THREAD, '25'), thread('/w/other'))
    await start(chain('codex', THREAD))
    expect(await filesIn(`people/${PROJECT}`)).toEqual([rollout(THREAD)])
    expect(await ownerOf(rollout(THREAD, '24'))).toBe(BEN)
  })

  it('can not ask for a conversation by calling it the one it was forked from', async () => {
    await start([])
    await put(MIA, rollout(PARENT, '22'), thread())
    await put(SERVER, rollout(PARENT, '21'), thread())
    await put(PROJECT, rollout(THREAD), thread('/w/shared', PARENT))
    await start(chain('codex', THREAD))
    expect(await filesIn(`people/${PROJECT}`)).toEqual([rollout(THREAD)])
  })
})

describe('a Claude chat', () => {
  it('moves with the conversations of its subagents, also in a folder with a long path', async () => {
    const cwd = `/w/${'long-name/'.repeat(30)}end`
    const folder = [...claudeProjectBuckets(cwd)].at(-1)
    const files = [claude('abc-1.jsonl', folder), claude('abc-1/subagents/agent-1.jsonl', folder)]
    await put(MIA, files[0])
    await put(MIA, files[1])
    await put(BEN, claude('abc-1/subagents/agent-2.jsonl', folder))
    await start(chain('claude', 'abc-1'), PROJECT, cwd)
    expect(await filesIn(`people/${PROJECT}`)).toEqual(files.toSorted())
  })

  it("takes a conversation it was opened from out of its starter's home only", async () => {
    const adopted = chain('claude', 'abc-1', 'adopted')
    for (const owner of [BEN, SERVER]) {
      await put(owner, claude('abc-1.jsonl'))
      await start(adopted)
      expect(await filesIn(`people/${PROJECT}`)).toEqual([])
      await rm(at(claude('abc-1.jsonl')))
    }
    await put(MIA, claude('abc-1.jsonl'))
    await start(adopted)
    expect(await ownerOf(claude('abc-1.jsonl'))).toBe(PROJECT)
    // `claude --resume` in her terminal must not go on with the old copy.
    expect(await filesIn(`people/${MIA}`)).toEqual([claude('abc-1.jsonl.moved')])
    // The guide's way back to v0.1.10 gives it back to those named here.
    expect(await filesIn('.orca/moved-chats')).toEqual([`${MIA}/${claude('abc-1.jsonl')}`])
  })

  it("stops looking in its starter's home after the first move, also after a restart", async () => {
    await put(MIA, claude('abc-1.jsonl'))
    await start(chain('claude', 'abc-1'))
    startServer()
    await put(MIA, claude('abc-1/subagents/agent-1.jsonl'))
    await start(chain('claude', 'abc-1'))
    expect(await filesIn(`people/${PROJECT}`)).toEqual([claude('abc-1.jsonl')])

    // The project was removed and added again, which gave it another account.
    await start(chain('claude', 'abc-1'), LATER_PROJECT)
    expect(await filesIn(`people/${LATER_PROJECT}`)).toEqual([claude('abc-1.jsonl')])
    expect(await ownerOf(claude('abc-1.jsonl'))).toBe(LATER_PROJECT)
  })

  it('does not start when the list of moves is cut off, and the log names the file', async () => {
    await put(MIA, claude('abc-1.jsonl'))
    await mkdir(dirname(MOVES), { recursive: true })
    await writeFile(MOVES, '')
    await expect(start(chain('claude', 'abc-1'))).rejects.toThrow('could not be moved')
    const logged = vi.mocked(console.warn).mock.calls.flat().map(String).join(' ')
    expect(logged).toContain(`${MOVES} is damaged`)
  })
})

describe('a chat that the server was moving when it stopped', () => {
  it('goes on with all of it', async () => {
    const files = [rollout(THREAD), rollout(`${THREAD}_${PARENT}`, '24')]
    await put(MIA, files[0], thread())
    await put(MIA, files[1], thread('/w/shared', THREAD))
    const day = dirname(at(files[1], PROJECT))
    await mkdir(dirname(day), { recursive: true })
    await writeFile(day, 'in the way')
    await expect(start(chain('codex', THREAD))).rejects.toThrow('could not be moved')
    expect(await Promise.all(files.map(ownerOf))).toEqual([PROJECT, MIA])

    await rm(day)
    startServer()
    await start(chain('codex', THREAD))
    expect(await Promise.all(files.map(ownerOf))).toEqual([PROJECT, PROJECT])
  })
})

describe('the copy', () => {
  const file = claude('abc-1.jsonl')

  it('does not start the agent when it fails, and leaves the conversation as it was', async () => {
    await put(MIA, file)
    await mkdir(at('', PROJECT), { recursive: true })
    await writeFile(at('.claude', PROJECT), 'in the way')
    await expect(start(chain('claude', 'abc-1'))).rejects.toThrow('could not be moved')
    expect(await readFile(at(file), 'utf8')).toBe(`${file} of ${MIA}\n`)
    expect(await ownerOf(file)).toBe(MIA)
    expect(await filesIn(`people/${MIA}`)).toEqual([file])

    await rm(at('.claude', PROJECT))
    await start(chain('claude', 'abc-1'))
    expect(await ownerOf(file)).toBe(PROJECT)
  })

  it('replaces one that is shorter, a link, or half written', async () => {
    await put(SERVER, file, 'one\ntwo\n')
    const own = at(file, PROJECT)
    await mkdir(dirname(own), { recursive: true })
    await writeFile(own, 'one\n')
    await writeFile(`${own}.new`, 'on')
    await start(chain('claude', 'abc-1'))
    expect(await readFile(own, 'utf8')).toBe('one\ntwo\n')
    // All of it is in the new one.
    expect(await filesIn(`people/${PROJECT}`)).toEqual([file])

    await put(SERVER, claude('abc-2.jsonl'), 'one\n')
    await symlink(own, at(claude('abc-2.jsonl'), PROJECT))
    await start(chain('claude', 'abc-2'))
    expect(await readFile(at(claude('abc-2.jsonl'), PROJECT), 'utf8')).toBe('one\n')
    expect(await readFile(own, 'utf8')).toBe('one\ntwo\n')
  })

  it('keeps one that went on further', async () => {
    await put(SERVER, file, 'one\n')
    const own = at(file, PROJECT)
    await mkdir(dirname(own), { recursive: true })
    await writeFile(own, 'one\ntwo\n')
    await start(chain('claude', 'abc-1'))
    await appendFile(own, 'three\n')
    expect(await readFile(at(file), 'utf8')).toBe('one\ntwo\nthree\n')
  })
})

describe('for someone else in the project', () => {
  const file = claude('abc-1.jsonl')
  const asBen = <T>(run: () => T): T =>
    runWithActiveRpcCaller({ kind: 'paired-device', deviceId: 'ben-laptop' }, run)

  beforeEach(() => {
    const directory = new TeamDirectory()
    const ben = {
      id: 'ben',
      email: 'ben@example.com',
      displayName: 'Ben',
      gitName: null,
      gitEmail: null,
      role: 'member' as const,
      status: 'active' as const,
      hasPassword: true,
      createdAt: 0,
      updatedAt: 0,
      lastSignInAt: null
    }
    const laptop = { deviceId: 'ben-laptop', userId: 'ben', label: null, linkedAt: 0 }
    directory.replace(
      [ben],
      [{ ...laptop, linkedBy: null, revokedAt: null }],
      [{ userId: 'ben', projectId: 'shared' }]
    )
    setActiveTeamDirectory(directory)
    setTeamSessionEnv(() => ({ ORCA_TEAM_ACCOUNT: String(BEN) }))
    setProjectChats({
      projectOf: () => 'shared',
      accountFor: async () => PROJECT,
      githubEnv: async () => ({})
    })
  })
  afterEach(() => {
    setActiveTeamDirectory(null)
    setTeamSessionEnv(null)
    setProjectChats(null)
  })

  it('has the conversation in its project before Codex forks it', async () => {
    await put(MIA, rollout(THREAD), thread())
    const record = { sessionId: 'chat', providerHandleChain: chain('codex', THREAD) }
    const env = await asBen(() => readyChatConversation(record, '/w/shared'))
    expect(env).toEqual({ ORCA_TEAM_ACCOUNT: String(PROJECT) })
    expect(await filesIn(`people/${PROJECT}`)).toEqual([rollout(THREAD)])
  })

  it("lets Ben fork Mia's chat, which Codex reads and copies in the project's home", async () => {
    const cwd = join(disk.home, 'work')
    await mkdir(cwd)
    const event = (type: string) => ({ type: 'event_msg', payload: { type, turn_id: 'turn-1' } })
    const said = { type: 'message', role: 'user', content: [{ type: 'input_text', text: 'Hi' }] }
    const turn = [event('task_started'), { type: 'response_item', payload: said }]
    const lines = [...turn, event('task_complete')].map((line) => `${JSON.stringify(line)}\n`)
    const saved = thread(cwd) + lines.join('')
    await put(MIA, rollout(THREAD), saved)
    const copy = PARENT.replace('0000', '2222')
    codex.run.mockImplementation(async (launch: { env: Record<string, string> }, body) => {
      const home = at('', Number(launch.env.ORCA_TEAM_ACCOUNT))
      return body({
        request: async (method: string) => {
          expect(await readFile(join(home, rollout(THREAD)), 'utf8')).toBe(saved)
          if (method === 'thread/fork') {
            // The server has no name for it yet.
            await writeFile(join(home, rollout(copy)), saved)
            disk.owners.set(disk.idOf(await lstat(join(home, rollout(copy)))), PROJECT)
          }
          return { thread: { id: method === 'thread/fork' ? copy : THREAD, historyMode: 'legacy' } }
        }
      })
    })
    const accountHome = { variable: 'CODEX_HOME', path: at('.codex') }
    const readFields = {
      sessionId: 'chat',
      provider: 'codex',
      providerHandleChain: chain('codex', THREAD),
      launchDirectory: cwd,
      location: { executionHostId: 'local', workspaceId: 'shared' },
      accountHome
    }
    // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: a copy reads only these fields of the record.
    const record = readFields as unknown as AgentSessionRecord
    const input = {
      record,
      checkpoint: { selectedItemId: 'any', settled: true, turnId: 'turn-1' },
      identity: {
        sessionId: 'chat',
        workspaceId: 'shared',
        hostId: 'local' as const,
        agent: 'codex' as const,
        providerHandle: null
      },
      providerSessionId: THREAD,
      accountHome
    }
    const invocation = {
      resolveCommand: () => ({ command: 'codex', prefixArgs: [] }),
      resolveLaunchArgs: () => [],
      resolveWorkspacePath: async () => cwd
    }
    expect(await asBen(() => copyCodexConversation(input, invocation))).toEqual({
      sessionId: copy,
      coverage: { unit: 'codex-turn', ids: ['turn-1'] }
    })
    expect(await ownerOf(rollout(copy))).toBe(PROJECT)
    expect(await filesIn(`people/${BEN}`)).toEqual([])
  })

  it('copies a chat for a terminal as it is now, and leaves the chat its own', async () => {
    await put(MIA, file, 'one\n')
    await start(chain('claude', 'abc-1'))
    const record = { sessionId: 'chat', providerHandleChain: chain('claude', 'abc-1') }
    await asBen(() => lendChatConversation(record, '/w/shared'))
    expect(await readFile(at(file, BEN), 'utf8')).toBe('one\n')
    // Ben's went on by itself and is longer now: it is not what the chat shows.
    await appendFile(at(file, BEN), "Ben's own words\n")
    await appendFile(at(file, PROJECT), 'two\n')
    await asBen(() => lendChatConversation(record, '/w/shared'))
    expect(await readFile(at(file, BEN), 'utf8')).toBe('one\ntwo\n')
    expect(await ownerOf(file)).toBe(PROJECT)
    // And once more: both times his own words stay.
    await appendFile(at(file, BEN), 'And more of them\n')
    await asBen(() => lendChatConversation(record, '/w/shared'))
    expect(await readFile(at(file, BEN), 'utf8')).toBe('one\ntwo\n')
    expect(await readFile(`${at(file, BEN)}.old`, 'utf8')).toContain("Ben's own words")
    expect(await readFile(`${at(file, BEN)}.old.2`, 'utf8')).toContain('And more of them')
  })

  it("copies of a person's own conversation only what the project was lent of it", async () => {
    const parent = rollout(PARENT, '22')
    await put(MIA, parent, thread())
    await put(MIA, rollout(THREAD), thread('/w/shared', PARENT))
    const record = { sessionId: 'chat', providerHandleChain: chain('codex', THREAD) }
    await asBen(() => lendChatConversation(record, '/w/shared'))
    await appendFile(at(parent, MIA), "Mia's later words\n")
    await rm(at('', BEN), { recursive: true })
    const again = [
      () => lendChatConversation(record, '/w/shared'),
      () => lendConversationFile('codex', at(rollout(THREAD)))
    ]
    for (const lend of again) {
      await asBen(lend)
      expect(await filesIn(`people/${BEN}`)).toEqual([parent, rollout(THREAD)])
      expect(await readFile(at(parent, BEN), 'utf8')).toBe(thread())
      await rm(at('', BEN), { recursive: true })
    }
    // A program of the project's put a way to hers in place of its copy.
    await rm(dirname(at(parent, PROJECT)), { recursive: true })
    await symlink(dirname(at(parent, MIA)), dirname(at(parent, PROJECT)))
    await expect(asBen(again[0])).rejects.toThrow('missing in its project')
    expect(await filesIn(`people/${BEN}`)).toEqual([])
  })

  it("copies from the history what is the project's, and nothing of another person's", async () => {
    await put(PROJECT, file)
    await put(MIA, claude('abc-2.jsonl'))
    await asBen(() => lendConversationFile('claude', at(file)))
    await asBen(() => lendConversationFile('claude', at(claude('abc-2.jsonl'))))
    expect(await filesIn(`people/${BEN}`)).toEqual([file])
  })

  describe('through the parts of Orca that use it', () => {
    const record = agentSessionRecordFixture({
      sessionId: 'chat',
      provider: 'claude',
      accountHome: agentSessionAccountHome(CLAUDE_STRUCTURED_AGENT, at('.claude')),
      providerHandleChain: chain('claude', 'abc-1')
    })
    const resolveWorkspacePath = async (): Promise<string> => '/w/shared'
    const store = {
      selectWritableRecord: () => ({ kind: 'writable' as const, record }),
      requireWritableRecord: () => record,
      pinLaunchDirectory: async () => record
    }

    /** What Ben's app asks for before it opens a terminal that goes on with a conversation. */
    async function openInTerminal(params: Record<string, unknown>): Promise<unknown> {
      // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: opening a conversation in a terminal reads only these.
      const runtime = {
        parts: {
          host: { getRuntimeId: () => 'server' },
          chatHost: { ensureStructuredAgentSessionHost: async () => {} },
          browser: noClientBrowserPages
        },
        prepareAiVaultSessionResume: async () => ({ useRealCodexHome: false })
      } as unknown as OrcaRuntimeService
      const rpc = new RpcDispatcher({ runtime, methods: AI_VAULT_METHODS })
      return rpc.dispatch(
        { id: '1', authToken: 't', method: 'aiVault.prepareSessionResume', params },
        { pairedDeviceId: 'ben-laptop', clientKind: 'runtime' }
      )
    }
    afterEach(() => setStructuredAgentSessionHost(null))

    it("gives Ben a copy when he goes on with Mia's chat in a terminal", async () => {
      await put(PROJECT, file)
      const host = { deps: { store, resolveWorkspacePath }, savedContent: async () => 'content' }
      // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: a copy for a terminal reads only these.
      setStructuredAgentSessionHost(host as unknown as StructuredAgentSessionHost)
      const { workspaceId } = record.location
      const opened = await openInTerminal({
        sourceChat: { sessionId: 'chat', workspaceId },
        fork: true
      })
      expect(opened).toMatchObject({ ok: true, result: { cliForkSource: { sessionId: 'abc-1' } } })
      expect(await filesIn(`people/${BEN}`)).toEqual([file])
    })

    it("gives him a copy from the history of what is the project's, and nothing of Mia's own", async () => {
      const mias = claude('abc-2.jsonl')
      await put(PROJECT, file)
      await put(MIA, mias)
      for (const filePath of [at(file), at(mias)]) {
        const opened = await openInTerminal({ agent: 'claude', filePath, codexHome: null })
        expect(opened).toMatchObject({ ok: true })
      }
      expect(await filesIn(`people/${BEN}`)).toEqual([file])
    })

    it("brings a chat's conversation to its project when its agent starts", async () => {
      await put(MIA, file)
      const launch = composeStructuredLaunch(
        CLAUDE_STRUCTURED_AGENT,
        {
          store,
          resolveWorkspacePath,
          resolveBaseEnvironment: async () => ({}),
          resolveAgentEnvironment: async () => ({})
        },
        async () => ({ launch: {}, env: {}, inheritedEnvToDelete: [] })
      )
      const { workspaceId, executionHostId } = record.location
      const identity = {
        sessionId: 'chat',
        workspaceId,
        hostId: executionHostId,
        agent: 'claude' as const,
        providerHandle: null
      }
      const { env } = await launch({ identity, spawnToken: 'spawn' })
      expect(env).toMatchObject({ ORCA_TEAM_ACCOUNT: String(PROJECT) })
      expect(await filesIn(`people/${PROJECT}`)).toEqual([file])
    })
  })
})
