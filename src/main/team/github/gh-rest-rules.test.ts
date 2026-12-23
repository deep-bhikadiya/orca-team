import { describe, expect, it } from 'vitest'
import { checkRestBody, readRestCall } from './gh-rest-rules'
import { searchedRepository } from './github-search-scope'

const API = 'api.github.com'
const read = (method: string, path: string, host = API) => readRestCall(method, host, path)
const APP = '/repos/example/app'

describe('what gh may ask of the REST addresses', () => {
  // The first ones are what gh 2.95.0 asks for.
  it.each([
    ['GET', `${APP}/actions/runs/5/logs`],
    ['GET', `${APP}/actions/runs/5/jobs?per_page=100`],
    ['GET', `${APP}/check-runs/6/annotations`],
    ['GET', `${APP}/pulls/7`],
    ['HEAD', `${APP}/releases/tags/v2`],
    ['GET', `${APP}/readme`],
    ['POST', `${APP}/releases`],
    ['PATCH', `${APP}/releases/3`],
    ['DELETE', `${APP}/git/refs/heads/feature/x`],
    ['POST', `${APP}/actions/workflows/9/dispatches`],
    ['POST', `${APP}/pulls/7/comments/3/replies`],
    ['GET', `${APP}/contents/src/a%20b.ts?ref=main`],
    ['GET', APP]
  ])('%s %s', (method, path) => {
    expect(read(method, path)).toMatchObject({
      repository: 'example/app',
      writes: method !== 'GET' && method !== 'HEAD',
      target: path
    })
  })

  it.each([
    ['DELETE', APP],
    ['PATCH', APP],
    ['POST', `${APP}/transfer`],
    ['POST', `${APP}/forks`],
    ['GET', `${APP}/keys`],
    ['POST', `${APP}/hooks`],
    ['PUT', `${APP}/collaborators/mia`],
    ['GET', `${APP}/actions/secrets`],
    ['GET', `${APP}/rulesets`],
    ['GET', `${APP}/branches/main/protection`],
    ['GET', `${APP}/branches/main%2Fprotection`],
    ['GET', `${APP}/issues/7/timeline`],
    ['GET', `${APP}/issues/events`],
    ['GET', `${APP}/issues/7/sub_issues`],
    ['GET', `${APP}/issues/7%2Fparent`],
    ['GET', `${APP}/issues/7/dependencies/blocked_by`],
    ['POST', `${APP}/issues/7/sub_issues`],
    ['GET', `${APP}/contents/..%2f..%2f..%2fexample%2fother`],
    ['GET', `${APP}/contents/%252e%252e/x`],
    ['GET', `${APP}/contents//x`],
    ['GET', 'https://example.com/repos/example/app'],
    ['GET', `${APP}?callback=x`],
    ['GET', '/user?Callback=x'],
    ['POST', `${APP}/pulls?head_repo=other`],
    ['POST', '/gists'],
    ['POST', '/user/repos']
  ])('refuses %s %s', (method, path) => {
    expect(read(method, path)).toHaveProperty('refuse')
  })

  it('checks the very repository it asks for', () => {
    expect(read('GET', `${APP}/../other/issues`)).toMatchObject({
      repository: 'example/other',
      target: '/repos/example/other/issues'
    })
    // GitHub's links to further pages name it by number.
    expect(read('GET', '/repositories/12/issues?page=2')).toMatchObject({ repository: 12 })
  })

  it('asks for what it read, not for the text it got', () => {
    // GitHub could take the second `q` for the search, but not once `;` is written as a sign of the first.
    expect(read('GET', '/search/issues?q=repo:example/app+foo;q=is:private')).toMatchObject({
      repository: 'example/app',
      target: '/search/issues?q=repo%3Aexample%2Fapp+foo%3Bq%3Dis%3Aprivate'
    })
    expect(read('DELETE', `${APP}/actions/caches?key=a%20b&ref=main`)).toMatchObject({
      target: `${APP}/actions/caches?key=a+b&ref=main`
    })
    expect(checkRestBody('{"title":"T", "title":"U"}')).toEqual({
      body: '{"title":"U"}',
      branches: []
    })
  })

  it('names the branches that can be of another repository', () => {
    expect(read('GET', `${APP}/compare/feat/x...mia%3Aother:y`)).toMatchObject({
      branches: ['feat/x', 'mia:other:y']
    })
    expect(checkRestBody('{"title":"T","head":"mia:x"}')).toMatchObject({ branches: ['mia:x'] })
  })

  it("takes only a release's files at the other address", () => {
    const uploads = 'uploads.github.com'
    const file = read('POST', `${APP}/releases/3/assets?name=a.txt`, uploads)
    expect(file).toMatchObject({ repository: 'example/app', isFile: true, writes: true })
    expect(read('POST', `${APP}/issues`, uploads)).toHaveProperty('refuse')
  })

  it('asks for anything else as nobody, except who the person is', () => {
    expect(read('GET', '/user')).toMatchObject({ isOwn: true })
    for (const path of ['/user/repos', '/notifications', '/search/issues?q=is:pr']) {
      expect(read('GET', path)).toMatchObject({ isOwn: false })
      expect(read('GET', path)).not.toHaveProperty('repository')
    }
    expect(
      read('GET', '/search/issues?q=%28+foo+%29+repo%3Aexample%2Fapp+type%3Apr')
    ).toMatchObject({ repository: 'example/app' })
  })
})

it('sends nothing that can name another repository', () => {
  expect(checkRestBody('')).not.toHaveProperty('refuse')
  expect(checkRestBody('{"title":"T","head":"feat","base":"main"}')).not.toHaveProperty('refuse')
  expect(checkRestBody('{"title":"T","head":"feat","head_repo":"other"}')).toHaveProperty('refuse')
  expect(checkRestBody('{"repository_id":2}')).toHaveProperty('refuse')
  expect(checkRestBody('{"sub_issue_id":2}')).toHaveProperty('refuse')
  expect(checkRestBody('repository_id=2')).toHaveProperty('refuse')
})

describe('the one repository a search stays in', () => {
  it.each([
    'repo:example/app state:open is:pr author:@me',
    '( foo OR bar ) repo:example/app state:open type:issue',
    'label:"org: x" repo:example/app'
  ])('%s', (query) => {
    expect(searchedRepository(query)).toBe('example/app')
  })

  it.each([
    'is:pr',
    'repo:example/app repo:example/other',
    'repo:example/app org:example',
    '( user:mia ) repo:example/app',
    'repo:example/app OR is:open',
    '( a ) or ( b ) repo:example/app',
    '( a ) | ( b ) repo:example/app',
    'NOT repo:example/app',
    '-repo:example/app',
    '( repo:example/app )',
    'a ) ( repo:example/app',
    'repo:example/app,example/other',
    'repo:"example/app"',
    'a \\" OR b \\" repo:example/app',
    'repo:example/app\u00a0foo'
  ])('none for %s', (query) => {
    expect(searchedRepository(query)).toBeUndefined()
  })
})
