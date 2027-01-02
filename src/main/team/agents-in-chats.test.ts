import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  decideAgentLaunchMode,
  downgradeAgentLaunchModeForHost,
  readAgentLaunchModeSettings
} from '../agent-launch/agent-launch-mode'
import {
  automationOpensChat,
  refuseAgentInNewWorkspace,
  refuseAgentInTerminal
} from './agents-in-chats'

beforeEach(() => vi.stubEnv('ORCA_TEAM_MODE', '1'))
afterEach(() => vi.unstubAllEnvs())

const REFUSED = /agents run in chats, not in terminals/

describe('a terminal that Orca opens on a team server', () => {
  it.each([
    { command: 'claude' },
    { command: "codex --model x 'fix it'" },
    { command: 'claude -p hello' },
    { command: './my-agent', launchAgent: 'claude' },
    { command: 'bash setup.sh', env: { ORCA_SEQUENCED_STARTUP_COMMAND: 'claude' } }
  ])('starts no agent: $command', (start) => {
    expect(() => refuseAgentInTerminal(start)).toThrow(REFUSED)
    expect(() => refuseAgentInNewWorkspace({ startup: start })).toThrow(REFUSED)
  })

  it('still runs everything else, also where an agent ran before', () => {
    const commands = ['npm run dev', 'goose up', 'copilot svc deploy', 'acli jira workitem list']
    for (const start of [
      {},
      { launchAgent: 'claude' },
      ...commands.map((command) => ({ command }))
    ]) {
      expect(() => refuseAgentInTerminal(start)).not.toThrow()
    }
    expect(() => refuseAgentInNewWorkspace({ startupDraft: ' ' })).not.toThrow()
  })

  it('may start an agent on any other server', () => {
    vi.stubEnv('ORCA_TEAM_MODE', '')
    expect(() => refuseAgentInTerminal({ command: 'claude' })).not.toThrow()
    expect(() => refuseAgentInNewWorkspace({ startupAgent: 'claude' })).not.toThrow()
    expect(automationOpensChat({ surface: 'terminal' })).toBe(false)
  })
})

describe('starting an agent on a team server', () => {
  const settings = { agentDefaultSurface: 'terminal' as const }

  it('opens a chat, whatever the settings, the phone or the caller say', () => {
    for (const surface of ['terminal', undefined] as const) {
      expect(
        decideAgentLaunchMode({ placement: { agent: 'claude' }, settings, surface }).mode
      ).toBe('structured')
    }
    expect(
      readAgentLaunchModeSettings(
        { requireStore: () => ({ getSettings: () => settings }) },
        { agent: 'claude', nativeChatDefault: false }
      )
    ).toEqual({ agentDefaultSurface: 'chat' })
    expect(automationOpensChat({ surface: 'terminal' })).toBe(true)
  })

  it('refuses instead of falling back to a terminal', () => {
    expect(() =>
      decideAgentLaunchMode({ placement: { agent: 'claude' }, settings, terminalOnly: true })
    ).toThrow(REFUSED)
    expect(() => decideAgentLaunchMode({ placement: { agent: 'aider' }, settings })).toThrow(
      REFUSED
    )
    const chat = decideAgentLaunchMode({ placement: { agent: 'claude' }, settings })
    expect(() => downgradeAgentLaunchModeForHost(chat, null)).toThrow(REFUSED)
  })
})
