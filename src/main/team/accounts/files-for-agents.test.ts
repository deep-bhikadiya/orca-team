import {
  chmodSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  statSync,
  writeFileSync
} from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, relative } from 'node:path'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { setAppEnvironment } from '../../../shared/app-lifecycle/app-environment'
import { ownContextSnapshotRealPath } from '../../claude/structured/permissions/claude-attachment-read-access'
import { writeTerminalMcpLaunchFile } from '../../mcp-servers/terminal/terminal-mcp-launch-files'
import { getAgentSessionAttachmentStore } from '../../native-chat/agent-session-attachments/agent-session-attachment-store-registry'
import { writeContinuationContext } from '../../native-chat/agent-session-wire/recovery/structured-agent-session-continuation-context'
import { writeAgentSessionContextSnapshot } from '../../native-chat/conversation-context/agent-session-context-snapshots'
import { createNativeChatVisualsDelivery } from '../../native-chat/conversation-files/native-chat-visuals-delivery'
import { saveConvertedAgentImage } from '../../native-chat/image-conversion/converted-agent-image-save'
import {
  installAgentSessionAttachments,
  stopAgentSessionAttachments
} from '../../runtime/agent-session/installation/structured-agent-session-attachment-wiring'
import { RpcDispatcher } from '../../runtime/rpc/dispatcher'
import { noClientBrowserPages } from '../../runtime/rpc/testing/no-client-browser-pages.test-fixtures'
import { CLIPBOARD_METHODS } from '../../runtime/rpc/methods/clipboard/clipboard'
import { saveClipboardImageBufferAsTempFile } from '../../window/clipboard/clipboard-image-temp-file'
import type * as AccountLaunch from './account-launch'
import type { GIVEN_FILES } from './account-launch'

// The real rules, in a temporary folder that stands for /home/orca: that one can't be made here.
const disk = vi.hoisted(() => ({ home: '' }))
const here = vi.hoisted(() => (path: string) => path.replace(/^\/home\/orca/, disk.home))
vi.mock('./account-launch', async (original) => {
  const real = await original<typeof AccountLaunch>()
  return {
    ...real,
    chatFilesRoot: (own: string) => here(real.chatFilesRoot(own)),
    givenFiles: (kind: keyof typeof GIVEN_FILES, own: string) => {
      const given = real.givenFiles(kind, own)
      return { ...given, folder: here(given.folder) }
    }
  }
})

const platform = process.platform
const CHAT = '0a1b2c3d-4e5f-4a6b-8c7d-9e0f1a2b3c4d'
const png = Buffer.from('89504e470d0a1a0a0000000d49484452', 'hex')
const jpeg = Buffer.from('ffd8ffe000104a464946000101000001', 'hex')
const logger = { info: () => {}, warn: () => {}, error: () => {} }
let data: string

beforeEach(() => {
  disk.home = realpathSync(mkdtempSync(join(tmpdir(), 'orca-files-for-agents-')))
  data = join(disk.home, 'data')
  // The server's own places are closed to agents.
  for (const own of [data, join(data, 'temp')]) {
    mkdirSync(own, { mode: 0o700 })
  }
  setAppEnvironment({
    getPath: (name) => (name === 'temp' ? join(data, 'temp') : data),
    getAppPath: () => data,
    getVersion: () => '0.0.0',
    isPackaged: () => true,
    onWillQuit: () => {},
    exit: () => {},
    getAppMetrics: () => []
  })
  vi.stubEnv('ORCA_TEAM_ACCOUNTS', '1')
  Object.defineProperty(process, 'platform', { value: 'linux' })
})
afterEach(() => {
  Object.defineProperty(process, 'platform', { value: platform })
  vi.unstubAllEnvs()
  rmSync(disk.home, { recursive: true, force: true })
})

async function pasteIntoTerminal(): Promise<string> {
  // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: saving a paste reads nothing else.
  const runtime = {
    parts: { host: { getRuntimeId: () => 'server' }, browser: noClientBrowserPages }
  } as unknown as ConstructorParameters<typeof RpcDispatcher>[0]['runtime']
  const saved = await new RpcDispatcher({ runtime, methods: CLIPBOARD_METHODS }).dispatch({
    id: 'paste',
    authToken: 'token',
    method: 'clipboard.saveImageAsTempFile',
    params: { contentBase64: png.toString('base64') }
  })
  return saved.ok ? String(saved.result) : JSON.stringify(saved)
}

async function attach(): Promise<string> {
  const readFields = { stateDirectory: data, store: { getRecord: () => ({}) }, logger }
  // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: an upload reads only these fields.
  const deps = readFields as unknown as Parameters<typeof installAgentSessionAttachments>[0]
  installAgentSessionAttachments(deps)
  try {
    const store = getAgentSessionAttachmentStore()
    if (!store) {
      throw new Error('There is no place for attachments')
    }
    const from = { callerKey: 'mia', sessionId: CHAT }
    const upload = await store.startUpload({ ...from, name: 'notes.txt', byteLength: 2 })
    await store.appendBytes({ ...from, ...upload }, 0, Buffer.from('Hi'))
    return (await store.commitUpload({ ...from, ...upload })).path
  } finally {
    stopAgentSessionAttachments()
  }
}

const converted = (destination: 'paste-folder' | 'temp') =>
  saveConvertedAgentImage({ name: 'photo.heic', bytes: jpeg, destination })

type Writers = [what: string, save: () => Promise<string>][]
// By hand on purpose: a new kind of file for agents does not compile until its writers are tried here.
const GIVEN: Record<keyof typeof GIVEN_FILES, { folder: string; writers: Writers }> = {
  attachments: {
    folder: 'people/.chats/agent-session-attachments',
    writers: [['a file attached to a chat', attach]]
  },
  drafts: {
    folder: 'people/.chats/drafts',
    writers: [
      [
        'an image pasted into a chat that is not sent yet',
        () => saveClipboardImageBufferAsTempFile(png, { forNativeChatDraft: true })
      ],
      ['a converted photo in a chat', () => converted('paste-folder')]
    ]
  },
  pastes: {
    folder: 'people/.chats/pastes',
    writers: [
      ['an image pasted into a terminal', pasteIntoTerminal],
      [
        'a file picked on a phone',
        () => saveClipboardImageBufferAsTempFile(png, { fileName: 'plan.png' })
      ],
      ['a converted photo for a terminal', () => converted('temp')]
    ]
  },
  handoffs: {
    folder: 'people/.chats/handoffs',
    writers: [
      [
        'a conversation handed to another agent',
        () => writeAgentSessionContextSnapshot(data, CHAT, 'Hi')
      ]
    ]
  },
  launches: {
    folder: 'people/.chats/launches',
    writers: [
      ["the MCP servers of a terminal's agent", () => writeTerminalMcpLaunchFile('claude', '{}')]
    ]
  }
}
const cases = Object.values(GIVEN).flatMap(({ folder, writers }) =>
  writers.map(([what, save]) => ({ what, save, folder }))
)

it.skipIf(platform === 'win32').each(cases)(
  "saves $what where the agent's account can open it",
  async ({ save, folder }) => {
    // The server makes these when it starts. Agents may pass through them, but not list them.
    for (const given of Object.values(GIVEN)) {
      mkdirSync(join(disk.home, given.folder), { recursive: true })
      chmodSync(join(disk.home, given.folder), 0o711)
    }
    const saved = await save()
    const from = join(disk.home, folder)
    const way = relative(from, saved).split('/')
    expect(way).not.toContain('..')
    expect(statSync(saved).mode & 0o004).toBe(0o004)
    const between = way.slice(1).map((_, at) => join(from, ...way.slice(0, at + 1)))
    expect(between.filter((above) => (statSync(above).mode & 0o001) === 0)).toEqual([])
  }
)

it.skipIf(platform === 'win32')(
  'lets the next agent read the conversation handed to it without asking',
  async () => {
    const folder = join(disk.home, GIVEN.handoffs.folder)
    mkdirSync(folder, { recursive: true })
    chmodSync(folder, 0o711)
    const saved = await writeAgentSessionContextSnapshot(data, CHAT, 'Hi')
    expect(await ownContextSnapshotRealPath(saved, saved)).toBe(saved)
    expect(await ownContextSnapshotRealPath(saved, join(data, 'secret'))).toBeNull()
    // Without separate accounts the folder has to be closed to everyone else, as Orca wants it.
    vi.stubEnv('ORCA_TEAM_ACCOUNTS', '')
    expect(await ownContextSnapshotRealPath(saved, saved)).toBeNull()
  }
)

it.skipIf(platform === 'win32')(
  'hands a conversation over in full when it holds a long tool output',
  async () => {
    const folder = join(disk.home, GIVEN.handoffs.folder)
    mkdirSync(folder, { recursive: true })
    chmodSync(folder, 0o711)
    const long = 'built\n'.repeat(20_000)
    const output = { head: 'built', byteLength: long.length, truncated: false, digest: 'x' }
    const call = { itemId: 'build', revision: 1, field: 'output' as const }
    // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: a journal with this one tool call.
    const context = {
      cursor: { epoch: 'e', sequence: 1 },
      items: [
        {
          itemId: 'build',
          revision: 1,
          status: 'completed',
          body: { kind: 'tool-call', name: 'Bash', input: '{}', output, state: 'completed' }
        }
      ],
      submissions: [],
      continued: [{ ...call, index: 0, bytes: long.length }],
      truncated: false
    } as unknown as Parameters<typeof writeContinuationContext>[0]['context']
    const handed = await writeContinuationContext({
      context,
      journal: {
        stateDirectory: data,
        reads: {
          continuationExcerpts: async () => {
            throw new Error('Every excerpt is there already.')
          },
          continuationSpill: async ({ path }) => {
            writeFileSync(path, long)
            return long.length
          }
        }
      },
      sessionId: CHAT,
      wslDistro: null
    })
    const file = 'transcriptPath' in handed ? handed.transcriptPath : undefined
    expect(readFileSync(String(file), 'utf8')).toContain(long.trimEnd())
    // What is written on the way there stays closed to agents.
    expect(statSync(join(folder, 'spills')).mode & 0o077).toBe(0)
  }
)

it.skipIf(platform === 'win32')(
  "keeps a chat's scratch folder out of the server's own data",
  async () => {
    const prepare = createNativeChatVisualsDelivery({
      stateDirectory: data,
      logger,
      resolveSkill: async () => ({ skillsRoot: '/skills', pluginDir: '/plugin' })
    })
    const folder = (await prepare(CHAT))?.folder
    expect(dirname(String(folder))).toBe(join(disk.home, 'people/.chats/chat-scratch'))
  }
)
