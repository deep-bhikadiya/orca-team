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
import { claudeProjectBuckets } from '../../ai-vault/scanners/claude/claude-project-dir-encoding'
import { handOverChatConversation } from './chat-conversation'
import { ChatMoves, setChatMoves } from './chat-moves'

// Real files and the real shell script. Only who owns a file is pretended: that needs a container.
const disk = vi.hoisted(() => ({
  home: `${process.env.TMPDIR ?? '/tmp'}/chat-conversation-${process.pid}`,
  owners: new Map<number, number>()
}))
vi.mock('node:fs/promises', async (original) => {
  const fs = await original<typeof FilePromises>()
  const pretended = async (path: PathLike) => {
    const stat = await fs.lstat(path)
    stat.uid = disk.owners.get(stat.ino) ?? stat.uid
    return stat
  }
  return { ...fs, lstat: pretended }
})
vi.mock('./account-launch', async (original) => ({
  ...(await original<typeof AccountLaunch>()),
  SERVER_HOME: disk.home,
  personHome: (uid: number) => `${disk.home}/people/${uid}`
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
        const { ino } = await lstat(join(disk.home, `people/${uid}`, path))
        disk.owners.set(ino, disk.owners.get(ino) ?? Number(uid))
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
  disk.owners.set((await lstat(at(file))).ino, owner)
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
    expect(await readFile(`${own}.old`, 'utf8')).toBe('one\n')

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
