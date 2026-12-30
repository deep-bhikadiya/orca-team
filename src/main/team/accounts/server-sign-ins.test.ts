// Orca Team: with separate accounts, what the server itself is signed in to stays with the server.
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { getDefaultSettings } from '../../../shared/orca-profiles/constants'
import { ClaudeAtRestCommandCatalog } from '../../claude/command-catalog/claude-at-rest-commands'
import { agentSessionRecordFixture } from '../../native-chat/testing/agent-session-record-test-fixture'
import { structuredAgentSettingGates } from '../../runtime/agent-session/launch/structured-agent-setting-gates'

const PLATFORM = Object.getOwnPropertyDescriptor(process, 'platform')!
beforeEach(() => {
  vi.stubEnv('ORCA_TEAM_ACCOUNTS', '')
  Object.defineProperty(process, 'platform', { ...PLATFORM, value: 'linux' })
})
afterEach(() => {
  Object.defineProperty(process, 'platform', PLATFORM)
  vi.unstubAllEnvs()
})

it("no helper suggests prompts under the server's own account", () => {
  const settings = {
    ...getDefaultSettings('/home/orca'),
    nativeChatPromptSuggestionsFallback: true
  }
  const suggests = () =>
    structuredAgentSettingGates(() => settings).sidecarPromptSuggestions?.isEnabled()
  expect(suggests()).toBe(true)
  vi.stubEnv('ORCA_TEAM_ACCOUNTS', '1')
  expect(suggests()).toBe(false)
})

it("the menu of a resting chat does not take the server's MCP servers to the project", async () => {
  const opensMenu = async (): Promise<boolean | undefined> => {
    let contacts: boolean | undefined
    const catalog = new ClaudeAtRestCommandCatalog({
      // Any folder that is there.
      resolveWorkspacePath: async () => process.cwd(),
      probe: async ({ mayContactMcpServers }) => {
        contacts = mayContactMcpServers?.()
        return []
      }
    })
    await catalog.settled(agentSessionRecordFixture({ sessionId: 'chat' }), 5_000, true)
    catalog.dispose()
    return contacts
  }
  expect(await opensMenu()).toBe(true)
  vi.stubEnv('ORCA_TEAM_ACCOUNTS', '1')
  expect(await opensMenu()).toBe(false)
})
