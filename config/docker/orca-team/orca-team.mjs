#!/usr/bin/env node
// Owner commands for the team server, run on the server itself.
import { randomUUID } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { connect } from 'node:net'
import { join } from 'node:path'
import { createInterface } from 'node:readline/promises'
import { parseArgs } from 'node:util'

const USAGE = `Usage:
  orca-team setup-owner [--email <email>] [--name <name>] [--password-stdin]
  orca-team invite [--role member|admin] [--hours <1-720>] [--email <email>]
  orca-team members
  orca-team call <method> [json]   for example: orca-team call team.projects.list`

/** One request to the running server over its owner-only local socket. */
function call(method, params) {
  const file = join(process.env.ORCA_USER_DATA_PATH ?? '', 'orca-runtime.json')
  let metadata
  try {
    metadata = JSON.parse(readFileSync(file, 'utf8'))
  } catch {
    throw new Error('The team server is not running here.')
  }
  const socket = metadata.transports?.find((entry) => entry.kind === 'unix')
  if (!socket) {
    throw new Error('The team server has no local socket.')
  }
  const id = randomUUID()
  return new Promise((resolve, reject) => {
    let buffer = ''
    const client = connect(socket.endpoint, () =>
      client.write(`${JSON.stringify({ id, authToken: metadata.authToken, method, params })}\n`)
    )
    client.setEncoding('utf8')
    client.setTimeout(30_000, () => client.destroy(new Error('The team server did not answer.')))
    client.on('error', reject)
    client.on('close', () => reject(new Error('The team server closed the connection.')))
    client.on('data', (chunk) => {
      buffer += chunk
      for (let end = buffer.indexOf('\n'); end !== -1; end = buffer.indexOf('\n')) {
        const line = buffer.slice(0, end)
        buffer = buffer.slice(end + 1)
        const reply = line ? JSON.parse(line) : {}
        if (reply.id === id && typeof reply.ok === 'boolean') {
          client.destroy()
          reply.ok ? resolve(reply.result) : reject(new Error(reply.error?.message ?? 'Refused.'))
          return
        }
      }
    })
  })
}

async function ask(question) {
  const prompt = createInterface({ input: process.stdin, output: process.stderr })
  const answer = (await prompt.question(question)).trim()
  prompt.close()
  return answer
}

/** Reads a line without showing it, so the password reaches neither the screen nor shell history. */
function askHidden(question) {
  if (!process.stdin.isTTY) {
    throw new Error('Run this in a terminal, or pass --password-stdin.')
  }
  process.stderr.write(question)
  process.stdin.setRawMode(true)
  process.stdin.setEncoding('utf8')
  process.stdin.resume()
  return new Promise((resolve, reject) => {
    let value = ''
    const finish = (error) => {
      process.stdin.setRawMode(false)
      process.stdin.pause()
      process.stdin.off('data', onData)
      process.stderr.write('\n')
      error ? reject(error) : resolve(value)
    }
    const onData = (text) => {
      for (const key of text) {
        if (key === '\r' || key === '\n') {
          return finish()
        }
        if (key === '\u0003') {
          return finish(new Error('Cancelled.'))
        }
        value = key === '\u007f' ? [...value].slice(0, -1).join('') : value + key
      }
    }
    process.stdin.on('data', onData)
  })
}

async function readPassword(fromStdin) {
  if (fromStdin) {
    return readFileSync(0, 'utf8').replace(/\r?\n$/, '')
  }
  const password = await askHidden('Password (at least 10 characters): ')
  if ((await askHidden('Same password again: ')) !== password) {
    throw new Error('The passwords do not match.')
  }
  return password
}

async function setUpOwner(options) {
  if (options['password-stdin'] && !(options.email && options.name)) {
    throw new Error('--password-stdin needs --email and --name.')
  }
  const email = options.email ?? (await ask('Owner email: '))
  const displayName = options.name ?? (await ask('Owner name: '))
  const password = await readPassword(options['password-stdin'])
  const response = await fetch(`http://127.0.0.1:${process.env.ORCA_TEAM_LISTEN_PORT ?? 6768}/team/api/setup-owner`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ email, displayName, password })
  }).catch(() => {
    throw new Error('The team server is not running here.')
  })
  const reply = await response.json()
  if (!response.ok) {
    throw new Error(reply.message ?? 'The owner could not be created.')
  }
  console.log(`Owner created: ${reply.user.email}`)
}

async function main() {
  const { values, positionals } = parseArgs({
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
  const [command, method, json] = positionals
  if (values.help || !command) {
    console.log(USAGE)
  } else if (command === 'setup-owner') {
    await setUpOwner(values)
  } else if (command === 'invite') {
    const { url, token, invite } = await call('team.invites.create', {
      role: values.role,
      expiresInHours: Number(values.hours),
      ...(values.email ? { email: values.email } : {})
    })
    console.log(`Invite for one ${invite.role}, until ${new Date(invite.expiresAt).toLocaleString()}:`)
    console.log(url ?? token)
  } else if (command === 'members') {
    const { members } = await call('team.members.list')
    console.table(members.map(({ id, displayName, email, role, status }) => ({ id, name: displayName, email, role, status })))
  } else if (command === 'call' && method) {
    console.log(JSON.stringify(await call(method, json ? JSON.parse(json) : undefined), null, 2))
  } else {
    throw new Error(USAGE)
  }
}

main().catch((error) => {
  console.error(error.message)
  process.exitCode = 1
})
