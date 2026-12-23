// Orca Team: asks GitHub about one repository with a person's own token.

export type GithubRepository = { id: number; fullName: string; canPush: boolean }

/** Null when this person can't open it, which GitHub doesn't tell apart from one that doesn't exist. Throws
 *  when GitHub gives no answer. Follows a renamed repository to its new name. */
export type AskGithub = (token: string, fullName: string) => Promise<GithubRepository | null>

const REPOSITORY_NAME = /^[\w-]{1,100}\/(?!\.{1,2}$)[\w.-]{1,100}$/

export const isRepositoryName = (name: string): boolean => REPOSITORY_NAME.test(name)

export const askGithub: AskGithub = async (token, fullName) => {
  // Checked first because fetch repeats a header value it can't send, the token, in its error.
  if (!isRepositoryName(fullName) || !/^[\w-]+$/.test(token)) {
    return null
  }
  const response = await fetch(`https://api.github.com/repos/${fullName}`, {
    headers: {
      authorization: `Bearer ${token}`,
      accept: 'application/vnd.github+json',
      'user-agent': 'orca-team'
    },
    signal: AbortSignal.timeout(8_000)
  }).catch(() => null)
  if (response && [401, 403, 404, 451].includes(response.status) && !isLimit(response)) {
    return null
  }
  const found = response?.ok ? repositoryIn(await response.json()) : null
  if (!found) {
    throw new Error('GitHub could not be asked about this repository. Try again in a few minutes.')
  }
  return found
}

/** GitHub also says 403 to someone who asked too often, which tells nothing about the repository. */
const isLimit = ({ headers }: Response): boolean =>
  headers.get('x-ratelimit-remaining') === '0' || headers.has('retry-after')

export function repositoryIn(body: unknown): GithubRepository | null {
  if (
    typeof body !== 'object' ||
    body === null ||
    !('id' in body && typeof body.id === 'number') ||
    !('full_name' in body && typeof body.full_name === 'string')
  ) {
    return null
  }
  const rights = 'permissions' in body ? body.permissions : undefined
  return {
    id: body.id,
    fullName: body.full_name,
    canPush:
      typeof rights === 'object' && rights !== null && 'push' in rights && rights.push === true
  }
}
