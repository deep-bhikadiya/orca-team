// Orca Team: what gh in a chat gets back from GitHub, or instead of it. gh prints the `message` of an answer
// that failed, so a refusal is one sentence there.
import type { IncomingMessage, ServerResponse } from 'node:http'
import { pipeline } from 'node:stream'
import { readAll, returned } from './go-between-headers'
import { isLimit, missingAccount, WHERE, type UsedAccount } from './go-between-rules'

const MAX_JSON = 64 * 1024 * 1024

/** What a call was, for the sentence that says why it failed. */
export type Asked = {
  /** Undefined for a page of no repository. */
  repository?: string
  isLinked: boolean
  /** It went out with the person's token. */
  isAsPerson: boolean
  writes: boolean
  used: UsedAccount
}

export function refuseGh(
  request: IncomingMessage,
  response: ServerResponse,
  message: string,
  status = 403
): void {
  if (response.headersSent || response.destroyed) {
    response.destroy()
    return
  }
  // Never 401, after which gh tells people to sign in.
  if (isGraphql(request) && request.headers['x-gh-cache-ttl'] === undefined) {
    // Of any other status some commands print the whole answer.
    sendJson(request, response, 200, {}, JSON.stringify({ data: null, errors: [{ message }] }))
  } else {
    // An answer that gh wants to keep for a day must not look like one.
    sendJson(request, response, status, {}, JSON.stringify({ message }))
  }
  request.resume()
}

export const isGraphql = ({ method, url }: IncomingMessage): boolean =>
  method === 'POST' && url === '/graphql'

export function noAccount({ person }: UsedAccount): string {
  return person === null
    ? 'The last message in this chat was not written by a person, so gh has no GitHub account to use. Write a message and ask again.'
    : `${person} has not connected a GitHub account, so gh can't be used for this. Connect one in Settings, under Your account.`
}

export const signInEnded = ({ person }: UsedAccount): string =>
  `GitHub no longer accepts the account that ${person} connected. They can connect it again in Settings, under Your account.`

/** What GitHub's refusal means here; undefined when its own words are enough. */
export function explainGh(
  status: number,
  headers: Record<string, unknown>,
  said: string,
  { repository, isLinked, isAsPerson, writes, used }: Asked
): string | undefined {
  if (![401, 403, 404].includes(status) || isLimit(headers)) {
    return undefined
  }
  if (status === 401 && isAsPerson) {
    return signInEnded(used)
  }
  if (repository !== undefined && !isLinked) {
    return `${said}. ${repository} is not linked to this project, so only what is public there can be read. Link it under ${WHERE}.`
  }
  if (repository !== undefined && !used.hasToken) {
    return missingAccount({ repository, writes }, used)
  }
  if (!isAsPerson && status !== 404) {
    return "Chats use a person's GitHub account only for the repositories linked to this project. Only public pages can be read beside them."
  }
  if (status === 403) {
    return `This used ${used.person}'s GitHub account. GitHub said: ${said}`
  }
  return writes
    ? `${said}. Either this does not exist, or ${used.person}'s GitHub account can't change it.`
    : undefined
}

/** Passes an answer on as it comes, however large. */
export function handBack(answered: IncomingMessage, response: ServerResponse): void {
  response.writeHead(answered.statusCode ?? 502, returned(answered))
  pipeline(answered, response, () => {})
}

export async function handBackJson(
  answered: IncomingMessage,
  { request, response }: { request: IncomingMessage; response: ServerResponse },
  change: (text: string) => string,
  explain: (said: string) => string | undefined
): Promise<void> {
  const text = (await readAll(answered, MAX_JSON)).toString('utf8')
  const status = answered.statusCode ?? 502
  const failed = status >= 400 ? readRecord(text) : undefined
  const sentence = failed && explain(typeof failed.message === 'string' ? failed.message : 'Failed')
  if (sentence && isGraphql(request)) {
    return refuseGh(request, response, sentence)
  }
  if (sentence) {
    const said = JSON.stringify({ ...failed, message: sentence })
    return sendJson(request, response, status === 401 ? 403 : status, returned(answered), said)
  }
  return sendJson(request, response, status, returned(answered), change(text))
}

function sendJson(
  request: IncomingMessage,
  response: ServerResponse,
  status: number,
  headers: Record<string, string | string[]>,
  text: string
): void {
  const body = Buffer.from(text)
  response.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    ...headers,
    'content-length': String(body.length)
  })
  response.end(request.method === 'HEAD' ? undefined : body)
}

/** Not every type that ends in `+json`: GitHub says that also of a file as it is, which can hold any bytes. */
export const isJson = ({ headers }: IncomingMessage): boolean =>
  /^application\/(?:(?:problem|scim|vnd\.github(?:\.v\d+|\.[\w-]+-preview)*)\+)?json(?:\s*;|$)/i.test(
    headers['content-type'] ?? ''
  )

/** GitHub puts a token for cloning into what it says about a private repository. */
export function withoutCloneToken(text: string): string {
  if (!text.includes('temp_clone_token')) {
    return text
  }
  try {
    return JSON.stringify(
      JSON.parse(text, (key, value: unknown) => (key === 'temp_clone_token' ? undefined : value))
    )
  } catch {
    return text
  }
}

const SHOWN_OF_PERSON = new Set([
  'login',
  'id',
  'node_id',
  'name',
  'type',
  'url',
  'html_url',
  'avatar_url'
])

/** Everyone in the project can ask who the last writer is, not for their address or plan. */
export const onlyWho = (text: string): string =>
  JSON.stringify(
    Object.fromEntries(
      Object.entries(readRecord(text) ?? {}).filter(([key]) => SHOWN_OF_PERSON.has(key))
    )
  )

export function readRecord(text: string): Record<string, unknown> | undefined {
  try {
    const read: unknown = JSON.parse(text)
    return typeof read === 'object' && read !== null && !Array.isArray(read)
      ? Object.fromEntries(Object.entries(read))
      : undefined
  } catch {
    return undefined
  }
}
