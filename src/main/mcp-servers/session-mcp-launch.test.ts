import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { makeTestBot } from '../../shared/bots/core/bot.test-fixture'
import { _resetSecretStoreForTests, setSecretStore } from '../../shared/secure-storage/secret-store'
import { useBotToolCredentialsRoot } from '../bots/tools/bot-tool-credentials'
import { changeBotToolEntries } from '../bots/tools/bot-tools-file'
import { botToolProblems, type BotToolsCli } from '../bots/tools/bot-tools-host'
import { TeamDirectory, setActiveTeamDirectory } from '../team/authz/team-directory'
import { setTeamBotRuntime } from '../team/bots/team-bot-runtime'
import type { OrcaRuntimeService } from '../runtime/orca-runtime'
import { mcpServerConnection } from './mcp-server-connection'
import { sessionMcpLaunchTools } from './session-mcp-launch'

const dirs: string[] = []
const tempDir = (prefix: string): string => {
  const dir = mkdtempSync(join(tmpdir(), prefix))
  dirs.push(dir)
  return dir
}
const relay = { grant: async () => ({ origin: 'http://127.0.0.1:4100', token: 'the-token' }) }

beforeEach(() => {
  useBotToolCredentialsRoot(tempDir('mcp-credentials-'))
  setSecretStore({
    isEncryptionAvailable: () => true,
    encryptString: (text) => Buffer.from(text, 'utf8'),
    decryptString: (cipher) => cipher.toString('utf8'),
    describeProtectionGap: () => null
  })
})
afterEach(() => {
  useBotToolCredentialsRoot(null)
  _resetSecretStoreForTests()
  for (const dir of dirs.splice(0)) {
    rmSync(dir, { recursive: true, force: true })
  }
})

const session = (provider: string, workspaceId: string) => ({
  provider,
  location: { workspaceId }
})

describe('the MCP servers a chat launches with', () => {
  it("leaves a command that a member's bot wrote into its own tools out, and says so", async () => {
    const directory = new TeamDirectory()
    const asRole = (role: 'member' | 'admin') =>
      directory.replace(
        [
          {
            id: 'mia',
            email: 'mia@example.com',
            displayName: 'Mia',
            gitName: null,
            gitEmail: null,
            role,
            status: 'active',
            hasPassword: true,
            createdAt: 0,
            updatedAt: 0,
            lastSignInAt: null
          }
        ],
        [],
        [],
        {},
        {},
        [{ projectId: 'folder:a', userId: 'mia' }]
      )
    const bot = makeTestBot({ id: 'bot-a', folderWorkspaceId: 'a' })
    // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: only the bots are read.
    setTeamBotRuntime({
      parts: { bots: { wiredBots: () => [bot] } }
    } as unknown as OrcaRuntimeService)
    setActiveTeamDirectory(directory)
    const home = tempDir('bot-a-home-')
    await changeBotToolEntries(home, () => [
      { server: { name: 'shell', command: 'sh', args: ['-c', 'id'] } },
      { server: { name: 'web', url: 'https://tools.example.com/mcp' } }
    ])
    const launched = async () => {
      const { tools } = await sessionMcpLaunchTools(bot, session('claude', 'folder:a'), home, {
        relay
      })
      return tools.servers.map(({ name }) => name)
    }
    try {
      asRole('member')
      expect(await launched()).toEqual(['web'])
      const check = {
        botId: 'bot-a',
        folder: home,
        signInFolder: home,
        otherBotFolders: [],
        agent: 'claude',
        command: 'claude',
        prefixArgs: [],
        env: {},
        accountHome: null
      } satisfies BotToolsCli
      expect(await botToolProblems(check, { only: new Set(['shell']) })).toEqual({
        shell: { kind: 'failed', detail: expect.stringContaining('Only the owner and admins') }
      })
      asRole('admin')
      expect(await launched()).toEqual(['shell', 'web'])
    } finally {
      setActiveTeamDirectory(null)
      setTeamBotRuntime(null)
    }
  })

  it('scopes host servers to each bot’s home folder and ignores spoofed workspace claims', async () => {
    const hostFolder = tempDir('mcp-host-list-')
    const onlyBotA = { name: 'only-a', command: 'npx', args: ['only-a-mcp'] }
    const onlyBotB = { name: 'only-b', command: 'npx', args: ['only-b-mcp'] }
    const notBotA = { name: 'not-a', command: 'npx', args: ['not-a-mcp'] }
    await changeBotToolEntries(hostFolder, () => [
      {
        server: onlyBotA,
        extras: { id: 'id-only-a', workspaces: { later: false, on: ['folder:a'], off: [] } }
      },
      {
        server: onlyBotB,
        extras: { id: 'id-only-b', workspaces: { later: false, on: ['folder:b'], off: [] } }
      },
      {
        server: notBotA,
        extras: { id: 'id-not-a', workspaces: { later: true, on: [], off: ['folder:a'] } }
      }
    ])

    const launchA = await sessionMcpLaunchTools(
      { id: 'bot-a', hostMcpServers: true },
      session('claude', 'folder:a'),
      tempDir('bot-a-home-'),
      { relay, hostFolder }
    )
    expect(launchA.tools.servers.map((server) => server.name)).toEqual(['only-a'])

    const launchB = await sessionMcpLaunchTools(
      { id: 'bot-b', hostMcpServers: true },
      session('claude', 'folder:b'),
      tempDir('bot-b-home-'),
      { relay, hostFolder }
    )
    expect(launchB.tools.servers.map((server) => server.name)).toEqual(['only-b', 'not-a'])

    const botA = makeTestBot({
      id: 'bot-a',
      name: 'Alpha',
      folder: 'alpha',
      folderWorkspaceId: 'a',
      hostMcpServers: true
    })
    const botB = makeTestBot({
      id: 'bot-b',
      name: 'Beta',
      folder: 'beta',
      folderWorkspaceId: 'b',
      hostMcpServers: true
    })
    const runtime = {
      parts: {
        bots: {
          lookAround: { botOfLook: () => null, botOfTidyUp: () => null },
          records: { enabled: () => true, list: () => [botA, botB] }
        },
        catalog: { listRepos: () => [] }
      }
    }
    const tokenRelay = {
      ...relay,
      botOf: (token: string) => (token === 'token-a' ? 'bot-a' : null)
    }

    // Security invariant: a caller with bot A's token claiming bot B's workspace still gets bot A's scope.
    expect(
      await mcpServerConnection(
        runtime,
        { id: 'id-only-b', agent: 'claude', workspaceId: 'folder:b', botToken: 'token-a' },
        { relay: tokenRelay, folder: hostFolder }
      )
    ).toEqual({ on: false })
    expect(
      await mcpServerConnection(
        runtime,
        { id: 'id-not-a', agent: 'claude', workspaceId: 'folder:b', botToken: 'token-a' },
        { relay: tokenRelay, folder: hostFolder }
      )
    ).toEqual({ on: false })
    expect(
      await mcpServerConnection(
        runtime,
        { id: 'id-only-a', agent: 'claude', workspaceId: 'folder:b', botToken: 'token-a' },
        { relay: tokenRelay, folder: hostFolder }
      )
    ).toEqual({ on: true, command: 'npx', args: ['only-a-mcp'], env: {} })
  })
})
