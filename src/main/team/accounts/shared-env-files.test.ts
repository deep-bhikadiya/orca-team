import { spawnSync } from 'node:child_process'
import { chmod, mkdir, mkdtemp, realpath, rm, stat, symlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { afterEach, expect, it, vi } from 'vitest'
import type { StructuredAgentSessionHost } from '../../native-chat/agent-session-wire/host/structured-agent-session-host'
import { setStructuredAgentSessionHost } from '../../native-chat/agent-session-wire/host/structured-agent-session-registry'
import { readyTeamFolder, setReadyFolder } from './ready-folder'
import { noteChatFolder, openEnvFiles, readyProjectFolders } from './shared-env-files'

afterEach(() => {
  setStructuredAgentSessionHost(null)
  setReadyFolder(null)
})

it.skipIf(process.platform === 'win32')(
  'opens private .env files as far as their owner may use them, and leaves everything else as it is',
  async () => {
    const root = await realpath(await mkdtemp(join(tmpdir(), 'orca-env-files-')))
    const app = join(root, 'app')
    const files = {
      '.env': [0o600, 0o666],
      'packages/web/.env.local': [0o600, 0o666],
      '.env.group': [0o640, 0o666],
      '.env.fixed': [0o400, 0o444],
      'server.key': [0o600, 0o600],
      'my.env': [0o600, 0o600],
      '.env.d/token': [0o600, 0o600],
      'node_modules/tool/.env': [0o600, 0o600],
      '.git/.env': [0o600, 0o600],
      '../outside': [0o600, 0o600]
    }
    for (const [name, [before = 0]] of Object.entries(files)) {
      await mkdir(dirname(join(app, name)), { recursive: true })
      await writeFile(join(app, name), 'A=1')
      await chmod(join(app, name), before)
    }
    await symlink(join(root, 'outside'), join(app, '.env.link'))
    await chmod(join(app, '.env.d'), 0o700)

    await openEnvFiles(app, 30_001, async (_as, [account, , file = '', ...args]) => {
      expect(account).toBe('30001')
      const { status, stdout, stderr } = spawnSync(file, args, { encoding: 'utf8' })
      expect({ status, stderr }).toEqual({ status: 0, stderr: '' })
      return stdout
    })
    const mode = async (name: string) => (await stat(join(app, name))).mode & 0o777
    for (const [name, [, after]] of Object.entries(files)) {
      expect(await mode(name), name).toBe(after)
    }
    expect(await mode('.env.d')).toBe(0o700)
    await rm(root, { recursive: true, force: true })
  }
)

it('looks again for whoever asks during a look, once for all of them', async () => {
  const looks: PromiseWithResolvers<string>[] = []
  const run = vi.fn(() => {
    const look = Promise.withResolvers<string>()
    looks.push(look)
    return look.promise
  })
  const ask = () => openEnvFiles('/workspaces/app', 30_001, run)
  const first = ask()
  await vi.waitFor(() => expect(run).toHaveBeenCalledTimes(1))
  const later = vi.fn()
  const others = Promise.all([ask(), ask()]).then(later)
  looks[0]?.resolve('')
  await first
  await vi.waitFor(() => expect(run).toHaveBeenCalledTimes(2))
  expect(later).not.toHaveBeenCalled()
  looks[1]?.resolve('')
  await others

  // One that fails is said in the log, and doesn't keep the next from looking.
  const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
  const failing = ask()
  await vi.waitFor(() => expect(run).toHaveBeenCalledTimes(3))
  looks[2]?.reject(new Error('no such account'))
  await failing
  expect(warn).toHaveBeenCalledTimes(1)
  warn.mockRestore()
  const last = ask()
  await vi.waitFor(() => expect(run).toHaveBeenCalledTimes(4))
  looks[3]?.resolve('')
  await last
})

type Subscriber = Parameters<StructuredAgentSessionHost['subscribeTurnCompletions']>[0]

function host() {
  const heard: { subscriber?: Subscriber } = {}
  const subscribeTurnCompletions = (subscriber: Subscriber) => {
    heard.subscriber = subscriber
    return () => delete heard.subscriber
  }
  // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: nothing here uses more of a host.
  setStructuredAgentSessionHost({
    subscribeTurnCompletions
  } as Partial<StructuredAgentSessionHost> as StructuredAgentSessionHost)
  return heard
}

/** Every folder that is looked through, with the account that does it. */
function server() {
  const looked: string[] = []
  const readyFolder = vi.fn(async () => {})
  const stop = readyProjectFolders(
    {
      folders: {
        openAround: async (folder) =>
          folder.startsWith('/workspaces/app')
            ? { path: '/workspaces/app', project: 'p1' }
            : undefined
      },
      accountOfProject: () => 30_001,
      readyFolder
    },
    async (_as, args) => {
      looked.push(`${args[0]} ${args.at(-1)}`)
      return ''
    }
  )
  return { looked, readyFolder, stop }
}

it('looks through a project before something starts in it, once its folder is ready', async () => {
  const { looked, readyFolder } = server()
  readyFolder.mockImplementationOnce(async () => expect(looked).toEqual([]))
  await readyTeamFolder('/workspaces/app/web', 30_001)
  expect(readyFolder.mock.calls).toEqual([['/workspaces/app/web', 30_001]])
  expect(looked).toEqual(['30001 /workspaces/app'])
  await readyTeamFolder('/home/orca')
  expect(looked).toHaveLength(1)
})

it("looks through a chat's folder each time its agent stops, also after the chat host was replaced", async () => {
  const { looked, stop } = server()
  const old = host()
  const now = host()
  expect(old.subscriber).toBeUndefined()
  const observed = (chat: string, ...running: boolean[]) =>
    running.forEach((isRunning) => now.subscriber?.onObserved?.(chat, isRunning))
  noteChatFolder('chat', '/workspaces/app/web')
  observed('chat', false, true)
  observed('unknown', true, false)
  await new Promise(setImmediate)
  expect(looked).toEqual([])
  observed('chat', false, false)
  await vi.waitFor(() => expect(looked).toEqual(['30001 /workspaces/app']))
  observed('chat', true)
  now.subscriber?.onClosed?.('chat')
  await vi.waitFor(() => expect(looked).toHaveLength(2))
  stop()
  expect(now.subscriber).toBeUndefined()
})
