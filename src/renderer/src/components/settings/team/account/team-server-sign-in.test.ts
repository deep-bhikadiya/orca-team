import { expect, it } from 'vitest'
import { publicRuntimeEnvironment } from '@/runtime/rpc/testing/paired-runtime-environment-test-fixture'
import { teamSignInPage } from './team-server-sign-in'

// The system browser opens this address, so nothing but a web page may come out of a saved server.
it.each([
  ['wss://team.example.com', 'https://team.example.com/team/sign-in?for=app'],
  ['ws://192.0.2.12:6768/runtime?x=1#y', 'http://192.0.2.12:6768/team/sign-in?for=app'],
  ['wss://mia:secret@team.example.com', 'https://team.example.com/team/sign-in?for=app'],
  ['orca-relay:abc', null],
  ['file:///etc/passwd', null],
  ['javascript:alert(1)', null],
  ['team.example.com', null]
])('the sign-in page of a server saved as %s', (endpoint, page) => {
  const server = publicRuntimeEnvironment({
    id: 'team',
    endpoints: [
      { id: 'other', kind: 'websocket', label: 'Web', endpoint: 'wss://other.example.com' },
      { id: 'ws-1', kind: 'websocket', label: 'Web', endpoint }
    ]
  })
  expect(teamSignInPage(server)).toBe(page)
})
