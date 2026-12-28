import { expect, it } from 'vitest'
import { DeepLinkState } from '../startup/deep-link-state'

const SERVER = {
  v: 2,
  endpoint: 'wss://team.example.com/runtime',
  deviceToken: 'made-up-device-token',
  publicKeyB64: Buffer.from('0123456789abcdef0123456789abcdef').toString('base64'),
  scope: 'runtime'
}
const codeOf = (offer: object): string => Buffer.from(JSON.stringify(offer)).toString('base64url')
const LINK = `orca://pair?code=${codeOf(SERVER)}`

it('takes only a complete link to a server, whatever else a web page sends', () => {
  const links = new DeepLinkState()
  const refused = [
    codeOf(SERVER),
    'orca://pair',
    'orca://pair?code=not-a-code',
    LINK.slice(0, -20),
    LINK.replace('orca://pair', 'orca://pairing'),
    LINK.replace('orca://pair', 'https://team.example.com/pair'),
    `${LINK}&code=${codeOf(SERVER)}`,
    `${LINK}#more`,
    ` ${LINK} --serve`,
    `orca://pair?code=${codeOf({ ...SERVER, scope: 'mobile' })}`,
    // Without a scope a link may name a relay, which the form would not show.
    `orca://pair?code=${codeOf({ ...SERVER, scope: undefined })}`,
    `orca://pair?code=${codeOf({ ...SERVER, endpoint: 'https://team.example.com' })}`,
    `orca://pair?code=${codeOf({ ...SERVER, deviceToken: 'x'.repeat(5000) })}`
  ]
  expect(refused.filter((value) => links.accepts(value))).toEqual([])
  expect(links.capture(['/opt/Orca/orca-ide', ...refused])).toBe(false)
  expect(links.consumePairingLink()).toBeNull()
})

it('keeps a link until the window asks for it, and gives it out once', () => {
  const links = new DeepLinkState()
  expect(links.accepts(LINK)).toBe(true)
  links.capture(['/opt/Orca/orca-ide', LINK])
  expect(links.consumePairingLink()).toBe(LINK)
  expect(links.consumePairingLink()).toBeNull()
})
