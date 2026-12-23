// Orca Team: asks GitHub which repository each of its ids belongs to, as the person whose account is used.

/** Everything that a chat may name by id. The first is a type of GitHub's for all that says so itself. */
const IN_REPOSITORY = [
  'RepositoryNode',
  'CheckRun',
  'CheckSuite',
  'Label',
  'Milestone',
  'PullRequestReviewThread',
  'Ref',
  'Release'
]
const QUERY = `query($ids: [ID!]!) { nodes(ids: $ids) { __typename ... on Repository { databaseId } ${IN_REPOSITORY.map(
  (type) => `... on ${type} { repository { databaseId } }`
).join(' ')} } }`

/** GitHub no longer takes this person's token. */
export class GithubSignInEnded extends Error {}

/** Undefined for an id of nothing, of nothing this person can see, or of something outside repositories.
 *  Throws when GitHub gives no answer. */
export async function repositoriesOfNodes(
  ids: string[],
  token: string,
  api: string
): Promise<(number | undefined)[]> {
  // Checked first because fetch repeats a header value it can't send, the token, in its error.
  if (!/^[\w-]+$/.test(token)) {
    throw new Error('This GitHub account can not be used.')
  }
  const response = await fetch(new URL('/graphql', api), {
    method: 'POST',
    headers: {
      authorization: `Bearer ${token}`,
      'content-type': 'application/json',
      'user-agent': 'orca-team'
    },
    body: JSON.stringify({ query: QUERY, variables: { ids } }),
    signal: AbortSignal.timeout(15_000)
  })
  if (response.status === 401) {
    throw new GithubSignInEnded()
  }
  const answer: unknown = response.ok ? await response.json() : undefined
  const nodes = at(at(answer, 'data'), 'nodes')
  if (nodes === undefined && at(answer, 'errors') !== undefined) {
    // Something in it is no id at all.
    return ids.map(() => undefined)
  }
  if (!Array.isArray(nodes) || nodes.length !== ids.length) {
    throw new Error(`GitHub did not say what an id belongs to (${response.status}).`)
  }
  return nodes.map((node) => {
    const number = at(at(node, 'repository'), 'databaseId') ?? at(node, 'databaseId')
    return typeof number === 'number' ? number : undefined
  })
}

function at(value: unknown, key: string): unknown {
  return typeof value === 'object' && value !== null
    ? Object.entries(value).find(([name]) => name === key)?.[1]
    : undefined
}
