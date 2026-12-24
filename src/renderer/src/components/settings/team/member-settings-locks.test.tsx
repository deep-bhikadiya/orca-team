// @vitest-environment happy-dom
// Presses everything in the desktop app's Settings for a team server. It finds the controls by itself, so that one
// Orca adds, or one that lost its lock, shows up here and not as an error in front of a member.
import { beforeAll, describe, expect, it } from 'vitest'
import {
  REFUSED_CALLS,
  SERVER_SETTINGS
} from '../../../../../shared/team/member-refused-settings.test-support'
import {
  changedSettings,
  controlsOf,
  madeCalls,
  refusedPresses,
  walkSettings,
  type Walk
} from './team-settings-walk.test-support'

describe("the team server's settings in the desktop app", () => {
  let admin: Walk
  let member: Walk
  beforeAll(async () => {
    admin = await walkSettings('desktop', 'admin')
    member = await walkSettings('desktop', 'member')
  }, 180_000)

  it("are all within an admin's reach", () => {
    const { offInSettings: calls } = REFUSED_CALLS
    const { offInSettings: settings } = SERVER_SETTINGS
    expect(calls.filter((name) => !madeCalls(admin).has(name))).toEqual([])
    expect(settings.filter((name) => !changedSettings(admin).has(name))).toEqual([])
  })

  it('offer a member nothing that the server then refuses', () => {
    expect(refusedPresses(member)).toEqual([])
  })

  it('leave a member what only affects their own app', () => {
    const shortcuts = controlsOf(member, 'Keyboard shortcuts')
    expect(shortcuts.length).toBeGreaterThan(5)
    expect(shortcuts).toEqual(controlsOf(admin, 'Keyboard shortcuts'))
  })
})
