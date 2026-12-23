import { execFile } from 'node:child_process'
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { createServer, request, type ClientRequest, type Server } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { promisify } from 'node:util'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createGhDoor, type GhDoor } from './gh-door'
import type { GithubChange } from './go-between'
import { chatGithubEnv, setGitDoor } from './go-between-config'

const run = promisify(execFile)
const hasGh = await run('gh', ['--version']).then(
  () => true,
  () => false
)
const CHAT = 'chat:in/app'
const ACCOUNT = 30_001
const TOKEN = 'token-of-mia'

type Answer = {
  status?: number
  body?: unknown
  headers?: Record<string, string>
  /** What happens at GitHub before it answers. */
  first?: () => Promise<void> | void
}
type Call = { asked: string; token: string | undefined; body: string }

const listening = async (server: Server): Promise<string> => {
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  const address = server.address()
  return `http://127.0.0.1:${typeof address === 'object' ? address?.port : ''}`
}

describe('gh in a chat', () => {
  let root: string
  let door: GhDoor
  let servers: Server[]
  let env: Record<string, string>
  let calls: Call[]
  let changes: GithubChange[]
  /** What GitHub says, by method and path. */
  let github: Record<string, Answer>
  let person: { id: string; name: string } | null
  let canPush: boolean
  let account: number
  let refuse: string | undefined
  /** Said instead of what an id belongs to. */
  let lookup: Answer | undefined
  let lookedUp: () => void
  let socketPath: string
  let headers: Record<string, string>

  beforeEach(async () => {
    root = await mkdtemp(join(tmpdir(), 'gh-'))
    calls = []
    changes = []
    person = { id: 'mia', name: 'Mia' }
    canPush = true
    account = ACCOUNT
    refuse = undefined
    lookup = undefined
    lookedUp = () => {}
    github = { 'GET /repos/example/app': { body: { id: 1, temp_clone_token: 'secret' } } }
    const standIn = () =>
      createServer(async (asked, answer) => {
        const chunks: Buffer[] = []
        try {
          for await (const chunk of asked) {
            chunks.push(chunk)
          }
        } catch {
          // The door ended the call halfway.
          return
        }
        const { method, url, headers } = asked
        const body = Buffer.concat(chunks).toString()
        calls.push({ asked: `${method} ${url}`, token: headers.authorization, body })
        const looksUp = url === '/graphql' && body.includes('RepositoryNode')
        const ids = looksUp ? JSON.parse(body).variables.ids : []
        const nodes = ids.map((id: string) => ({
          repository: { databaseId: id === 'PR_7' ? 1 : 2 }
        }))
        const said: Answer = looksUp
          ? (lookup ?? { body: { data: { nodes } }, first: lookedUp })
          : (github[`${method} ${url}`] ?? { status: 404, body: { message: 'Not Found' } })
        await said.first?.()
        answer.writeHead(said.status ?? 200, {
          'content-type': 'application/json',
          ...said.headers
        })
        const isWritten = typeof said.body === 'string' || Buffer.isBuffer(said.body)
        answer.end(isWritten ? said.body : JSON.stringify(said.body))
      })
    servers = [standIn(), standIn()]
    const [api = '', storage = ''] = await Promise.all(servers.map(listening))
    github['GET /repos/example/app/actions/runs/5/logs'] = {
      status: 302,
      headers: { location: `${storage}/logs?pass=1` }
    }
    github['GET /logs?pass=1'] = { body: 'all the logs', headers: { 'content-type': 'text/plain' } }
    const link = () => ({ fullName: 'example/app', canPush, repoId: 1 })
    door = createGhDoor({
      api,
      uploads: api,
      callerOf: (id) =>
        id === CHAT
          ? { project: 'app', account, person, refuse, isChat: true, mayPush: true }
          : undefined,
      tokenOf: async () => TOKEN,
      linkFor: async (_project, name) => (name === 'example/app' ? link() : undefined),
      linkOf: async (_project, repoId) => (repoId === 1 ? link() : undefined),
      noteChange: (change) => changes.push(change)
    })
    setGitDoor({
      port: 1,
      projectOf: () => 'app',
      addressStarts: () => [],
      root,
      letRead: async () => {},
      openGh: door.open,
      user: () => undefined,
      writerOf: () => 'mia'
    })
    env = await chatGithubEnv(CHAT, ACCOUNT)
    // As gh does: over the socket and with the token that its settings name.
    const settings = await readFile(join(env.GH_CONFIG_DIR ?? '', 'config.yml'), 'utf8')
    const hosts = await readFile(join(env.GH_CONFIG_DIR ?? '', 'hosts.yml'), 'utf8')
    socketPath = /http_unix_socket: "(.+)"/.exec(settings)?.[1] ?? ''
    const token = /oauth_token: "(.+)"/.exec(hosts)?.[1]
    headers = { host: 'api.github.com', authorization: `token ${token}` }
  })
  afterEach(async () => {
    setGitDoor(null)
    await door.close()
    for (const server of servers) {
      server.closeAllConnections()
      server.close()
    }
    await rm(root, { recursive: true, force: true })
  })

  type Said = { status: number | undefined; bytes: Buffer; text: string; message?: unknown }
  /** Asks, but leaves it to `send` to send the body. */
  const asking = (
    method: string,
    path: string,
    host: string,
    send: (call: ClientRequest) => void
  ): Promise<Said> =>
    new Promise((resolve, reject) => {
      const options = { socketPath, method, path, headers: { ...headers, host } }
      const call = request(options, async (answer) => {
        const chunks: Buffer[] = []
        for await (const chunk of answer) {
          chunks.push(chunk)
        }
        const bytes = Buffer.concat(chunks)
        const text = bytes.toString()
        const isJson = answer.headers['content-type']?.startsWith('application/json')
        const message = isJson && JSON.parse(text).message
        resolve({ status: answer.statusCode, bytes, text, message })
      })
      call.on('error', reject)
      send(call)
    })
  const ask = (
    method: string,
    path: string,
    { body, host = 'api.github.com' }: { body?: unknown; host?: string } = {}
  ): Promise<Said> =>
    asking(method, path, host, (call) =>
      call.end(typeof body === 'string' || body === undefined ? body : JSON.stringify(body))
    )
  const askGraphql = async (query: string) =>
    JSON.parse((await ask('POST', '/graphql', { body: { query } })).text)
  const COMMENT = (id: string): string =>
    `mutation { addComment(input: { subjectId: "${id}", body: "hi" }) { clientMutationId } }`

  it("uses the last writer's token for a linked repository, and shows no token", async () => {
    const { status, text } = await ask('GET', '/repos/example/app')
    expect({ status, text }).toEqual({ status: 200, text: '{"id":1}' })
    expect(calls).toEqual([{ asked: 'GET /repos/example/app', token: `Bearer ${TOKEN}`, body: '' }])
    expect(env).toMatchObject({ GH_TOKEN: '', GITHUB_TOKEN: '' })
  })

  it('gives a chat its settings when it is started twice at once', async () => {
    const starts = Array.from({ length: 8 }, () => chatGithubEnv(CHAT, ACCOUNT))
    expect(await Promise.all(starts)).toEqual(starts.map(() => env))
  })

  it('tells who the person is, not their address', async () => {
    github['GET /user'] = { body: { login: 'mia', email: 'mia@example.com', plan: {} } }
    expect((await ask('GET', '/user')).text).toBe('{"login":"mia"}')
  })

  it('shows what holds more than that in no form but JSON', async () => {
    const script = { body: 'x({"email":"mia@example.com"})' }
    const headers = { 'content-type': 'application/javascript; charset=utf-8' }
    github['GET /user'] = { ...script, headers }
    github['GET /repos/example/app'] = { body: 'x({"temp_clone_token":"secret"})', headers }
    for (const path of ['/user', '/repos/example/app']) {
      expect(await ask('GET', path)).toMatchObject({
        status: 403,
        message: expect.stringContaining('Ask for it as JSON')
      })
    }
  })

  it('leaves a file as it is, whatever it holds', async () => {
    const bytes = Buffer.from([0x89, 0x50, 0xff, 0xfe, 0, ...Buffer.from('"temp_clone_token"')])
    github['GET /repos/example/app/contents/a.png'] = {
      body: bytes,
      headers: { 'content-type': 'application/vnd.github.raw+json; charset=utf-8' }
    }
    expect((await ask('GET', '/repos/example/app/contents/a.png')).bytes).toEqual(bytes)
  })

  it('acts as whoever wrote last once all of a call is here', async () => {
    const path = '/repos/example/app/issues'
    const late = (change: () => void) =>
      asking('POST', path, 'api.github.com', (call) => {
        call.write('{"title":')
        // Long enough for the door to have started on it.
        setTimeout(() => {
          change()
          call.end('"T"}')
        }, 100)
      })
    github[`POST ${path}`] = { status: 201, body: {} }
    await late(() => (person = { id: 'sam', name: 'Sam' }))
    expect(changes.map(({ userId }) => userId)).toEqual(['sam'])
    const { message } = await late(() => (refuse = 'Sam no longer has this project.'))
    expect(message).toBe('Sam no longer has this project.')
    expect(calls).toHaveLength(1)
  })

  it("ends a release file that is held open once its writer doesn't count", async () => {
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] })
    try {
      const path = '/repos/example/app/releases/3/assets?name=a'
      const said = asking('POST', path, 'uploads.github.com', (call) => {
        call.write('half of it')
        setTimeout(() => {
          refuse = 'Mia no longer has this project.'
          vi.advanceTimersByTime(5000)
        }, 100)
      })
      expect(await said).toMatchObject({ status: 403, message: refuse })
      expect([calls, changes]).toEqual([[], []])
    } finally {
      vi.useRealTimers()
    }
  })

  it('drops a change when someone else writes while its ids are looked up', async () => {
    lookedUp = () => (person = { id: 'sam', name: 'Sam' })
    const { errors } = await askGraphql(COMMENT('PR_7'))
    expect(errors[0].message).toMatch(/^Someone else wrote in this chat/)
    expect(calls).toHaveLength(1)
  })

  it('compares with no fork that is not linked', async () => {
    const { message } = await ask('GET', '/repos/example/app/compare/main...mia:other:secret')
    expect(message).toMatch(/^"mia:other:secret" is a branch of a repository that is not linked/)
    const body = { title: 'T', base: 'main', head: 'mia:secret' }
    expect(await ask('POST', '/repos/example/app/pulls', { body })).toMatchObject({ status: 403 })
    expect(calls).toEqual([])
  })

  it('asks as nobody for a repository that is not linked, and changes nothing there', async () => {
    const { message } = await ask('GET', '/repos/example/other/issues')
    expect(message).toMatch(/^Not Found\. example\/other is not linked to this project/)
    expect(calls.map(({ token }) => token)).toEqual([undefined])
    const refused = await ask('POST', '/repos/example/other/issues', { body: { title: 'T' } })
    expect(refused).toMatchObject({ status: 403, message: expect.stringMatching(/is not linked/) })
    expect(calls).toHaveLength(1)
  })

  it("refuses another project's account, whatever chat it names", async () => {
    account = 30_002
    expect((await ask('GET', '/repos/example/app')).message).toMatch(/Only this project's own/)
    expect(calls).toEqual([])
  })

  it('fetches logs from where GitHub keeps them, without the token', async () => {
    expect((await ask('GET', '/repos/example/app/actions/runs/5/logs')).text).toBe('all the logs')
    expect(calls.map(({ token }) => token)).toEqual([`Bearer ${TOKEN}`, undefined])
  })

  it('records what was changed, once GitHub took it', async () => {
    const file = '/repos/example/app/releases/3/assets?name=a'
    github[`POST ${file}`] = { status: 201, body: {} }
    await ask('POST', file, { host: 'uploads.github.com', body: 'not JSON' })
    expect(calls.at(-1)?.body).toBe('not JSON')
    await ask('POST', '/repos/example/app/issues', { body: { title: 'refused by GitHub' } })
    github['POST /graphql'] = { body: { data: { addComment: { clientMutationId: null } } } }
    await askGraphql(COMMENT('PR_7'))
    github['POST /graphql'] = { body: { data: { addComment: null }, errors: [{ message: 'no' }] } }
    await askGraphql(COMMENT('PR_7'))
    const change = { userId: 'mia', project: 'app', repository: 'example/app', chat: CHAT }
    expect(changes).toEqual([
      { ...change, what: 'POST /repos/example/app/releases/3/assets' },
      { ...change, what: 'addComment' }
    ])
  })

  it('records a change also when nobody waits for its answer, or none comes', async () => {
    const path = '/repos/example/app/issues'
    let hangUp = (): void => {}
    github[`POST ${path}`] = {
      status: 201,
      body: {},
      first: async () => {
        hangUp()
        // Until the door has seen it.
        await new Promise((resolve) => setTimeout(resolve, 100))
      }
    }
    const left = asking('POST', path, 'api.github.com', (call) => {
      hangUp = () => call.destroy()
      call.end('{"title":"T"}')
    })
    await expect(left).rejects.toThrow()
    await vi.waitFor(() => expect(changes.map(({ what }) => what)).toEqual([`POST ${path}`]))
    github[`POST ${path}`] = { first: () => servers[0]?.closeAllConnections() }
    expect(await ask('POST', path, { body: { title: 'T' } })).toMatchObject({ status: 502 })
    expect(changes.at(-1)?.what).toBe(`POST ${path} (not confirmed by GitHub)`)
  })

  it('looks up what a change names before it asks for the change', async () => {
    const { errors } = await askGraphql(COMMENT('PR_of_another'))
    expect(errors[0].message).toMatch(/not in a repository linked to this project/)
    expect(calls).toHaveLength(1)
    expect(calls[0]?.body).toContain('RepositoryNode')
  })

  it("says whose account GitHub refused, and leaves GitHub's limits to it", async () => {
    const refused = { status: 403, body: { message: 'Must have admin rights.' } }
    github['PATCH /repos/example/app/issues/7'] = refused
    expect((await ask('PATCH', '/repos/example/app/issues/7', { body: {} })).message).toBe(
      "This used Mia's GitHub account. GitHub said: Must have admin rights."
    )
    github['GET /repos/example/app'] = { ...refused, headers: { 'x-ratelimit-remaining': '0' } }
    expect((await ask('GET', '/repos/example/app')).message).toBe('Must have admin rights.')
    github['POST /graphql'] = { body: { errors: [{ type: 'FORBIDDEN', message: 'No.' }] } }
    expect((await askGraphql(COMMENT('PR_7'))).errors[0].message).toBe(
      "No. (This used Mia's GitHub account.)"
    )
  })

  it('says that a person has to connect their account again', async () => {
    const ended = { status: 401, body: { message: 'Bad credentials' } }
    github['GET /user'] = ended
    github['POST /graphql'] = ended
    const sentence = /^GitHub no longer accepts the account that Mia connected/
    expect((await ask('GET', '/user')).message).toMatch(sentence)
    expect((await askGraphql('{ viewer { login } }')).errors[0].message).toMatch(sentence)
    lookup = ended
    expect((await askGraphql(COMMENT('PR_7'))).errors[0].message).toMatch(sentence)
  })

  it('has nobody to ask as after a message of no person', async () => {
    person = null
    const { errors } = await askGraphql('{ viewer { login } }')
    expect(errors[0].message).toMatch(/was not written by a person/)
    expect(calls).toEqual([])
  })

  it.runIf(hasGh)(
    'gives gh all it needs, and gh prints a refusal as a sentence',
    async () => {
      const gh = (...args: string[]) =>
        run('gh', args, {
          cwd: root,
          // Whatever doesn't take the socket finds a closed door.
          env: { PATH: process.env.PATH, HOME: root, HTTPS_PROXY: 'http://127.0.0.1:9', ...env }
        })
      github['POST /graphql'] = { body: { data: { repository: { name: 'app', owner: {} } } } }
      const seen = await gh('repo', 'view', 'example/app', '--json', 'name')
      expect(seen.stdout).toBe('{"name":"app"}\n')
      canPush = false
      await writeFile(join(root, 'a.txt'), 'a')
      // gh asks for a draft of that name at the same time.
      github['POST /graphql'] = { body: { data: { repository: { release: null } } } }
      github['GET /repos/example/app/releases/tags/v1'] = {
        body: {
          upload_url: 'https://uploads.github.com/repos/example/app/releases/3/assets{?name}'
        }
      }
      const readOnly = /This project may only read example\/app\. Someone who can push to it/
      await expect(
        gh('release', 'upload', 'v1', join(root, 'a.txt'), '-R', 'example/app')
      ).rejects.toThrow(readOnly)
      await expect(gh('repo', 'view', 'example/other', '--json', 'name')).rejects.toThrow(
        /^Command failed.*\nGraphQL: example\/other is not linked to this project/
      )
      expect(calls.every(({ token }) => token === `Bearer ${TOKEN}`)).toBe(true)
      // Starting gh three times takes long on a busy machine.
    },
    30_000
  )
})
