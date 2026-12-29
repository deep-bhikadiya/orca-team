#!/usr/local/bin/node
// Opens previews of apps from a project's terminals and chats, for people and agents alike.
import { request } from 'node:http'
import { parseArgs } from 'node:util'

const USAGE = `Usage:
  orca-preview                         what runs in this project, and its preview links
  orca-preview <port>                  a link to an app that is running already
  orca-preview -- <command>            starts the app, keeps it running, and gives its link
                                       for example: orca-preview -- npm run dev
  orca-preview stop <port>             ends the preview, and the app if orca-preview started it

Options for a new link:
  --everyone                           opens for whoever has the link, without a sign-in
  --project                            only for people with this project (as it starts out)
  --port <port>                        the port to show, if the command opens several
  --wait <seconds>                     how long the app may take to start (100, at most 570)`

const SETTING_UP =
  'https://github.com/deep-bhikadiya/orca-team/blob/main/docs/orca-team/previews.md#the-web-address'
const SERVER = { host: '127.0.0.1', port: 6768, path: '/team/agent/previews' }

class Failed extends Error {}

const portOf = (text) => {
  if (!/^\d{1,5}$/.test(text ?? '') || Number(text) < 1 || Number(text) > 65535) {
    throw new Failed(`"${text ?? ''}" is not a port.\n\n${USAGE}`)
  }
  return Number(text)
}

function whatIsAsked(args) {
  const split = args.indexOf('--')
  const command = split === -1 ? [] : args.slice(split + 1)
  const { values, positionals } = parseArgs({
    args: split === -1 ? args : args.slice(0, split),
    allowPositionals: true,
    options: {
      everyone: { type: 'boolean' },
      project: { type: 'boolean' },
      port: { type: 'string' },
      wait: { type: 'string' },
      help: { type: 'boolean', short: 'h' }
    }
  })
  if (values.help) {
    return null
  }
  if (values.everyone && values.project) {
    throw new Failed('Choose either --everyone or --project.')
  }
  const audience = values.everyone ? 'everyone' : values.project ? 'project' : undefined
  if (split !== -1) {
    if (command.length === 0 || positionals.length > 0) {
      throw new Failed(USAGE)
    }
    const wait = values.wait === undefined ? undefined : Number(values.wait)
    if (wait !== undefined && !(wait >= 1 && wait <= 570)) {
      throw new Failed('--wait takes 1 to 570 seconds.')
    }
    const port = values.port === undefined ? undefined : portOf(values.port)
    return { do: 'start', command, env: process.env, port, wait, audience }
  }
  const [first, second, ...rest] = positionals
  if (rest.length > 0 || (second !== undefined && first !== 'stop')) {
    throw new Failed(`To start an app, put its command after "--".\n\n${USAGE}`)
  }
  if (first === 'stop') {
    return { do: 'stop', port: portOf(second) }
  }
  const port = first ?? values.port
  return port === undefined ? { do: 'list' } : { do: 'open', port: portOf(port), audience }
}

function ask(body) {
  const text = JSON.stringify({
    ...body,
    folder: process.cwd(),
    chat: process.env.ORCA_AGENT_SESSION_ID
  })
  return new Promise((resolve, reject) => {
    const sent = request(
      {
        ...SERVER,
        method: 'POST',
        agent: false,
        headers: {
          'content-type': 'application/json',
          'content-length': Buffer.byteLength(text),
          'x-orca-preview': '1'
        }
      },
      (response) => {
        let answer = ''
        response.setEncoding('utf8')
        response.on('data', (chunk) => (answer += chunk))
        response.on('error', reject)
        response.on('end', () => {
          try {
            resolve(JSON.parse(answer))
          } catch {
            reject(new Failed('Orca gave an answer that this command does not understand.'))
          }
        })
      }
    )
    sent.on('error', ({ code }) =>
      reject(
        new Failed(
          `Orca can't be reached from here (${code}). If this command runs in a sandbox without a network, run it outside of it.`
        )
      )
    )
    sent.end(text)
  })
}

const audienceLine = {
  project: 'Only people with this project can open it. They sign in to Orca first.',
  everyone: 'Everyone who has this link can open it, without a sign-in.'
}
const ONLY_HERE = `The link opens only on the computer that the server runs on. For links that open elsewhere, the server's owner sets a web address for previews: ${SETTING_UP}`

function show(answer) {
  if (answer.message) {
    const more = answer.setUp ? `\n${SETTING_UP}` : ''
    throw new Failed(answer.message + more + (answer.output ? `\n\n${answer.output}` : ''))
  }
  if (answer.stopped) {
    return `Stopped the preview of port ${answer.stopped}.`
  }
  if (answer.preview) {
    const { url, port, audience } = answer.preview
    return [
      `Preview link: ${url}`,
      audienceLine[audience],
      answer.onlyHere && ONLY_HERE,
      answer.app &&
        `The app runs on port ${port} until "orca-preview stop ${port}" or a restart of the server. Its output: ${answer.app.log}`,
      answer.app?.hasPage === false &&
        `It showed no web page there. If its page is on another port, use --port.`,
      answer.app?.others.length > 0 &&
        `It also opened port ${answer.app.others.join(', ')}. To show another one: orca-preview <port>`
    ]
      .filter(Boolean)
      .join('\n')
  }
  const lines = answer.apps.flatMap(({ port, command, canBeShown, previews }) => [
    `Port ${port}${command ? `: ${command}` : ''}`,
    ...previews.map(({ url, audience, startedBy, isRunning }) => {
      const notes = [
        audience === 'everyone' ? 'everyone with the link' : 'people with this project',
        startedBy && `opened by ${startedBy}`,
        !isRunning && "its app isn't running"
      ]
      return `  ${url} (${notes.filter(Boolean).join(', ')})`
    }),
    ...(canBeShown ? [`  no link to this app yet: orca-preview ${port}`] : [])
  ])
  return [
    ...(lines.length > 0 ? lines : ['No app of this project is running that you can show.']),
    'To start one: orca-preview -- <command>',
    ...(answer.onlyHere ? [ONLY_HERE] : [])
  ].join('\n')
}

try {
  const asked = whatIsAsked(process.argv.slice(2))
  console.log(asked ? show(await ask(asked)) : USAGE)
} catch (error) {
  const isUsage = String(error?.code).startsWith('ERR_PARSE_ARGS')
  if (!(error instanceof Failed) && !isUsage) {
    throw error
  }
  console.error(isUsage ? `${error.message}\n\n${USAGE}` : error.message)
  process.exitCode = 1
}
