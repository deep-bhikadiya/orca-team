// Orca Team: stands between a project's Git and GitHub. Git asks here without a token; this checks who is
// asking and for what, adds the right person's token and passes everything on as it comes.
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http'
import * as http from 'node:http'
import * as https from 'node:https'
import type { Socket } from 'node:net'
import { pipeline, type Duplex } from 'node:stream'
import {
  changesLargeFiles,
  decide,
  explainRefusal,
  missingAccount,
  readGitRequest,
  UNREACHABLE,
  type Linked,
  type UsedAccount
} from './go-between-rules'
import { admit, readSentBody, refusedSince, watchSentBody } from './go-between-admission'
import { passedOn, returned } from './go-between-headers'

/** Whoever a call's id stands for. */
export type GitCaller = {
  project: string
  /** The project's account: the id counts only when it comes from there. */
  account: number
  /** Whose GitHub is used; null for nobody's. */
  person: { id: string; name: string } | null
  isChat: boolean
  /** False for a command that only runs the project's hooks: whoever started it asked for no push. */
  mayPush: boolean
  /** Why it may not use GitHub now. */
  refuse?: string
}

export type GoBetweenDeps = {
  /** Asked for every call, so an id ends as soon as its chat, its command or its person's access does. */
  callerOf: (id: string) => GitCaller | undefined
  accountOfConnection: (clientPort: number, serverPort: number) => Promise<number | undefined>
  tokenOf: (userId: string) => Promise<string | undefined>
  linkFor: (
    project: string,
    repository: string,
    account: { userId: string; token: string } | undefined
  ) => Promise<Linked | undefined>
  /** Told once GitHub has taken a change. */
  noteChange: (change: GithubChange) => void
  /** Only tests use another. */
  github?: string
}

export type GithubChange = {
  userId: string
  project: string
  repository: string
  /** The chat that asked for it; null for a command of Orca's. */
  chat: string | null
  /** `push`, or what a call to GitHub changed. */
  what: string
}

export type GoBetween = { port: number; close: () => Promise<void> }

const NOT_YOURS = "Only this project's own Git commands and chats can use GitHub here."
const ONLY_PUSH =
  'Orca pushes here only when someone clicks Push, not from a hook of another Git command.'
const LARGE_FILE_CALL = /\/info\/lfs\//
/** The tool asks for a hundred files at a time, far below this. */
const MAX_LARGE_FILE_LIST = 4 * 1024 * 1024

export async function startGoBetween(deps: GoBetweenDeps): Promise<GoBetween> {
  const accounts = new WeakMap<Socket, Promise<number | undefined>>()
  const accountOf = (socket: Socket): Promise<number | undefined> => {
    const known =
      accounts.get(socket) ??
      deps.accountOfConnection(socket.remotePort ?? 0, socket.localPort ?? 0)
    accounts.set(socket, known)
    return known
  }
  const server = createServer((request, response) => {
    answer(deps, accountOf, request, response).catch((error: unknown) => {
      console.warn('[team] a Git call to GitHub failed:', error)
      refuse(request, response, UNREACHABLE, 502)
    })
  })
  // A large push may take as long as it needs.
  server.requestTimeout = 0
  server.on('connect', (_request, socket) => refuseTunnel(socket))
  await new Promise<void>((resolve, reject) => {
    server.once('error', reject)
    server.listen(0, '127.0.0.1', resolve)
  })
  const address = server.address()
  server.unref()
  return {
    port: typeof address === 'object' && address ? address.port : 0,
    close: () =>
      new Promise((resolve) => {
        server.close(() => resolve())
        server.closeAllConnections()
      })
  }
}

/** Git never asks for a tunnel here, but any program can. */
export function refuseTunnel(socket: Duplex): void {
  // Node takes its own listener off first, and an error that nobody listens to stops the whole server.
  socket.on('error', () => socket.destroy())
  socket.end('HTTP/1.1 403 Forbidden\r\nConnection: close\r\n\r\n', () => socket.destroy())
}

async function answer(
  deps: GoBetweenDeps,
  accountOf: (socket: Socket) => Promise<number | undefined>,
  request: IncomingMessage,
  response: ServerResponse
): Promise<void> {
  const id = idIn(request.headers['proxy-authorization'])
  const account = await accountOf(request.socket)
  const admittedNow = (): ReturnType<typeof admit> =>
    admit(id === undefined ? undefined : deps.callerOf(id), account, NOT_YOURS)
  const early = admittedNow()
  if ('refuse' in early) {
    return refuse(request, response, early.refuse)
  }
  const asked = readGitRequest(request.method ?? '', request.url ?? '')
  if ('refuse' in asked) {
    return refuse(request, response, asked.refuse)
  }
  const body =
    asked.writes === 'in-body' ? await readSentBody(request, MAX_LARGE_FILE_LIST) : undefined
  // Only now: until all of it was here, a program could have kept a call of an earlier writer's open.
  const admitted = admittedNow()
  if ('refuse' in admitted) {
    return refuse(request, response, admitted.refuse)
  }
  const { caller } = admitted
  const call = {
    repository: asked.repository,
    writes:
      asked.writes === 'in-body' ? changesLargeFiles(body?.toString('utf8') ?? '') : asked.writes
  }
  if (call.writes && !caller.mayPush) {
    return refuse(request, response, ONLY_PUSH)
  }
  const { person, project, isChat } = caller
  const token = person ? await deps.tokenOf(person.id) : undefined
  const link = await deps.linkFor(
    project,
    asked.repository,
    person && token ? { userId: person.id, token } : undefined
  )
  const decision = decide(call, link)
  if ('refuse' in decision) {
    return refuse(request, response, decision.refuse)
  }
  const used: UsedAccount = { person: person?.name ?? null, hasToken: token !== undefined, isChat }
  if (call.writes && !token) {
    return refuse(request, response, missingAccount(call, used))
  }
  const refusedNow = (): string | undefined => refusedSince(caller, admittedNow())
  // Looking up the link may have taken a while.
  const refusal = refusedNow()
  if (refusal !== undefined) {
    return refuse(request, response, refusal)
  }
  const headers = passedOn(request, PASSED_ON)
  if (decision.use === 'token' && token) {
    headers.authorization = `Basic ${Buffer.from(`x-access-token:${token}`).toString('base64')}`
  }
  forward(new URL(asked.target, deps.github ?? 'https://github.com'), {
    request,
    response,
    headers,
    body,
    accepted: () => {
      if (person && id !== undefined && isPush(asked.target, request)) {
        const { repository } = asked
        deps.noteChange({
          userId: person.id,
          project,
          repository,
          chat: isChat ? id : null,
          what: 'push'
        })
      }
    },
    refusedNow,
    explain: (status) => explainRefusal(status, call, link !== undefined, used)
  })
}

/** Before a large push Git sends four empty bytes, to see whether it may. */
const isPush = (target: string, { method, headers }: IncomingMessage): boolean =>
  method === 'POST' && target.endsWith('/git-receive-pack') && headers['content-length'] !== '4'

function idIn(header: string | undefined): string | undefined {
  const [, sent] = /^Basic ([\w+/=]+)$/i.exec(header ?? '') ?? []
  return sent && Buffer.from(sent, 'base64').toString('utf8').split(':')[0]
}

/** Never a sign-in that Git found in the project's own settings. */
const PASSED_ON = [
  'accept',
  'accept-encoding',
  'accept-language',
  'content-encoding',
  'content-length',
  'content-type',
  'git-protocol',
  'user-agent'
]

type Exchange = {
  request: IncomingMessage
  response: ServerResponse
  headers: Record<string, string>
  body: Buffer | undefined
  accepted: () => void
  refusedNow: () => string | undefined
  explain: (status: number) => string | undefined
}

function forward(
  target: URL,
  { request, response, headers, body, accepted, refusedNow, explain }: Exchange
): void {
  const { request: open } = target.protocol === 'http:' ? http : https
  // A connection of its own: GitHub may be closing a kept one just as a push starts on it.
  const github = open(target, { method: request.method, headers, agent: false }, (answered) => {
    const status = answered.statusCode ?? 502
    const sentence = explain(status)
    if (sentence) {
      answered.resume()
      return refuse(request, response, sentence)
    }
    if (status === 200) {
      accepted()
    }
    response.writeHead(status, backHere(answered, target))
    pipeline(answered, response, () => {})
  })
  github.on('error', () => refuse(request, response, UNREACHABLE, 502))
  // Git is gone, or has its answer: nothing more to send.
  response.on('close', () => github.destroy())
  if (body || request.method === 'GET') {
    github.end(body)
  } else {
    request.pipe(github)
    watchSentBody(request, response, refusedNow, (sentence) => refuse(request, response, sentence))
  }
}

/** A renamed repository: Git must come back here with the new name, not go to GitHub by itself. */
function backHere(answered: IncomingMessage, target: URL): Record<string, string | string[]> {
  const headers = returned(answered)
  if (typeof headers.location === 'string' && headers.location.startsWith(`${target.origin}/`)) {
    headers.location = `http://github.com${headers.location.slice(target.origin.length)}`
  }
  return headers
}

/** Git prints a plain text as "remote: …". The large-file tool wants its own form. */
function refuse(
  request: IncomingMessage,
  response: ServerResponse,
  sentence: string,
  status = 403
): void {
  if (response.headersSent || response.destroyed) {
    response.destroy()
    return
  }
  const forLargeFiles = LARGE_FILE_CALL.test(request.url ?? '')
  response.writeHead(status, {
    'content-type': forLargeFiles
      ? 'application/vnd.git-lfs+json; charset=utf-8'
      : 'text/plain; charset=utf-8',
    'cache-control': 'no-store'
  })
  response.end(forLargeFiles ? JSON.stringify({ message: sentence }) : `${sentence}\n`)
  request.resume()
}
