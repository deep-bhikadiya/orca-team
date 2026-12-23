// Orca Team: what gh may ask of GitHub's REST addresses with a person's account. Only what is listed here, so
// that a chat never changes who can do what, reaches another repository, or keeps a way in for later.
import { isRepositoryName } from './github-repository'
import { searchedRepository } from './github-search-scope'
import type { Refusal } from './go-between-rules'

export type RestCall = {
  /** `owner/name`, or GitHub's number for it, which its own links use. Undefined for one of no repository. */
  repository?: string | number
  /** About the person themselves, so asked with their account though it is of no repository. */
  isOwn: boolean
  writes: boolean
  /** A release's file: passed on as it comes, not read here. */
  isFile: boolean
  /** Something is taken out of its JSON, so it is shown in no other form. */
  onlyJson: boolean
  /** Branches it names that can be of another repository. */
  branches: string[]
  /** The path and query to ask GitHub for, written anew so that GitHub reads what was read here. */
  target: string
  /** For the activity log and refusals. */
  what: string
}

export const API_HOST = 'api.github.com'
export const UPLOADS_HOST = 'uploads.github.com'

/** After the repository. `*` is one part, `#` one number, `**` any number of parts, and `a|b` either. */
const READS = [
  '',
  'assignees/**',
  'branches',
  'branches/**',
  'check-runs/*',
  'check-runs/*/annotations',
  'check-suites/*',
  'check-suites/*/check-runs',
  'comments/*',
  'commits/**',
  'compare/**',
  'contents/**',
  'contributors',
  'deployments/**',
  'git/blobs|commits|matching-refs|ref|refs|tags|trees/**',
  'issues',
  'issues/#',
  'issues/#/assignees/*',
  'issues/#/comments|labels|reactions',
  'issues/comments',
  'issues/comments/*',
  'issues/comments/*/reactions',
  'labels/**',
  'languages',
  'license',
  'milestones/**',
  'pulls',
  'pulls/*',
  'pulls/*/comments|commits|files|merge|requested_reviewers|reviews',
  'pulls/*/reviews/*',
  'pulls/*/reviews/*/comments',
  'pulls/comments',
  'pulls/comments/*',
  'pulls/comments/*/reactions',
  'readme/**',
  'releases/**',
  'statuses/*',
  'tags',
  'tarball/**',
  'topics',
  'zipball/**',
  'actions/artifacts|caches|jobs|runs|workflows/**'
]

const WRITES: Record<string, string[]> = {
  POST: [
    'actions/jobs/*/rerun',
    'actions/runs/*/cancel|force-cancel|rerun|rerun-failed-jobs',
    'actions/workflows/*/dispatches',
    'check-runs|check-suites/*/rerequest',
    'comments/*/reactions',
    'commits/*/comments',
    'deployments',
    'deployments/*/statuses',
    'dispatches',
    'git/blobs|commits|refs|tags|trees',
    'issues',
    'issues/#/assignees|comments|labels|reactions',
    'issues/comments/*/reactions',
    'labels',
    'merge-upstream',
    'merges',
    'milestones',
    'pulls',
    'pulls/*/comments|requested_reviewers|reviews',
    'pulls/*/comments/*/replies',
    'pulls/*/reviews/*/events',
    'pulls/comments/*/reactions',
    'releases',
    'releases/generate-notes',
    'releases/*/reactions',
    'statuses/*'
  ],
  PATCH: [
    'comments/*',
    'git/refs/**',
    'issues/#',
    'issues/comments/*',
    'labels/**',
    'milestones/*',
    'pulls/*',
    'pulls/comments/*',
    'releases/*',
    'releases/assets/*'
  ],
  PUT: [
    'actions/workflows/*/disable|enable',
    'contents/**',
    'issues/#/labels|lock',
    'pulls/*/merge|update-branch',
    'pulls/*/reviews/*',
    'pulls/*/reviews/*/dismissals'
  ],
  DELETE: [
    'actions/artifacts/*',
    'actions/caches/**',
    'actions/runs/*',
    'actions/runs/*/logs',
    'comments/*',
    'comments|issues/#/reactions/*',
    'contents/**',
    'deployments/*',
    'git/refs/**',
    'issues/#/assignees|lock',
    'issues/#/labels/**',
    'issues|pulls/comments/*',
    'issues|pulls/comments/*/reactions/*',
    'labels/**',
    'milestones/*',
    'pulls/*/requested_reviewers',
    'pulls/*/reviews/*',
    'releases/*',
    'releases/assets/*'
  ]
}

/** About the person themselves. `/` and the limit only say what the account may do. */
const OWN = new Set(['/', '/rate_limit', '/user'])
const SEARCH_WORDS = new Set(['q', 'sort', 'order', 'page', 'per_page', 'advanced_search'])
/** What a change may say in its address. All else goes into its body, which is checked. */
const FILE_WORDS = new Set(['name', 'label'])
const DELETE_WORDS = new Set(['key', 'ref', 'branch', 'message', 'sha'])
const NO_WORDS = new Set<string>()

export function readRestCall(method: string, host: string, address: string): RestCall | Refusal {
  const url = URL.canParse(address, `https://${host}`) ? new URL(address, `https://${host}`) : null
  const writes = method !== 'GET' && method !== 'HEAD'
  const what = `${method} ${url?.pathname}`
  const refuse = {
    refuse: `A project's chats can't use "${what}" on GitHub. Someone can do that on github.com.`
  }
  const parts = url && partsOf(url.pathname)
  if (!url || !parts || url.host !== host) {
    return refuse
  }
  const isFile = host === UPLOADS_HOST
  const wrong = wrongWord(url, method, isFile)
  if (wrong !== undefined) {
    return { refuse: `A project's chats can't use "${wrong}" in this address on GitHub.` }
  }
  const query = new URLSearchParams([...url.searchParams]).toString()
  const target = `${url.pathname}${query && `?${query}`}`
  const call = { writes, isFile, onlyJson: false, branches: [], target, what }
  const named = repositoryIn(parts)
  if (!named) {
    const isOwn = OWN.has(url.pathname)
    return writes ? refuse : { ...call, isOwn, onlyJson: isOwn, ...(isOwn ? {} : searchedIn(url)) }
  }
  const { repository, path } = named
  if (isFile) {
    return method === 'POST' && fits(path, 'releases/*/assets')
      ? { ...call, repository, isOwn: false }
      : refuse
  }
  const list = writes ? (WRITES[method] ?? []) : READS
  // Who may push to a branch is found under it.
  const isProtection = path[0] === 'branches' && path.includes('protection')
  return !isProtection && list.some((pattern) => fits(path, pattern))
    ? {
        ...call,
        repository,
        isOwn: false,
        onlyJson: path.length === 0,
        branches:
          path[0] === 'compare'
            ? path
                .slice(1)
                .join('/')
                .split(/\.{2,}/)
            : []
      }
    : refuse
}

function wrongWord(url: URL, method: string, isFile: boolean): string | undefined {
  const words = [...url.searchParams.keys()]
  if (method === 'GET' || method === 'HEAD') {
    // Turns any answer into a script, past everything that is taken out of JSON.
    return words.find((word) => /^callback/i.test(word))
  }
  const known = isFile ? FILE_WORDS : method === 'DELETE' ? DELETE_WORDS : NO_WORDS
  return words.find((word) => !known.has(word))
}

/** Whatever else there is, is asked as nobody, so only public pages are found. */
function searchedIn(url: URL): { repository?: string } {
  const asked = url.searchParams.getAll('q')
  const repository =
    /^\/search\/(?:code|commits|issues)$/.test(url.pathname) &&
    asked.length === 1 &&
    [...url.searchParams.keys()].every((key) => SEARCH_WORDS.has(key))
      ? searchedRepository(asked[0] ?? '')
      : undefined
  return repository === undefined ? {} : { repository }
}

/** The path as GitHub reads it. Null when it could be read in more than one way. */
function partsOf(path: string): string[] | null {
  let read: string
  try {
    read = decodeURIComponent(path)
  } catch {
    return null
  }
  const parts = read.replace(/\/$/, '').split('/').slice(1)
  // An encoded slash counts as one, and a second round of decoding must find nothing.
  const isPlain =
    parts.every((part) => part !== '' && part !== '.' && part !== '..') &&
    !/%[0-9a-f]{2}|[\\\p{Cc}]/iu.test(read)
  return isPlain ? parts : null
}

function repositoryIn(parts: string[]): { repository: string | number; path: string[] } | null {
  const [root, first = '', second = ''] = parts
  if (root === 'repositories' && /^\d{1,15}$/.test(first)) {
    return { repository: Number(first), path: parts.slice(2) }
  }
  const name = `${first}/${second}`
  return root === 'repos' && isRepositoryName(name)
    ? { repository: name, path: parts.slice(3) }
    : null
}

function fits(path: string[], pattern: string): boolean {
  const wanted = pattern === '' ? [] : pattern.split('/')
  const isOpen = wanted.at(-1) === '**'
  const fixed = isOpen ? wanted.slice(0, -1) : wanted
  return (
    (isOpen ? path.length >= fixed.length : path.length === fixed.length) &&
    fixed.every((want, at) => {
      const part = path[at] ?? ''
      return want === '*' || (want === '#' ? /^\d+$/.test(part) : want.split('|').includes(part))
    })
  )
}

const NAMES_OTHER = /(?:^|_)repo(?:sitory)?(?:_|$)|(?:^|_)issue_ids?$/i

/** GitHub also takes other repositories, and issues of theirs, by a number or name in what is sent. */
export function checkRestBody(body: string): { body: string; branches: string[] } | Refusal {
  if (body.trim() === '') {
    return { body: '', branches: [] }
  }
  let sent: unknown
  try {
    sent = JSON.parse(body)
  } catch {
    return { refuse: 'Only JSON can be sent to GitHub from a chat.' }
  }
  const fields = typeof sent === 'object' && sent !== null ? Object.entries(sent) : []
  const name = fields.find(([key]) => NAMES_OTHER.test(key))?.[0]
  return name === undefined
    ? {
        // Written anew: what is there twice, for one, GitHub could read in another way.
        body: JSON.stringify(sent),
        branches: fields.flatMap(([key, value]) => (key === 'head' ? [String(value)] : []))
      }
    : {
        refuse: `A project's chats can't send "${name}" to GitHub: it can name another repository.`
      }
}
