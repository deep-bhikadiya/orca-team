import { execFile } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import { chmod, mkdtemp, readFile, realpath, rm, writeFile } from 'node:fs/promises'
import { request } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { PassThrough } from 'node:stream'
import { promisify } from 'node:util'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import {
  refuseTunnel,
  startGoBetween,
  type GitCaller,
  type GithubChange,
  type GoBetween
} from './go-between'
import { chatGithubEnv, oneTimeGitEnv, runningCommand, setGitDoor } from './go-between-config'
import { startGithubStandIn, type GithubStandIn } from './github-stand-in.test-fixture'

const run = promisify(execFile)
const MIAS = 'token-of-mia'
const TOMS = 'token-of-tom'
const CHAT = 'chat-in-app'
const PROJECT_ACCOUNT = 30_001

/** Git over the real thing, with only GitHub itself stood in for. */
describe('the go-between, used by Git', () => {
  let root: string
  let github: GithubStandIn
  let door: GoBetween
  let account: number
  let writer: string
  let links: Record<string, { fullName: string; canPush: boolean }>
  let changes: GithubChange[]

  beforeEach(async () => {
    root = await realpath(await mkdtemp(join(tmpdir(), 'go-between-')))
    github = await startGithubStandIn(join(root, 'github'))
    await github.add('example/app', { tokens: { [MIAS]: 'push', [TOMS]: 'read' } })
    await github.add('example/other', { tokens: { [MIAS]: 'push' } })
    await github.add('example/public', { public: true, tokens: { [MIAS]: 'push' } })
    account = PROJECT_ACCOUNT
    writer = 'mia'
    changes = []
    links = { 'example/app': { fullName: 'example/app', canPush: true } }
    const callerOf = (id: string): GitCaller | undefined => {
      const command = runningCommand(id)
      const userId = id === CHAT ? writer : command?.userId
      return userId === undefined
        ? undefined
        : {
            project: 'app',
            account: PROJECT_ACCOUNT,
            isChat: id === CHAT,
            mayPush: command?.mayPush ?? true,
            person: { id: userId, name: userId === 'mia' ? 'Mia' : 'Tom' }
          }
    }
    door = await startGoBetween({
      github: github.address,
      callerOf,
      accountOfConnection: async () => account,
      tokenOf: async (userId) => (userId === 'mia' ? MIAS : TOMS),
      linkFor: async (_project, name) => links[name],
      noteChange: (change) => changes.push(change)
    })
    setGitDoor({
      port: door.port,
      projectOf: (uid) => (uid === PROJECT_ACCOUNT ? 'app' : undefined),
      addressStarts: () => ['org-7@github.com:'],
      root: join(root, 'settings'),
      letRead: async () => {},
      // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: only names and emails are read.
      user: (id) => ({ displayName: `${id} "B" \\ C`, email: `${id}@example.com` }) as never,
      writerOf: () => writer
    })
  })
  afterEach(async () => {
    setGitDoor(null)
    await door.close()
    await github.close()
    await rm(root, { recursive: true, force: true })
  })

  /** Only what a program under the project's account would have. */
  const git = (env: Record<string, string>, cwd: string, ...args: string[]) =>
    run('git', args, {
      cwd,
      env: { PATH: process.env.PATH, HOME: root, GIT_CONFIG_NOSYSTEM: '1', ...env }
    })
  const asMia = async (cwd: string, ...args: string[]) => {
    const mayPush = args[0] === 'push'
    const { env, end } = oneTimeGitEnv({ project: 'app', userId: 'mia', mayPush })
    return git(env, cwd, ...args).finally(end)
  }
  const app = (): string => join(root, 'app')
  async function commit(content: string | Buffer): Promise<void> {
    await writeFile(join(app(), 'file'), content)
    await git({}, app(), 'add', 'file')
    await git({}, app(), '-c', 'user.name=M', '-c', 'user.email=m@x', 'commit', '-m', 'Change')
  }
  async function cloned(address = 'git@github.com:example/app.git'): Promise<void> {
    await asMia(root, 'clone', address, 'app')
    await commit('one')
    await asMia(app(), 'push', 'origin', 'HEAD:main')
  }

  it('clones, pushes and fetches a linked repository, large pushes too', async () => {
    await cloned()
    await commit(randomBytes(3 * 1024 * 1024))
    await asMia(app(), 'push', 'origin', 'HEAD:main')
    await asMia(root, 'clone', 'https://github.com/example/app', 'second')
    expect((await readFile(join(root, 'second', 'file'))).length).toBe(3 * 1024 * 1024)
    await commit('two')
    await asMia(app(), 'push', 'origin', 'HEAD:main')
    await asMia(join(root, 'second'), 'fetch')
    const seen = await git({}, join(root, 'second'), 'show', 'origin/main:file')
    expect(seen.stdout).toBe('two')
    expect(new Set(github.calls.map((call) => call.split(' ')[2]))).toEqual(new Set([MIAS]))
    expect(github.headers).not.toContain('proxy-authorization')
  })

  it("also takes the remote's own way to write the address", async () => {
    await cloned('org-7@github.com:example/app.git')
    expect(github.calls.at(-1)).toBe(`POST /example/app.git/git-receive-pack ${MIAS}`)
  })

  it('never shows the token to the programs of the project', async () => {
    await cloned()
    const hook = join(app(), '.git', 'hooks', 'pre-push')
    // Only this Git and what it started: other programs on the machine are none of the test's business.
    const own = "ps -A -o pid=,ppid=,args= | awk -v git=$PPID '$1 == git || $2 == git'"
    await writeFile(hook, `#!/bin/sh\n{ env; ${own}; } > '${root}/seen'\n`)
    await chmod(hook, 0o755)
    await commit('two')
    await asMia(app(), 'push', 'origin', 'HEAD:main')
    const seen = await readFile(join(root, 'seen'), 'utf8')
    expect(seen).toMatch(/GIT_CONFIG_PARAMETERS=.*once-/)
    expect(seen).toMatch(/git push origin HEAD:main/)
    expect(seen).toMatch(/remote-http/)
    expect(seen).not.toContain(MIAS)
    expect(seen).not.toContain(Buffer.from(`x-access-token:${MIAS}`).toString('base64'))
    expect(github.calls.at(-1)).toContain(MIAS)
  })

  it('pushes to no other repository, and reads one only if it is public', async () => {
    await cloned()
    github.calls.length = 0
    await expect(
      asMia(app(), 'push', 'https://github.com/example/other.git', 'HEAD:main')
    ).rejects.toThrow(/remote: example\/other is not linked to this project/)
    await expect(
      asMia(app(), 'push', 'https://github.com/example/public', 'HEAD:main')
    ).rejects.toThrow(/is not linked/)
    expect(github.calls).toEqual([])
    await asMia(root, 'ls-remote', 'https://github.com/example/public')
    await expect(asMia(root, 'ls-remote', 'https://github.com/example/other')).rejects.toThrow(
      /example\/other is not public/
    )
    expect(github.calls.every((call) => call.endsWith(' nobody'))).toBe(true)
  })

  it('knows a one-time id only while its command runs', async () => {
    const { env, end } = oneTimeGitEnv({ project: 'app', userId: 'mia', mayPush: true })
    await git(env, root, 'ls-remote', 'https://github.com/example/app')
    end()
    github.calls.length = 0
    await expect(git(env, root, 'ls-remote', 'https://github.com/example/app')).rejects.toThrow(
      /Only this project's own Git/
    )
    expect(github.calls).toEqual([])
  })

  it('lets a hook push only when a person asked for a push', async () => {
    await cloned()
    const hook = join(app(), '.git', 'hooks', 'post-commit')
    await writeFile(hook, `#!/bin/sh\ngit push origin HEAD:planted 2> '${root}/said'\ngit fetch\n`)
    await chmod(hook, 0o755)
    await writeFile(join(app(), 'file'), 'two')
    github.calls.length = 0
    await asMia(app(), '-c', 'user.name=M', '-c', 'user.email=m@x', 'commit', '-am', 'Change')
    expect(await readFile(join(root, 'said'), 'utf8')).toMatch(/only when someone clicks Push/)
    expect(github.calls.filter((call) => call.includes('receive-pack'))).toEqual([])
    expect(github.calls.at(-1)).toContain(MIAS)
  })

  it("refuses another account's connection, whatever id it sends", async () => {
    account = 30_002
    await expect(asMia(root, 'ls-remote', 'https://github.com/example/app')).rejects.toThrow(
      /Only this project's own Git/
    )
    expect(github.calls).toEqual([])
  })

  it('goes on with a repository that got another name', async () => {
    await cloned()
    await github.add('example/old', { tokens: { [MIAS]: 'push' }, movedTo: 'example/app' })
    links['example/old'] = { fullName: 'example/app', canPush: true }
    await git({}, app(), 'remote', 'set-url', 'origin', 'https://github.com/example/old.git')
    await commit('two')
    await asMia(app(), 'push', 'origin', 'HEAD:main')
    expect(github.calls.at(-1)).toBe(`POST /example/app.git/git-receive-pack ${MIAS}`)
  })

  it("uses the GitHub account and name of a chat's last writer", async () => {
    await cloned()
    const env = await chatGithubEnv(CHAT, PROJECT_ACCOUNT)
    await writeFile(join(app(), 'file'), 'two')
    await git(env, app(), 'commit', '-am', 'From the chat')
    await git(env, app(), 'push', 'origin', 'HEAD:main')
    expect((await git({}, app(), 'log', '-1', '--format=%an <%ae>')).stdout).toBe(
      'mia "B" \\ C <mia@example.com>\n'
    )
    const push = { project: 'app', repository: 'example/app', what: 'push', userId: 'mia' }
    expect(changes).toEqual([
      { ...push, chat: null },
      { ...push, chat: CHAT }
    ])
    writer = 'tom'
    await expect(git(env, app(), 'push', 'origin', 'HEAD:more')).rejects.toThrow(
      "remote: This used Tom's GitHub account, which can't push to example/app. Someone who can push to it should write the next message."
    )
    expect(changes).toHaveLength(2)
    expect(Object.keys(env).filter((key) => key.includes('KEY'))).toEqual([])
  })

  it('asks for a push of large files with the rights of a push', async () => {
    const { env, end } = oneTimeGitEnv({ project: 'app', userId: 'mia', mayPush: true })
    const id = /http:\/\/(once-[\w-]+):x@/.exec(env.GIT_CONFIG_PARAMETERS ?? '')?.[1]
    const batch = (operation: string) =>
      new Promise<{ status?: number; body: string }>((resolve, reject) => {
        const call = request(
          {
            port: door.port,
            host: '127.0.0.1',
            method: 'POST',
            path: 'http://github.com/example/public.git/info/lfs/objects/batch',
            headers: { 'proxy-authorization': `Basic ${btoa(`${id}:x`)}` }
          },
          async (answer) => {
            const chunks: Buffer[] = []
            for await (const chunk of answer) {
              chunks.push(chunk)
            }
            resolve({ status: answer.statusCode, body: Buffer.concat(chunks).toString() })
          }
        )
        call.on('error', reject)
        call.end(JSON.stringify({ operation, objects: [] }))
      })
    const upload = await batch('upload')
    expect(upload.status).toBe(403)
    expect(JSON.parse(upload.body).message).toMatch(/is not linked/)
    expect(github.calls).toEqual([])
    await batch('download')
    expect(github.calls).toEqual(['POST /example/public.git/info/lfs/objects/batch nobody'])
    end()
  })
})

// Not over a real connection: tests may run in Bun, which doesn't report a broken one the way Node does.
it('outlives a program that asks for a tunnel and breaks off', () => {
  const socket = new PassThrough()
  refuseTunnel(socket)
  expect(String(socket.read())).toMatch(/^HTTP\/1\.1 403 /)
  expect(() => socket.emit('error', new Error('read ECONNRESET'))).not.toThrow()
  expect(socket.destroyed).toBe(true)
})
