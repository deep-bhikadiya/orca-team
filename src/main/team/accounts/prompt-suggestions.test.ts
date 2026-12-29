import { afterEach, expect, it, vi } from 'vitest'
import { getDefaultSettings } from '../../../shared/orca-profiles/constants'
import { structuredAgentSettingGates } from '../../runtime/agent-session/launch/structured-agent-setting-gates'

const PLATFORM = Object.getOwnPropertyDescriptor(process, 'platform')!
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
  Object.defineProperty(process, 'platform', { ...PLATFORM, value: 'linux' })
  expect(suggests()).toBe(true)
  vi.stubEnv('ORCA_TEAM_ACCOUNTS', '1')
  expect(suggests()).toBe(false)
})
