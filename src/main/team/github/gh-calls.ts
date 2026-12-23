// Orca Team: one call of gh in a chat: what it asks for is checked, the last writer's token is added, and
// GitHub's answer goes back.
import type { IncomingMessage, ServerResponse } from 'node:http'
import {
  explainGh,
  handBack,
  handBackJson,
  isJson,
  noAccount,
  onlyWho,
  readRecord,
  refuseGh,
  signInEnded,
  withoutCloneToken
} from './gh-answers'
import { askGithubFor, fromStorage } from './gh-requests'
import { API_HOST, checkRestBody, readRestCall, type UPLOADS_HOST } from './gh-rest-rules'
import { checkBranches } from './github-fork-branches'
import { GithubSignInEnded, repositoriesOfNodes } from './github-node-repositories'
import type { LinkedById } from './go-between-graphql'
import { watchSentBody } from './go-between-admission'
import { passedOn } from './go-between-headers'
import { decide, missingAccount, UNREACHABLE, type UsedAccount } from './go-between-rules'

type Account = { userId: string; token: string }

export type GhLinks = {
  linkFor: (
    project: string,
    repository: string,
    account: Account | undefined
  ) => Promise<LinkedById | undefined>
  /** By GitHub's number. */
  linkOf: (project: string, repoId: number) => Promise<LinkedById | undefined>
}

export type GhCall = {
  request: IncomingMessage
  response: ServerResponse
  host: typeof API_HOST | typeof UPLOADS_HOST
  /** All that was sent; undefined for a release's file, which is passed on as it comes. */
  body: Buffer | undefined
  project: string
  account: Account | undefined
  used: UsedAccount
  links: GhLinks
  /** Asked last of all: checking takes time, in which someone else may write or lose the project. */
  refusedNow: () => string | undefined
  noteChange: (repository: string, what: string) => void
  api: string
  uploads: string
}

const PASSED_ON = [
  'accept',
  'content-type',
  'graphql-features',
  'if-modified-since',
  'if-none-match',
  'user-agent',
  'x-github-api-version'
]
const JSON_TYPE = 'application/json; charset=utf-8'
const ONLY_JSON = "GitHub gave this in a form that chats can't get. Ask for it as JSON."

export async function answerGhRest(call: GhCall): Promise<void> {
  const { request, response, project, account, used, links } = call
  const refuse = (sentence: string): void => refuseGh(request, response, sentence)
  const method = request.method ?? ''
  const asked = readRestCall(method, call.host, request.url ?? '')
  if ('refuse' in asked) {
    return refuse(asked.refuse)
  }
  const link =
    typeof asked.repository === 'number'
      ? await links.linkOf(project, asked.repository)
      : asked.repository && (await links.linkFor(project, asked.repository, account))
  const repository =
    asked.repository === undefined ? undefined : link ? link.fullName : String(asked.repository)
  if (repository !== undefined) {
    const decision = decide({ repository, writes: asked.writes }, link || undefined)
    if ('refuse' in decision) {
      return refuse(decision.refuse)
    }
    if (asked.writes && !account) {
      return refuse(missingAccount({ repository, writes: true }, used))
    }
  } else if (asked.isOwn && !account) {
    return refuse(noAccount(used))
  }
  const sent = asked.writes && call.body ? checkRestBody(call.body.toString('utf8')) : undefined
  if (sent && 'refuse' in sent) {
    return refuse(sent.refuse)
  }
  const wrong =
    link &&
    (await checkBranches([...asked.branches, ...(sent?.branches ?? [])], link.fullName, (name) =>
      links.linkFor(project, name, account)
    ))
  const refusal = wrong ? wrong.refuse : call.refusedNow()
  if (refusal !== undefined) {
    return refuse(refusal)
  }
  const target = new URL(asked.target, call.host === API_HOST ? call.api : call.uploads)
  const body = sent && Buffer.from(sent.body)
  const isAsPerson = Boolean((link || asked.isOwn) && account)
  const change = asked.writes && link ? noteOnce(call, link.fullName, asked.what) : undefined
  const answer = askGithubFor(target, {
    method,
    headers: {
      ...passedOn(request, asked.isFile ? [...PASSED_ON, 'content-length'] : PASSED_ON),
      ...(body ? { 'content-length': String(body.length) } : {}),
      // As it was read here, not as a form.
      ...(body && body.length > 0 ? { 'content-type': JSON_TYPE } : {}),
      ...(isAsPerson && account ? { authorization: `Bearer ${account.token}` } : {})
    },
    body: asked.isFile ? request : body,
    until: response,
    change
  })
  if (asked.isFile) {
    watchSentBody(request, response, call.refusedNow, refuse)
  }
  const answered = await answer
  const status = answered.statusCode ?? 502
  if (status < 300) {
    change?.done()
  } else if (status >= 500) {
    change?.lost()
  }
  if (method === 'GET' && status >= 300 && status < 400) {
    return handBack(await fromStorage(answered, target, response), response)
  }
  if (method !== 'HEAD' && asked.onlyJson && !isJson(answered)) {
    answered.resume()
    return status >= 500 ? refuseGh(request, response, UNREACHABLE, 502) : refuse(ONLY_JSON)
  }
  if (method === 'HEAD' || !isJson(answered)) {
    return handBack(answered, response)
  }
  const about = { repository, isLinked: Boolean(link), isAsPerson, writes: asked.writes, used }
  return handBackJson(
    answered,
    call,
    target.pathname === '/user' ? onlyWho : withoutCloneToken,
    (said) => explainGh(status, answered.headers, said, about)
  )
}

export async function answerGhGraphql(call: GhCall): Promise<void> {
  const { request, response, project, account, used, links, api } = call
  if (!account) {
    return refuseGh(request, response, noAccount(used))
  }
  const asked = readRecord(call.body?.toString('utf8') ?? '')
  // Only loaded where a chat uses gh.
  const { checkGraphql } = await import('./go-between-graphql')
  const checked = await checkGraphql(asked, {
    linkFor: (name) => links.linkFor(project, name, account),
    linkOf: (repoId) => links.linkOf(project, repoId),
    repositoriesOf: (ids) => repositoriesOfNodes(ids, account.token, api)
  }).catch((error: unknown) => {
    if (error instanceof GithubSignInEnded) {
      return { refuse: signInEnded(used) }
    }
    throw error
  })
  if ('refuse' in checked) {
    return refuseGh(request, response, checked.refuse)
  }
  const refusal = call.refusedNow()
  if (refusal !== undefined) {
    return refuseGh(request, response, refusal)
  }
  const { query, variables, changes, repositories } = checked
  const change =
    changes.length > 0 ? noteOnce(call, repositories.join(', '), changes.join(', ')) : undefined
  const answered = await askGithubFor(new URL('/graphql', api), {
    method: 'POST',
    headers: {
      ...passedOn(request, PASSED_ON),
      'content-type': JSON_TYPE,
      authorization: `Bearer ${account.token}`
    },
    body: Buffer.from(JSON.stringify({ query, variables })),
    until: response,
    change
  })
  const status = answered.statusCode ?? 502
  if (status >= 500) {
    change?.lost()
  }
  if (!isJson(answered)) {
    return handBack(answered, response)
  }
  const about = {
    repository: repositories[0],
    isLinked: true,
    isAsPerson: true,
    writes: changes.length > 0,
    used
  }
  return handBackJson(
    answered,
    call,
    (text) => {
      if (isDone(text)) {
        change?.done()
      }
      return namingAccount(text, used)
    },
    (said) => explainGh(status, answered.headers, said, about)
  ).catch((error: unknown) => {
    // The answer broke off, or was too long.
    change?.lost()
    throw error
  })
}

type ChangeNote = { done: () => void; lost: () => void }

/** One entry for each change, also for one that GitHub got but didn't answer. */
function noteOnce({ noteChange }: GhCall, repository: string, what: string): ChangeNote {
  let isNoted = false
  const note = (how: string): void => {
    if (!isNoted) {
      isNoted = true
      noteChange(repository, `${what}${how}`)
    }
  }
  return { done: () => note(''), lost: () => note(' (not confirmed by GitHub)') }
}

/** A change that failed is null beside GitHub's reason. */
function isDone(text: string): boolean {
  const data = readRecord(text)?.data
  return (
    typeof data === 'object' && data !== null && Object.values(data).some((one) => one !== null)
  )
}

/** Says whose account it was where GitHub says that it may not do something. */
function namingAccount(text: string, { person }: UsedAccount): string {
  const answer = readRecord(text)
  if (!answer || !Array.isArray(answer.errors)) {
    return text
  }
  const errors = answer.errors.map((error: unknown) =>
    typeof error === 'object' &&
    error !== null &&
    'type' in error &&
    error.type === 'FORBIDDEN' &&
    'message' in error
      ? { ...error, message: `${String(error.message)} (This used ${person}'s GitHub account.)` }
      : error
  )
  return JSON.stringify({ ...answer, errors })
}
