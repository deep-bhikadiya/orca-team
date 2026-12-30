import { expect, it } from 'vitest'
import { parseTeamServerAddress } from './team-server-address'

const originsOf = (text: string): readonly string[] | string => {
  const parsed = parseTeamServerAddress(text)
  return parsed.ok ? parsed.origins : parsed.problem
}

it.each([
  ['team.example.com', ['https://team.example.com']],
  ['  Team.Example.com/team/sign-in?x=1 ', ['https://team.example.com']],
  // A password never crosses the internet in the clear, however the address was typed.
  ['http://team.example.com', ['https://team.example.com']],
  ['ws://team.example.com:6769/', ['https://team.example.com:6769']],
  ['http://203.0.113.7:6769', ['https://203.0.113.7:6769']],
  // Names that only look private.
  ['http://127.example.com', ['https://127.example.com']],
  ['http://10.0.0.1.example.com', ['https://10.0.0.1.example.com']],
  ['http://ts.net.example.com', ['https://ts.net.example.com']],
  ['wss://team.example.com:443', ['https://team.example.com']],
  ['192.168.1.20:6769', ['https://192.168.1.20:6769', 'http://192.168.1.20:6769']],
  ['http://192.168.1.20:6769', ['http://192.168.1.20:6769']],
  ['https://192.168.1.20:6769', ['https://192.168.1.20:6769']],
  ['mini.tail1234.ts.net:6769', expect.arrayContaining(['http://mini.tail1234.ts.net:6769'])],
  ['http://localhost:6769', ['http://localhost:6769']],
  ['http://[::1]:6769', ['http://[::1]:6769']]
])('%s is looked for at %j', (text, origins) => {
  expect(originsOf(text)).toEqual(origins)
})

it.each([
  ['   ', 'empty'],
  ['orca://pair?code=abc', 'access-link'],
  ['mia@example.com', 'invalid'],
  ['https://mia:secret@team.example.com', 'invalid'],
  ['ftp://team.example.com', 'invalid'],
  ['my team server', 'invalid']
])('%j is no address: %s', (text, problem) => {
  expect(originsOf(text)).toBe(problem)
})

it('reads the token of an invite link, and only from one', () => {
  expect(parseTeamServerAddress('https://team.example.com/team/join#invite=a%2Bb')).toEqual({
    ok: true,
    origins: ['https://team.example.com'],
    host: 'team.example.com',
    invite: 'a+b'
  })
  expect(parseTeamServerAddress('https://team.example.com/#invite=abc')).toMatchObject({
    invite: null
  })
})
