#!/usr/bin/env node
// Owner commands for the team server, run on the server itself.
import { randomUUID } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { connect } from 'node:net'
import { join } from 'node:path'
import { createInterface } from 'node:readline/promises'
import { parseArgs } from 'node:util'

const USAGE = `Usage:
  orca-team setup-code                 the code the browser's setup page asks for
  orca-team setup-owner [--email <email>] [--name <name>] [--password-stdin]
  orca-team reset-owner-password [--password-stdin]
  orca-team invite [--role member|admin] [--hours <1-720>] [--email <email>]
  orca-team members
  orca-team call <method> [json | -]   for example: orca-team call team.projects.list
                                       "-" reads the JSON from standard input, for secrets`

const NOT_RUNNING = 'The team server is not running here. Start it, then try again.'
const MIN_PASSWORD_LENGTH = 10
const MAX_INVITE_HOURS = 720

class Cancelled extends Error {
  constructor() {
    super('Cancelled.')
  }
}

/** How to reach the server that owns this profile, from the file it writes when it starts. */
function runningServer() {
  let metadata
  try {
    metadata = JSON.parse(
      readFileSync(join(process.env.ORCA_USER_DATA_PATH ?? '', 'orca-runtime.json'), 'utf8')
    )
  } catch {
    throw new Error(NOT_RUNNING)
  }
  const endpoint = (kind) => metadata.transports?.find((entry) => entry.kind === kind)?.endpoint
  const [socket, web] = [endpoint('unix'), endpoint('websocket')]
  if (!socket || !web) {
    throw new Error(NOT_RUNNING)
  }
  return {
    socket,
    authToken: metadata.authToken,
    api: `http://127.0.0.1:${new URL(web).port}/team/api`
  }
}

/** One request to the running server over its owner-only local socket. */
function call(method, params) {
  const { socket, authToken } = runningServer()
  const id = randomUUID()
  return new Promise((resolve, reject) => {
    let buffer = ''
    const client = connect(socket, () =>
      client.write(`${JSON.stringify({ id, authToken, method, params })}\n`)
    )
    client.setEncoding('utf8')
    client.setTimeout(30_000, () => client.destroy(new Error('The team server did not answer.')))
    // The file outlives a server that crashed, so a dead socket means the same as no file.
    client.on('error', (error) =>
      reject(['ENOENT', 'ECONNREFUSED'].includes(error.code) ? new Error(NOT_RUNNING) : error)
    )
    client.on('close', () => reject(new Error('The team server closed the connection.')))
    client.on('data', (chunk) => {
      buffer += String(chunk)
      for (let end = buffer.indexOf('\n'); end !== -1; end = buffer.indexOf('\n')) {
        const line = buffer.slice(0, end)
        buffer = buffer.slice(end + 1)
        const reply = line ? JSON.parse(line) : {}
        if (reply.id === id && typeof reply.ok === 'boolean') {
          client.destroy()
          if (reply.ok) {
            resolve(reply.result)
          } else {
            reject(new Error(reply.error?.message ?? 'The team server refused.'))
          }
          return
        }
      }
    })
  })
}

/** The sign-in API on loopback, the only place the server accepts owner setup from. */
async function teamApi(path, body) {
  const { api } = runningServer()
  let response
  try {
    response = await fetch(`${api}/${path}`, {
      signal: AbortSignal.timeout(30_000),
      ...(body && {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(body)
      })
    })
  } catch {
    throw new Error(NOT_RUNNING)
  }
  const reply = await response.json().catch(() => null)
  if (!reply) {
    throw new Error('Team mode is not on for this server.')
  }
  if (!response.ok) {
    throw new Error(reply.message ?? 'The team server refused.')
  }
  return reply
}

function ask(question) {
  const prompt = createInterface({ input: process.stdin, output: process.stderr })
  return new Promise((resolve, reject) => {
    // Ctrl-C and Ctrl-D close the prompt without answering it.
    const onClose = () => {
      process.stderr.write('\n')
      reject(new Cancelled())
    }
    prompt.once('close', onClose)
    prompt.question(question).then((answer) => {
      prompt.off('close', onClose)
      prompt.close()
      resolve(answer.trim())
    }, reject)
  })
}

/**
 * Asks each question without showing the answers. Echo stays off from the first question to the
 * last, so nothing typed or pasted ahead appears either.
 */
async function askHidden(questions) {
  const { stdin, stderr } = process
  const answers = []
  let value = ''
  stdin.setEncoding('utf8')
  stdin.setRawMode(true)
  let onData
  try {
    await new Promise((resolve, reject) => {
      stderr.write(questions[0])
      onData = (text) => {
        // Arrow keys and other escape sequences are not part of a password.
        // eslint-disable-next-line no-control-regex
        for (const key of text.replace(/\u001b(?:\[[0-9;?]*[ -/]*[@-~]|O.|.)?/g, '')) {
          if (key === '\u0003' || key === '\u0004') {
            stderr.write('\n')
            return reject(new Cancelled())
          }
          if (key === '\r' || key === '\n') {
            stderr.write('\n')
            answers.push(value)
            value = ''
            if (answers.length === questions.length) {
              return resolve()
            }
            stderr.write(questions[answers.length])
          } else if (key === '\u007f' || key === '\b') {
            value = [...value].slice(0, -1).join('')
          } else if (key === '\u0015') {
            value = ''
          } else if (key >= ' ') {
            value += key
          }
        }
      }
      stdin.on('data', onData)
      // The questions before this one left it paused.
      stdin.resume()
      stdin.once('end', () => reject(new Cancelled()))
    })
  } finally {
    stdin.off('data', onData)
    stdin.setRawMode(false)
    stdin.pause()
  }
  return answers
}

async function readStdin() {
  if (process.stdin.isTTY) {
    throw new Error('Pipe the value in; typing it here would show it on the screen.')
  }
  let text = ''
  for await (const chunk of process.stdin.setEncoding('utf8')) {
    text += chunk
  }
  return text
}

function checkEmail(email) {
  if (!/^[^\s@]+@[^\s@]+$/.test(email)) {
    throw new Error('That is not a valid email address.')
  }
  return email
}

function checkPassword(password) {
  if (password.length < MIN_PASSWORD_LENGTH) {
    throw new Error(`The password needs at least ${MIN_PASSWORD_LENGTH} characters.`)
  }
  return password
}

function checkCanReadPassword(fromStdin) {
  if (!fromStdin && !process.stdin.isTTY) {
    throw new Error('Run this in a terminal, or pipe the password in with --password-stdin.')
  }
}

async function readNewPassword(fromStdin, label, unchanged) {
  if (fromStdin) {
    return checkPassword((await readStdin()).replace(/\r?\n$/, ''))
  }
  const [first, second] = await askHidden([
    `${label} (at least ${MIN_PASSWORD_LENGTH} characters, not shown): `,
    'Same password again: '
  ])
  if (first !== second) {
    throw new Error(`The passwords do not match. ${unchanged}`)
  }
  return checkPassword(first)
}

async function setUpOwner(options) {
  const fromStdin = options['password-stdin']
  if (fromStdin && !(options.email && options.name)) {
    throw new Error('--password-stdin needs --email and --name.')
  }
  checkCanReadPassword(fromStdin)
  if ((await teamApi('status')).setUp) {
    throw new Error('This team already has an owner.')
  }
  const email = checkEmail((options.email ?? (await ask('Owner email: '))).trim())
  const displayName = (options.name ?? (await ask('Owner name: '))).trim()
  if (!displayName) {
    throw new Error('The owner needs a name.')
  }
  const password = await readNewPassword(fromStdin, 'Password', 'Nothing was created.')
  const { user } = await teamApi('setup-owner', { email, displayName, password })
  console.log(`Owner created: ${user.email}`)
}

async function showSetupCode() {
  const { code } = await call('team.owner.setupCode')
  if (!code) {
    throw new Error('This team already has an owner.')
  }
  // Only the code goes to standard output, so a script can capture it.
  console.error(
    'Enter this on the setup page. It works until there is an owner or the server restarts:'
  )
  console.log(code)
}

async function resetOwnerPassword({ 'password-stdin': fromStdin }) {
  checkCanReadPassword(fromStdin)
  if (!(await teamApi('status')).setUp) {
    throw new Error('This team has no owner yet. Create one with orca-team setup-owner.')
  }
  const password = await readNewPassword(fromStdin, 'New owner password', 'Nothing was changed.')
  const { owner } = await call('team.owner.resetPassword', { password })
  console.log(`New password set for the owner, ${owner.displayName} (${owner.email}).`)
  console.log('They are signed out everywhere and must sign in again with the new password.')
}

async function invite({ role, hours, email }) {
  if (role !== 'member' && role !== 'admin') {
    throw new Error('--role must be member or admin.')
  }
  const expiresInHours = Number(hours)
  if (
    !Number.isInteger(expiresInHours) ||
    expiresInHours < 1 ||
    expiresInHours > MAX_INVITE_HOURS
  ) {
    throw new Error(`--hours must be a whole number from 1 to ${MAX_INVITE_HOURS}.`)
  }
  const created = await call('team.invites.create', {
    role,
    expiresInHours,
    ...(email && { email: checkEmail(email.trim()) })
  })
  // Only the link goes to standard output, so a script can capture it.
  const ends = new Date(created.invite.expiresAt).toISOString().replace('T', ' ').slice(0, 16)
  console.error(
    `Invite for one ${role}${email ? ` (${created.invite.email})` : ''}. It works once, until ${ends} UTC:`
  )
  if (!created.url) {
    throw new Error('ORCA_TEAM_PUBLIC_ADDRESS is not set, so there is no link to give out.')
  }
  console.log(created.url)
}

async function listMembers() {
  const { members } = await call('team.members.list')
  console.table(
    members.map(({ id, displayName, email, role, status }) => ({
      id,
      name: displayName,
      email,
      role,
      status
    }))
  )
}

async function callMethod(method, json) {
  const text = json === '-' ? await readStdin() : json
  let params
  try {
    params = text === undefined ? undefined : JSON.parse(text)
  } catch {
    throw new Error('The parameters are not valid JSON.')
  }
  console.log(JSON.stringify(await call(method, params), null, 2))
}

function readArguments() {
  try {
    return parseArgs({
      allowPositionals: true,
      options: {
        email: { type: 'string' },
        name: { type: 'string' },
        role: { type: 'string', default: 'member' },
        hours: { type: 'string', default: '72' },
        'password-stdin': { type: 'boolean', default: false },
        help: { type: 'boolean', short: 'h', default: false }
      }
    })
  } catch (error) {
    // Node adds advice about positional arguments after the first sentence.
    throw new Error(`${error.message.split('. ')[0]}. See orca-team --help.`)
  }
}

async function main() {
  const { values, positionals } = readArguments()
  const [command, ...rest] = positionals
  if (values.help) {
    console.log(USAGE)
  } else if (command === 'setup-owner' && rest.length === 0) {
    await setUpOwner(values)
  } else if (command === 'setup-code' && rest.length === 0) {
    await showSetupCode()
  } else if (command === 'reset-owner-password' && rest.length === 0) {
    await resetOwnerPassword(values)
  } else if (command === 'invite' && rest.length === 0) {
    await invite(values)
  } else if (command === 'members' && rest.length === 0) {
    await listMembers()
  } else if (command === 'call' && (rest.length === 1 || rest.length === 2)) {
    await callMethod(...rest)
  } else {
    throw new Error(USAGE)
  }
}

// Until it finishes, ending for any other reason is a failure.
process.exitCode = 1
main().then(
  () => process.exit(0),
  (error) => {
    console.error(error.message)
    process.exit(error instanceof Cancelled ? 130 : 1)
  }
)
