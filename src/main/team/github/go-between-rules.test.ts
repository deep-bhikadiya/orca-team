import { describe, expect, it } from 'vitest'
import { changesLargeFiles, decide, explainRefusal, readGitRequest } from './go-between-rules'

const at = (path: string): string => `http://github.com/example/app${path}`

describe('what Git may ask GitHub for', () => {
  it.each([
    ['GET', '.git/info/refs?service=git-upload-pack', false],
    ['GET', '/info/refs?service=git-receive-pack&extra=1', true],
    ['POST', '.git/git-upload-pack', false],
    ['POST', '.git/git-receive-pack', true],
    ['POST', '.git/info/lfs/objects/batch', 'in-body'],
    ['GET', '.git/info/lfs/locks?path=a', false],
    ['POST', '.git/info/lfs/locks/verify', true],
    ['POST', '.git/info/lfs/locks/12/unlock', true]
  ])('%s %s', (method, path, writes) => {
    const asked = readGitRequest(method, at(path))
    expect(asked).toMatchObject({ repository: 'example/app', writes })
    expect('target' in asked && asked.target).toBe(
      `/example/app.git${path.replace('.git', '').replace('&extra=1', '')}`
    )
  })

  it.each([
    ['GET', at('')],
    ['GET', at('/settings')],
    ['GET', at('.git/info/refs')],
    ['GET', at('.git/info/refs?service=git-upload-archive')],
    ['GET', at('.git/git-upload-pack')],
    ['DELETE', at('.git/info/lfs/locks')],
    ['POST', at('.git/info/lfs/locks/%2e%2e%2fx/unlock')],
    ['POST', 'http://github.com/example/..%2fother/git-receive-pack'],
    ['GET', 'http://api.github.com/example/app/info/refs?service=git-upload-pack'],
    ['GET', 'http://github.com:81/example/app/info/refs?service=git-upload-pack'],
    ['GET', '/example/app/info/refs?service=git-upload-pack'],
    ['CONNECT', 'github.com:443']
  ])('refuses %s %s', (method, address) => {
    expect(readGitRequest(method, address)).toHaveProperty('refuse')
  })

  it('checks the very repository it asks for, however the address is written', () => {
    expect(readGitRequest('POST', at('.git/info/../../other/git-receive-pack'))).toEqual({
      repository: 'example/other',
      target: '/example/other.git/git-receive-pack',
      writes: true
    })
  })

  it('counts a call for large files as a change unless it clearly is a download', () => {
    expect(changesLargeFiles('{"operation":"download","objects":[]}')).toBe(false)
    expect(changesLargeFiles('{"operation":"upload","objects":[]}')).toBe(true)
    expect(changesLargeFiles('{}')).toBe(true)
    expect(changesLargeFiles('nonsense')).toBe(true)
  })
})

describe("whether a person's account is used", () => {
  const read = { repository: 'example/app', writes: false }
  const push = { repository: 'example/app', writes: true }
  const link = { fullName: 'example/app', canPush: true }

  it.each([
    [read, link, { use: 'token' }],
    [push, link, { use: 'token' }],
    [read, { ...link, canPush: false }, { use: 'token' }],
    [push, { ...link, canPush: false }, { refuse: expect.stringContaining('may only read') }],
    [read, { ...link, isUnsure: true }, { use: 'token' }],
    [push, { ...link, isUnsure: true }, { refuse: expect.stringContaining('not be reached') }],
    [read, undefined, { use: 'none' }],
    [push, undefined, { refuse: expect.stringContaining('is not linked') }]
  ])('%j with %j', (request, linked, decision) => {
    expect(decide(request, linked)).toEqual(decision)
  })
})

describe("what GitHub's refusal means", () => {
  const push = { repository: 'example/app', writes: true }
  const mia = { person: 'Mia', hasToken: true, isChat: true }

  it('names whose account it was, and what to do in a chat', () => {
    expect(explainRefusal(403, push, true, mia)).toBe(
      "This used Mia's GitHub account, which can't push to example/app. Someone who can push to it should write the next message."
    )
    expect(explainRefusal(404, push, true, { ...mia, isChat: false })).toBe(
      "This used Mia's GitHub account, which can't push to example/app."
    )
  })

  it('says when nobody could be asked for, or the repository is not linked', () => {
    const read = { ...push, writes: false }
    expect(explainRefusal(401, read, true, { ...mia, hasToken: false })).toMatch(
      /^Mia has not connected a GitHub account/
    )
    expect(
      explainRefusal(401, read, true, { person: null, hasToken: false, isChat: true })
    ).toMatch(/was not written by a person/)
    expect(explainRefusal(401, read, false, mia)).toMatch(/is not linked to this project/)
  })

  it('leaves any other answer to Git', () => {
    expect(explainRefusal(200, push, true, mia)).toBeUndefined()
    expect(explainRefusal(500, push, true, mia)).toBeUndefined()
  })
})
