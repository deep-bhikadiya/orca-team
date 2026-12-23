import { describe, expect, it } from 'vitest'
import { edgeAccessHeadersFor, parseEdgeAccessFile } from './edge-access-headers'

const entries = parseEdgeAccessFile(
  JSON.stringify({
    entries: [
      { host: 'Team.Example.com', clientId: 'id.access', clientSecret: 'secret' },
      { host: 'broken.example', clientId: 'id-only' }
    ]
  })
)

describe('team edge access headers', () => {
  it('sends the service token only to the configured host over wss or https', () => {
    expect(edgeAccessHeadersFor('wss://team.example.com', entries)).toEqual({
      'CF-Access-Client-Id': 'id.access',
      'CF-Access-Client-Secret': 'secret'
    })
    expect(edgeAccessHeadersFor('https://team.example.com:443/ws', entries)).not.toBeNull()
    expect(edgeAccessHeadersFor('ws://team.example.com', entries)).toBeNull()
    expect(edgeAccessHeadersFor('wss://team.example.com.evil.test', entries)).toBeNull()
    expect(edgeAccessHeadersFor('wss://evil.test/?h=team.example.com', entries)).toBeNull()
  })

  it('drops malformed entries and unreadable files', () => {
    expect(entries.map((entry) => entry.host)).toEqual(['team.example.com'])
    expect(parseEdgeAccessFile('not json')).toEqual([])
    expect(parseEdgeAccessFile('{"entries":{}}')).toEqual([])
  })
})
