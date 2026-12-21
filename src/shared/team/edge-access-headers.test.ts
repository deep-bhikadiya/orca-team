import { describe, expect, it } from 'vitest'
import { edgeAccessHeadersFor, parseEdgeAccessFile } from './edge-access-headers'

const entries = parseEdgeAccessFile(
  JSON.stringify({
    entries: [
      { host: 'Code.Sedani.Digital', clientId: 'id.access', clientSecret: 'secret' },
      { host: 'broken.example', clientId: 'id-only' }
    ]
  })
)

describe('team edge access headers', () => {
  it('sends the service token only to the configured host over wss or https', () => {
    expect(edgeAccessHeadersFor('wss://code.sedani.digital', entries)).toEqual({
      'CF-Access-Client-Id': 'id.access',
      'CF-Access-Client-Secret': 'secret'
    })
    expect(edgeAccessHeadersFor('https://code.sedani.digital:443/ws', entries)).not.toBeNull()
    expect(edgeAccessHeadersFor('ws://code.sedani.digital', entries)).toBeNull()
    expect(edgeAccessHeadersFor('wss://code.sedani.digital.evil.test', entries)).toBeNull()
    expect(edgeAccessHeadersFor('wss://evil.test/?h=code.sedani.digital', entries)).toBeNull()
  })

  it('drops malformed entries and unreadable files', () => {
    expect(entries.map((entry) => entry.host)).toEqual(['code.sedani.digital'])
    expect(parseEdgeAccessFile('not json')).toEqual([])
    expect(parseEdgeAccessFile('{"entries":{}}')).toEqual([])
  })
})
