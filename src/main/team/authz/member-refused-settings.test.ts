// Members are refused more calls than their own app can know. These tests fail when Orca adds one, or a setting of
// the server, so that somebody decides what a member sees there before it turns up as an error for them.
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { SettingsUpdate } from '../../../shared/rpc-contract/client-ui/client-settings-params'
import {
  isRefusedToMembers,
  matchesName,
  REFUSED_CALLS,
  SERVER_SETTINGS
} from '../../../shared/team/member-refused-settings.test-support'
import { EVERY_METHOD, isAdminOnly, signMiaIn, signOut } from './team-method-census.test-support'

beforeEach(signMiaIn)
afterEach(signOut)

const refusedByTheServer = (): string[] => EVERY_METHOD.filter(isAdminOnly).map(({ name }) => name)
const ADVICE =
  'If Settings has a control for it, turn that off for members with TeamAdminOnly. Then name it in member-refused-settings.test-support.ts.'

describe('what the server refuses a member', () => {
  it('has a decision about every call on what the member sees instead', () => {
    const undecided = refusedByTheServer().filter((name) => !isRefusedToMembers(name))
    expect(undecided, ADVICE).toEqual([])
  })

  it('is what the walk through Settings takes for refused, and no more', () => {
    const allowed = EVERY_METHOD.filter((method) => !isAdminOnly(method)).map(({ name }) => name)
    expect(allowed.filter(isRefusedToMembers)).toEqual([])
    const refused = refusedByTheServer()
    const gone = Object.values(REFUSED_CALLS)
      .flat()
      .filter((name) => !refused.some((method) => matchesName(name, method)))
    expect(gone).toEqual([])
  })

  it('has a decision about every setting of the server', () => {
    const settings = Object.values(SERVER_SETTINGS).flat()
    expect(settings.toSorted()).toEqual(Object.keys(SettingsUpdate.unwrap().shape).toSorted())
  })
})
