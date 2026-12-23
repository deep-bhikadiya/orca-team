// Orca Team: what Git may ask of GitHub through the go-between, and whether a person's account goes with it.

/** One call Git makes. `repository` and `target` are built from checked parts, never copied from the call. */
export type GitRequest = {
  /** `owner/name`. */
  repository: string
  /** The path and query to ask GitHub for. */
  target: string
  /** `in-body`: a large-file call names up or download only in its body. */
  writes: boolean | 'in-body'
}

export type Refusal = { refuse: string }
export type Linked = {
  fullName: string
  canPush: boolean
  /** Only the name fits: GitHub didn't say whether it still stands for the linked repository. */
  isUnsure?: boolean
}

export const UNREACHABLE = 'GitHub could not be reached from the server. Try again in a moment.'

export const WHERE = "GitHub repositories in the project's menu"
const NOT_ALLOWED = "Git in a project can't use this address on GitHub."

const REPOSITORY = /^\/([\w-]{1,100})\/([\w.-]{1,100}?)(?:\.git)?\/(info\/.+|git-[\w-]+)$/
const LFS_LOCK = /^info\/lfs\/locks(?:\/verify|\/[\w-]{1,100}\/unlock)?$/

/** `address` is the whole one, as a client gives it to a proxy. */
export function readGitRequest(method: string, address: string): GitRequest | Refusal {
  const url = URL.canParse(address) ? new URL(address) : null
  const parts = url?.host === 'github.com' ? REPOSITORY.exec(url.pathname) : null
  const [, owner, name, call] = parts ?? []
  if (!url || !owner || !name || !call || /^\.{1,2}$/.test(name)) {
    return { refuse: NOT_ALLOWED }
  }
  const repository = `${owner}/${name}`
  const at = (path: string, writes: GitRequest['writes']): GitRequest => ({
    repository,
    target: `/${repository}.git/${path}`,
    writes
  })
  if (method === 'GET' && call === 'info/refs') {
    const service = url.searchParams.get('service')
    return service === 'git-upload-pack' || service === 'git-receive-pack'
      ? at(`info/refs?service=${service}`, service === 'git-receive-pack')
      : { refuse: NOT_ALLOWED }
  }
  if (method === 'POST' && (call === 'git-upload-pack' || call === 'git-receive-pack')) {
    return at(call, call === 'git-receive-pack')
  }
  if (method === 'POST' && call === 'info/lfs/objects/batch') {
    return at(call, 'in-body')
  }
  if (method === 'GET' && call === 'info/lfs/locks') {
    return at(`${call}${url.search}`, false)
  }
  return method === 'POST' && LFS_LOCK.test(call) ? at(call, true) : { refuse: NOT_ALLOWED }
}

/** Anything but a plain download counts as a change. */
export function changesLargeFiles(body: string): boolean {
  try {
    const asked: unknown = JSON.parse(body)
    return !(
      typeof asked === 'object' &&
      asked !== null &&
      'operation' in asked &&
      asked.operation === 'download'
    )
  } catch {
    return true
  }
}

/** A person's account is used only for a repository linked to the project; everything else is public. */
export function decide(
  request: { repository: string; writes: boolean },
  linked: Linked | undefined
): { use: 'token' | 'none' } | Refusal {
  if (!linked) {
    return request.writes
      ? {
          refuse: `${request.repository} is not linked to this project, so nothing can be pushed to it or changed in it. Link it under ${WHERE}.`
        }
      : { use: 'none' }
  }
  if (request.writes && !linked.canPush) {
    return {
      refuse: `This project may only read ${request.repository}. Someone who can push to it can allow that under ${WHERE}.`
    }
  }
  return request.writes && linked.isUnsure ? { refuse: UNREACHABLE } : { use: 'token' }
}

/** GitHub also says 403 to someone who asked too often. */
export const isLimit = (headers: Record<string, unknown>): boolean =>
  headers['x-ratelimit-remaining'] === '0' || headers['retry-after'] !== undefined

/** Whose account a call used, for the sentence that says why it failed. */
export type UsedAccount = {
  /** Null: nobody's, because a chat's last message was no person's. */
  person: string | null
  hasToken: boolean
  isChat: boolean
}

export function missingAccount(
  { repository, writes }: { repository: string; writes: boolean },
  { person }: UsedAccount
): string {
  const effect = writes
    ? `nothing can be pushed to ${repository} or changed in it`
    : `${repository} can only be read if it is public`
  return person === null
    ? `The last message in this chat was not written by a person, so ${effect}. Write a message and ask again.`
    : `${person} has not connected a GitHub account, so ${effect}. Connect one in Settings, under Your account.`
}

/** What GitHub's refusal means here; undefined when it is something else, which Git then shows itself. */
export function explainRefusal(
  status: number,
  request: { repository: string; writes: boolean },
  isLinked: boolean,
  used: UsedAccount
): string | undefined {
  if (![401, 403, 404].includes(status)) {
    return undefined
  }
  const { repository } = request
  if (!isLinked) {
    return `${repository} is not public, or does not exist, and is not linked to this project. Link it under ${WHERE}.`
  }
  if (!used.hasToken) {
    return missingAccount(request, used)
  }
  const can = request.writes ? 'push to' : 'read'
  const next = used.isChat ? ` Someone who can ${can} it should write the next message.` : ''
  return `This used ${used.person}'s GitHub account, which can't ${can} ${repository}.${next}`
}
