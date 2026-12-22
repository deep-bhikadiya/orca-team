import { spawn } from 'node:child_process'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { createServer as createHttpServer } from 'node:http'
import { createServer as createSocketServer } from 'node:net'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'

const SCRIPT = resolve(import.meta.dirname, '../../docker/orca-team/orca-team.mjs')
const PASSWORD = 'correct horse battery'

// The script only ever runs in the Linux image, and it talks to a unix socket.
describe.skipIf(process.platform === 'win32')('orca-team owner commands', () => {
  let profile
  let http
  let socket
  let setUp
  let posted
  let calls
  let answer

  beforeEach(async () => {
    profile = mkdtempSync(join(tmpdir(), 'orca-team-'))
    setUp = false
    posted = []
    calls = []
    answer = () => ({ ok: true, result: {} })
    http = createHttpServer(async (request, response) => {
      let body = ''
      for await (const chunk of request) {
        body += chunk
      }
      const reply = (status, value) => {
        response.writeHead(status, { 'content-type': 'application/json' })
        response.end(JSON.stringify(value))
      }
      if (request.url === '/team/api/status') {
        return reply(200, { teamMode: true, setUp })
      }
      const input = JSON.parse(body)
      posted.push({ url: request.url, input })
      reply(201, { user: { id: 'u1', email: input.email.toLowerCase(), role: 'owner' } })
    })
    socket = createSocketServer((client) => {
      client.on('error', () => {})
      client.on('data', (chunk) => {
        const request = JSON.parse(chunk.toString())
        calls.push(request)
        client.write(`${JSON.stringify({ id: request.id, ...answer(request) })}\n`)
      })
    })
    const endpoint = join(profile, 's')
    await new Promise((done) => http.listen(0, '127.0.0.1', done))
    await new Promise((done) => socket.listen(endpoint, done))
    writeFileSync(
      join(profile, 'orca-runtime.json'),
      JSON.stringify({
        authToken: 'local-token',
        transports: [
          { kind: 'unix', endpoint },
          { kind: 'websocket', endpoint: `ws://0.0.0.0:${http.address().port}` }
        ]
      })
    )
  })

  afterEach(async () => {
    await Promise.all([http, socket].map((server) => new Promise((done) => server.close(done))))
    rmSync(profile, { recursive: true, force: true })
  })

  function run(args, input = '') {
    return new Promise((done, fail) => {
      const child = spawn('node', [SCRIPT, ...args], {
        env: { ...process.env, ORCA_USER_DATA_PATH: profile }
      })
      let stdout = ''
      let stderr = ''
      child.stdout.on('data', (chunk) => (stdout += chunk))
      child.stderr.on('data', (chunk) => (stderr += chunk))
      child.on('error', fail)
      child.on('close', (code) => done({ code, stdout, stderr }))
      child.stdin.on('error', () => {})
      child.stdin.end(input)
    })
  }

  const setUpOwner = (email, input) =>
    run(['setup-owner', '--email', email, '--name', 'Owner', '--password-stdin'], input)

  it('creates the owner from a piped password without printing it', async () => {
    const result = await setUpOwner('Owner@Example.com', `${PASSWORD}\n`)
    expect(result).toEqual({ code: 0, stdout: 'Owner created: owner@example.com\n', stderr: '' })
    expect(posted).toEqual([
      {
        url: '/team/api/setup-owner',
        input: { email: 'Owner@Example.com', displayName: 'Owner', password: PASSWORD }
      }
    ])
  })

  it('refuses a weak password, a bad email and a second owner before creating anything', async () => {
    expect((await setUpOwner('owner@example.com', 'short')).stderr).toBe(
      'The password needs at least 10 characters.\n'
    )
    expect((await setUpOwner('owner', PASSWORD)).stderr).toBe(
      'That is not a valid email address.\n'
    )
    setUp = true
    const second = await setUpOwner('owner@example.com', PASSWORD)
    expect(second).toMatchObject({ code: 1, stderr: 'This team already has an owner.\n' })
    expect(posted).toEqual([])
  })

  it('never reads a password it would have to show', async () => {
    const result = await run(['setup-owner', '--email', 'owner@example.com', '--name', 'Owner'])
    expect(result.code).toBe(1)
    expect(result.stderr).toContain('Run this in a terminal')
  })

  it('resets the owner password over the local socket only, without printing it', async () => {
    const reset = (input) => run(['reset-owner-password', '--password-stdin'], input)
    expect((await reset(PASSWORD)).stderr).toContain('This team has no owner yet.')
    setUp = true
    expect((await reset('short')).stderr).toBe('The password needs at least 10 characters.\n')
    expect((await run(['reset-owner-password'])).stderr).toContain('Run this in a terminal')
    expect(calls).toEqual([])
    answer = () => ({
      ok: true,
      result: { owner: { email: 'owner@example.com', displayName: 'Owner' } }
    })
    const result = await reset(`${PASSWORD}\n`)
    expect(result).toMatchObject({ code: 0, stderr: '' })
    expect(result.stdout).toContain('Owner (owner@example.com)')
    expect(result.stdout).toContain('must sign in again')
    expect(result.stdout).not.toContain(PASSWORD)
    expect(calls).toMatchObject([
      {
        authToken: 'local-token',
        method: 'team.owner.resetPassword',
        params: { password: PASSWORD }
      }
    ])
    expect(posted).toEqual([])
  })

  it('prints only the invite link on standard output', async () => {
    const url = 'https://team.example.com/team/join#invite=abc'
    answer = () => ({
      ok: true,
      result: { url, token: 'abc', invite: { email: null, expiresAt: Date.UTC(2030, 0, 2, 3, 4) } }
    })
    const result = await run(['invite', '--hours', '2'])
    expect(result.stdout).toBe(`${url}\n`)
    expect(result.stderr).toBe(
      'Invite for one member. It works once, until 2030-01-02 03:04 UTC:\n'
    )
    expect(calls[0]).toMatchObject({
      authToken: 'local-token',
      method: 'team.invites.create',
      params: { role: 'member', expiresInHours: 2 }
    })
  })

  it.each([
    [['--role', 'owner'], '--role must be member or admin.'],
    [['--hours', '721'], '--hours must be a whole number from 1 to 720.'],
    [['--email', 'nope'], 'That is not a valid email address.'],
    [['--nope'], "Unknown option '--nope'. See orca-team --help."]
  ])('refuses invite %j in one line', async (args, message) => {
    expect(await run(['invite', ...args])).toEqual({ code: 1, stdout: '', stderr: `${message}\n` })
    expect(calls).toEqual([])
  })

  it('passes on what the server answers, reading parameters from standard input for "-"', async () => {
    answer = () => ({ ok: false, error: { message: 'Not this one.' } })
    const result = await run(['call', 'team.github.connect', '-'], '{"token":"hidden"}')
    expect(result).toEqual({ code: 1, stdout: '', stderr: 'Not this one.\n' })
    expect(calls[0].params).toEqual({ token: 'hidden' })
  })

  it('says the server is not running when it left its file behind, or never started', async () => {
    const message = 'The team server is not running here. Start it, then try again.\n'
    await Promise.all([http, socket].map((server) => new Promise((done) => server.close(done))))
    expect((await run(['members'])).stderr).toBe(message)
    expect((await setUpOwner('owner@example.com', PASSWORD)).stderr).toBe(message)
    rmSync(join(profile, 'orca-runtime.json'))
    expect(await run(['invite'])).toEqual({ code: 1, stdout: '', stderr: message })
  })
})
