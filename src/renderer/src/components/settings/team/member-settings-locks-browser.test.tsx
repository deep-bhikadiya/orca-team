// @vitest-environment happy-dom
// The same walk as in member-settings-locks.test.tsx, for a browser: there "this device" means its server for some
// settings, while the browser keeps the others for itself.
import { beforeAll, describe, expect, it } from 'vitest'
import {
  changedSettings,
  controlsOf,
  madeCalls,
  refusedPresses,
  walkSettings,
  type Walk
} from './team-settings-walk.test-support'

const SETTINGS_ON_THE_SERVER = [
  'automaticAccountSwitching',
  'minimaxEndpoint',
  'nativeChatAutoContinueAfterUsageLimit',
  'nestWorkspaces',
  'workspaceDir',
  'worktreeVisibilityDefaults'
]
const CALLS_TO_THE_SERVER = [
  'accounts.hostSignInStart',
  'accounts.selectCodex',
  'jira.disconnect',
  'linear.connect',
  'mcpServers.move',
  'settings.mutateAgentLaunch',
  'settings.updateTerminalQuickCommands',
  'terminalDaemon.setLimit'
]

describe("the team server's settings in a browser", () => {
  let admin: Walk
  let member: Walk
  beforeAll(async () => {
    admin = await walkSettings('browser', 'admin')
    member = await walkSettings('browser', 'member')
  }, 180_000)

  it("are all within an admin's reach", () => {
    expect(CALLS_TO_THE_SERVER.filter((name) => !madeCalls(admin).has(name))).toEqual([])
    expect(SETTINGS_ON_THE_SERVER.filter((name) => !changedSettings(admin).has(name))).toEqual([])
  })

  it('offer a member nothing that the server then refuses', () => {
    expect(refusedPresses(member)).toEqual([])
  })

  it('leave a member what only affects their own browser', () => {
    for (const page of ['Appearance', 'Keyboard shortcuts']) {
      expect(controlsOf(member, page).length).toBeGreaterThan(5)
      expect(controlsOf(member, page)).toEqual(controlsOf(admin, page))
    }
  })
})
