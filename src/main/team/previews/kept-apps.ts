// Orca Team: apps that the server keeps running for previews, each under the account that asked for it. A chat's
// or terminal's own programs end with it, and the link would then lead nowhere.
import type { ChildProcess } from 'node:child_process'
import { createHash } from 'node:crypto'
import { spawnProcess } from '@orca/process-host'
import { z } from 'zod'
import { lazyZodSchema } from '../../../shared/schema/lazy-zod-schema'
import { TEAM_ACCOUNT_ENV, isProjectAccount, launchAsPerson } from '../accounts/account-launch'
import { BWRAP } from '../accounts/own-view'
import type { StoredPreview } from '../store/team-store-previews'

const NODE = '/usr/local/bin/node'
const KEEP_APP = '/usr/local/lib/orca-team/keep-app.mjs'
const MOST_PER_ACCOUNT = 8
const MOST_ANSWER = 64 * 1024
const STOP_MS = 10_000

const Answer = lazyZodSchema(() =>
  z.union([
    z.object({ failed: z.string(), output: z.string() }),
    z.object({
      port: z.number().int(),
      others: z.array(z.number().int()),
      hasPage: z.boolean().optional(),
      log: z.string()
    })
  ])
)
type Running = Extract<z.infer<typeof Answer>, { port: number }>

export type AppStart = {
  account: number
  project: string
  folder: string
  command: string[]
  env: Record<string, string>
  port?: number
  waitMs: number
}

export class AppNotStarted extends Error {
  constructor(
    message: string,
    readonly output = ''
  ) {
    super(message)
  }
}

type KeepApp = (account: number, commandHash: string) => Promise<ChildProcess>

export class KeptApp {
  private child: ChildProcess | null = null
  private isStopped = false
  private readonly ended = Promise.withResolvers<void>()
  running: Running | null = null
  /** The preview it was started for, once there is one. It ends with it. */
  preview: Pick<StoredPreview, 'id' | 'createdAt'> | null = null
  /** Only compared: a command can hold a secret. */
  readonly commandHash: string

  constructor(readonly start: AppStart) {
    this.commandHash = createHash('sha256').update(JSON.stringify(start.command)).digest('hex')
  }

  async run(keepApp: KeepApp): Promise<Running> {
    const { account, project: _, waitMs, ...asked } = this.start
    try {
      if (this.isStopped) {
        throw stoppedEarly()
      }
      const child = await keepApp(account, this.commandHash)
      this.child = child
      child.once('error', () => this.ended.resolve())
      child.once('exit', () => this.ended.resolve())
      child.once('close', () => this.ended.resolve())
      child.stdin?.on('error', () => undefined)
      if (this.isStopped) {
        child.stdin?.end()
      }
      child.stdin?.write(`${JSON.stringify({ ...asked, waitMs })}\n`)
      const answer = Answer.parse(JSON.parse(await firstLine(child)))
      if ('failed' in answer) {
        throw new AppNotStarted(answer.failed, answer.output)
      }
      this.running = answer
      return answer
    } catch (error) {
      if (!this.child) {
        this.ended.resolve()
      }
      await this.stop()
      throw error
    }
  }

  onEnded(listener: () => void): void {
    void this.ended.promise.then(listener)
  }

  async stop(): Promise<void> {
    this.isStopped = true
    // The app ends when its keeper's input does.
    this.child?.stdin?.end()
    const late = setTimeout(() => this.child?.kill('SIGKILL'), STOP_MS)
    await this.ended.promise.finally(() => clearTimeout(late))
  }
}

export class KeptApps {
  private readonly apps = new Map<string, KeptApp>()

  constructor(private readonly keepApp: KeepApp = keepAppAs) {}

  /** Starts an app and waits for its port. The same command in the same folder starts again in its place. */
  async start(start: AppStart, given: AbortSignal): Promise<{ app: KeptApp; running: Running }> {
    // An abort from before now is never told to a listener.
    if (given.aborted) {
      throw stoppedEarly()
    }
    const key = JSON.stringify([start.account, start.folder, start.command])
    const before = this.apps.get(key)
    const others = [...this.apps.values()].filter((app) => app.start.account === start.account)
    if (!before && others.length >= MOST_PER_ACCOUNT) {
      throw new AppNotStarted(
        `${others.length} apps are kept running here already. End one first: orca-preview stop <port>`
      )
    }
    const app = new KeptApp(start)
    this.apps.set(key, app)
    app.onEnded(() => {
      if (this.apps.get(key) === app) {
        this.apps.delete(key)
      }
    })
    const stop = (): void => void app.stop()
    given.addEventListener('abort', stop, { once: true })
    try {
      await before?.stop()
      return { app, running: await app.run(this.keepApp) }
    } finally {
      given.removeEventListener('abort', stop)
    }
  }

  /** What runs on a port. A person's own command is told only to their own programs. */
  commandOn(project: string, port: number, account: number): string | undefined {
    const app = [...this.apps.values()].find(
      ({ start, running }) =>
        start.project === project &&
        running?.port === port &&
        (start.account === account || isProjectAccount(start.account))
    )
    return app?.start.command.join(' ')
  }

  /** Ends the apps whose preview has ended, or shows another app now. */
  async endUnseen(isThere: (preview: Pick<StoredPreview, 'id' | 'createdAt'>) => boolean) {
    const unseen = [...this.apps.values()].filter(({ preview }) => preview && !isThere(preview))
    await Promise.all(unseen.map((app) => app.stop()))
  }
}

export const stoppedEarly = (): AppNotStarted =>
  new AppNotStarted('The app was stopped before it was ready.')

function firstLine(child: ChildProcess): Promise<string> {
  return new Promise((resolve, reject) => {
    let said = ''
    child.stdout?.setEncoding('utf8')
    child.stdout?.on('data', (chunk: string) => {
      if (said.length > MOST_ANSWER || said.includes('\n')) {
        return
      }
      said += chunk
      const end = said.indexOf('\n')
      if (end !== -1) {
        resolve(said.slice(0, end))
      }
    })
    child.once('error', reject)
    child.once('close', () => reject(stoppedEarly()))
  })
}

/** In the account's own view of the server, like its terminals and chats. What the app gets from whoever asked
 *  goes in as input: only the account's own program reads it, after the change of account. */
async function keepAppAs(account: number, commandHash: string): Promise<ChildProcess> {
  const env = {
    PATH: '/usr/local/bin:/usr/bin:/bin',
    LANG: 'C.UTF-8',
    ORCA_PREVIEW_APP: commandHash,
    [TEAM_ACCOUNT_ENV]: String(account)
  }
  const own = await launchAsPerson({ file: NODE, args: [KEEP_APP], env })
  return spawnProcess({
    program: own.file,
    // Without this, a keeper that has to be killed would live on in its view, and its app with it.
    args: own.args.flatMap((arg) => (arg === BWRAP ? [arg, '--die-with-parent'] : [arg])),
    cwd: '/',
    env: own.env,
    stdio: ['pipe', 'pipe', 'ignore']
  })
}
