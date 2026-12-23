// A stand-in for github.com on this machine: real repositories behind Git's own web server, opened by token.
import { execFile, spawn } from 'node:child_process'
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http'
import { mkdir } from 'node:fs/promises'
import { join } from 'node:path'
import { promisify } from 'node:util'

type Rights = 'read' | 'push'
type Repository = { public?: boolean; tokens: Record<string, Rights>; movedTo?: string }

export type GithubStandIn = {
  address: string
  /** `<method> <path> <token>` of every call. */
  calls: string[]
  /** Every header name it was sent. */
  headers: Set<string>
  add: (name: string, repository: Repository) => Promise<void>
  close: () => Promise<void>
}

const run = promisify(execFile)

export async function startGithubStandIn(root: string): Promise<GithubStandIn> {
  const known = new Map<string, Repository>()
  const calls: string[] = []
  const headers = new Set<string>()
  const { stdout } = await run('git', ['--exec-path'])
  const backend = join(stdout.trim(), 'git-http-backend')

  const server = createServer((request, response) => {
    const url = new URL(request.url ?? '', 'http://stand-in')
    const name = url.pathname
      .split('/')
      .slice(1, 3)
      .join('/')
      .replace(/\.git$/, '')
    const basic = /^Basic (.+)$/.exec(request.headers.authorization ?? '')?.[1]
    const token = basic && Buffer.from(basic, 'base64').toString().replace('x-access-token:', '')
    Object.keys(request.headers).forEach((header) => headers.add(header))
    calls.push(`${request.method} ${url.pathname}${url.search} ${token ?? 'nobody'}`)
    const repository = known.get(name)
    const rights = token ? repository?.tokens[token] : undefined
    const pushes = url.pathname.endsWith('receive-pack') || url.search.endsWith('receive-pack')
    if (!repository || (!repository.public && !rights)) {
      response.writeHead(token ? 404 : 401, { 'www-authenticate': 'Basic realm="GitHub"' }).end()
    } else if (repository.movedTo) {
      response
        .writeHead(301, {
          location: `${address}${url.pathname.replace(name, repository.movedTo)}${url.search}`
        })
        .end()
    } else if (pushes && rights !== 'push') {
      response.writeHead(403).end('Permission denied.')
    } else {
      serve(request, response, url)
    }
  })

  function serve(request: IncomingMessage, response: ServerResponse, url: URL): void {
    const child = spawn(backend, {
      env: {
        PATH: process.env.PATH,
        GIT_PROJECT_ROOT: root,
        GIT_HTTP_EXPORT_ALL: '1',
        REMOTE_USER: 'someone',
        REQUEST_METHOD: request.method,
        PATH_INFO: url.pathname,
        QUERY_STRING: url.search.slice(1),
        CONTENT_TYPE: request.headers['content-type'] ?? '',
        GIT_PROTOCOL: String(request.headers['git-protocol'] ?? ''),
        HTTP_CONTENT_ENCODING: String(request.headers['content-encoding'] ?? '')
      }
    })
    request.pipe(child.stdin)
    child.stdin.on('error', () => {})
    const chunks: Buffer[] = []
    child.stdout.on('data', (chunk: Buffer) => chunks.push(chunk))
    child.on('close', () => {
      const all = Buffer.concat(chunks)
      const end = all.indexOf('\r\n\r\n')
      const given = all
        .subarray(0, end)
        .toString()
        .split('\r\n')
        .map((line) => line.split(': '))
      const status = given.find(([key]) => key === 'Status')?.[1] ?? '200'
      response.writeHead(
        Number.parseInt(status, 10),
        Object.fromEntries(given.filter(([key]) => key !== 'Status'))
      )
      response.end(all.subarray(end + 4))
    })
  }

  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  const listening = server.address()
  const address = `http://127.0.0.1:${typeof listening === 'object' ? listening?.port : ''}`
  return {
    address,
    calls,
    headers,
    async add(name, repository) {
      known.set(name, repository)
      if (!repository.movedTo) {
        const folder = join(root, `${name}.git`)
        await mkdir(folder, { recursive: true })
        await run('git', ['init', '--bare', '--initial-branch=main', folder])
      }
    },
    close: () =>
      new Promise((resolve) => {
        server.close(() => resolve())
        server.closeAllConnections()
      })
  }
}
