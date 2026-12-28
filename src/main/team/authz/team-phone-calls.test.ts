// A member's phone may do no more than their computer. Orca decides about phones in code of its own, so an update
// could give phones a way past the team's rules that no test with a computer would notice.
import { afterEach, beforeEach, expect, it } from 'vitest'
import { denyRpcMethodForCaller } from '../../runtime/rpc/callers/rpc-caller-scope'
import { MOBILE_RPC_METHOD_ALLOWLIST } from '../../runtime/rpc/server/runtime-rpc-mobile-method-allowlist'
import {
  EVERY_METHOD,
  MIAS_PHONE,
  isAdminOnly,
  miasOwnCall,
  signMiaIn,
  signOut,
  uncheckedFields,
  type AnyMethod
} from './team-method-census.test-support'

beforeEach(signMiaIn)
afterEach(signOut)

const PHONE_CALLS = EVERY_METHOD.filter(({ name }) => MOBILE_RPC_METHOD_ALLOWLIST.has(name))
const isRefusedToPhone = ({ name, permission, share }: AnyMethod): boolean =>
  denyRpcMethodForCaller(MIAS_PHONE, name, permission, share) !== null

it("lets a member's phone make only the calls their computer may, and those a phone needs for itself", () => {
  expect(PHONE_CALLS.length).toBeGreaterThan(500)
  const onlyOnPhones = PHONE_CALLS.filter((call) => isAdminOnly(call) && !isRefusedToPhone(call))
  expect(onlyOnPhones.map(({ name }) => name).toSorted()).toEqual([
    'notifications.registerPush',
    'notifications.testPush',
    'notifications.unregisterPush',
    'pairing.getDirectEndpoints',
    'pairing.getEndpoints',
    'pairing.provisionRelay'
  ])
})

it(
  "stops a member's phone at everything of colleagues that would stop their computer",
  async () => {
    const differs: string[] = []
    for (const call of PHONE_CALLS.filter((one) => !isRefusedToPhone(one))) {
      const own = (await miasOwnCall(call)) ?? {}
      const [computer, phone] = [
        await uncheckedFields(call, own),
        await uncheckedFields(call, own, MIAS_PHONE)
      ]
      differs.push(
        ...phone
          .filter((field) => !computer.includes(field))
          .map((field) => `${call.name}: ${field}`)
      )
    }
    expect(differs).toEqual([])
  },
  /* It makes every call a phone has, many times. */ 60_000
)
