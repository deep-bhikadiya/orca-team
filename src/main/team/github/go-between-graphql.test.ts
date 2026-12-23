import { describe, expect, it, vi } from 'vitest'
// What gh 2.95.0 really sends, recorded with a stand-in for GitHub.
import recorded from './gh-questions.test-fixture.json'
import { checkGraphql, type LinkedById } from './go-between-graphql'

const APP: LinkedById = { fullName: 'example/app', canPush: true, repoId: 1 }
/** The number of the repository that each id belongs to. */
const NODES: Record<string, number> = {
  PR_7: 1,
  I_7: 1,
  R_app: 1,
  LA_bug: 1,
  NODE_1: 1,
  PR_other: 2
}

const check = (query: string, variables: unknown = {}, link: LinkedById = APP) =>
  checkGraphql(
    { query, variables },
    {
      linkFor: async (name) => (name === 'example/app' ? link : undefined),
      linkOf: async (repoId) => (repoId === link.repoId ? link : undefined),
      repositoriesOf: async (ids) => ids.map((id) => NODES[id])
    }
  )
const inApp = (fields: string): string =>
  `{ repository(owner: "example", name: "app") { ${fields} } }`

it.each(recorded)('lets gh do: $command', async ({ query, variables }) => {
  expect(await check(query, variables)).not.toHaveProperty('refuse')
})

describe('no way out of the linked repositories', () => {
  it.each([
    ['another repository', '{ repository(owner: "example", name: "other") { id } }'],
    [
      'one beside it',
      `{ a: ${inApp('id').slice(1, -1)} b: repository(owner: "example", name: "other") { id } }`
    ],
    [
      'what its owner has',
      inApp('owner { ... on User { repositories(first: 9) { nodes { name } } } }')
    ],
    ['what the person has', '{ viewer { repositories(first: 9) { nodes { name } } } }'],
    ['the content of a parent', inApp('parent { issues(first: 9) { nodes { title } } }')],
    [
      'a parent by a fragment',
      `fragment r on Repository { object(expression: "main:a") { id } } ${inApp('parent { ...r }')}`
    ],
    ["a parent's branch", inApp('parent { defaultBranchRef { target { oid } } }')],
    [
      'a linked issue',
      inApp('pullRequest(number: 1) { closingIssuesReferences(first: 9) { nodes { title } } }')
    ],
    [
      'what refers to an issue',
      inApp('issue(number: 1) { timelineItems(first: 9) { nodes { __typename } } }')
    ],
    ['an id of another', '{ node(id: "PR_other") { ... on PullRequest { title } } }'],
    ['an id of nothing', '{ nodes(ids: ["PR_7", "nothing"]) { id } }'],
    ['a person', '{ user(login: "mia") { login } }'],
    ['every repository', '{ search(query: "is:pr", type: ISSUE, first: 9) { issueCount } }'],
    ['two questions', 'query a { viewer { login } } query b { viewer { login } }'],
    [
      'one fragment twice',
      'fragment r on User { login } fragment r on User { name } { viewer { ...r } }'
    ],
    [
      'deleting a repository',
      'mutation { deleteRepository(input: { repositoryId: "R_app" }) { clientMutationId } }'
    ],
    [
      'moving an issue',
      'mutation { transferIssue(input: { issueId: "I_7", repositoryId: "R_app" }) { clientMutationId } }'
    ]
  ])('%s', async (_name, query) => {
    expect(await check(query)).toHaveProperty('refuse')
  })

  it('looks at every id that a change names', async () => {
    const comment =
      'mutation($input: AddCommentInput!) { addComment(input: $input) { clientMutationId } }'
    const label = `mutation($id: ID!, $labels: [ID!]!) {
      addLabelsToLabelable(input: { labelableId: $id, labelIds: $labels }) { clientMutationId } }`
    expect(await check(comment, { input: { subjectId: 'PR_7', body: 'hi' } })).toMatchObject({
      changes: ['addComment'],
      repositories: ['example/app']
    })
    expect(await check(comment, { input: { subjectId: 'PR_other', body: 'hi' } })).toEqual({
      refuse: expect.stringContaining('not in a repository linked to this project')
    })
    expect(await check(label, { id: 'PR_7', labels: ['LA_bug'] })).not.toHaveProperty('refuse')
    expect(await check(label, { id: 'PR_7', labels: ['LA_bug', 'PR_other'] })).toHaveProperty(
      'refuse'
    )
  })

  it('merges no branch of a fork that is not linked', async () => {
    const create = (head: string, more = '') =>
      check(`mutation { createPullRequest(input: { repositoryId: "R_app", ${more}
        baseRefName: "main", headRefName: "${head}", title: "T" }) { clientMutationId } }`)
    expect(await create('mia:secret')).toEqual({
      refuse: expect.stringContaining('"mia:secret" is a branch of a repository that is not linked')
    })
    expect(await create('mia:secret', 'headRepositoryId: "R_app"')).toHaveProperty('refuse')
    expect(await create('feat/x')).not.toHaveProperty('refuse')
    expect(await create('example:feat')).not.toHaveProperty('refuse')
  })

  it('takes a field it does not know as a refusal, by its name', async () => {
    const query =
      'mutation($input: AddCommentInput!) { addComment(input: $input) { clientMutationId } }'
    const input = { subjectId: 'PR_7', body: 'hi', repositoryNameWithOwner: 'example/other' }
    expect(await check(query, { input })).toEqual({
      refuse: expect.stringContaining('repositoryNameWithOwner')
    })
  })
})

it('changes nothing in a repository the project may only read', async () => {
  const link = { ...APP, canPush: false }
  const close = 'mutation { closeIssue(input: { issueId: "I_7" }) { clientMutationId } }'
  expect(await check(close, {}, link)).toEqual({ refuse: expect.stringContaining('may only read') })
  expect(await check('{ node(id: "I_7") { id } }', {}, link)).not.toHaveProperty('refuse')
})

it('sends only what it read, without issues of other repositories', async () => {
  const asked = `query A($n: Int = 7) { # a remark
    repository(owner: "example", name: "app") { issue(number: $n) { title parent { title } subIssues(first: 1) { nodes { title } } } } }`
  const call = await check(asked, { n: 3, other: 'dropped' })
  expect(call).toMatchObject({ variables: { n: 3 }, changes: [], repositories: ['example/app'] })
  expect('query' in call && call.query.replaceAll(/\s+/g, ' ')).toBe(
    'query A($n: Int = 7) { repository(owner: "example", name: "app") { issue(number: $n) { title } } }'
  )
})

it('asks GitHub about no id before the question itself is allowed', async () => {
  const repositoriesOf = vi.fn(async () => [])
  const links = { linkFor: async () => APP, linkOf: async () => APP, repositoriesOf }
  const query = '{ node(id: "PR_7") { id } viewer { gists(first: 1) { totalCount } } }'
  expect(await checkGraphql({ query }, links)).toHaveProperty('refuse')
  expect(repositoriesOf).not.toHaveBeenCalled()
})
