// When the server starts and ends the apps it keeps. An app that nobody can end or knows about stays open to others.
import type { ChildProcess } from 'node:child_process'
import { EventEmitter } from 'node:events'
import { PassThrough } from 'node:stream'
import { beforeEach, expect, it } from 'vitest'
import { KeptApps } from './kept-apps'

let running: number
let apps: KeptApps

beforeEach(() => {
  running = 0
  apps = new KeptApps(async () => {
    running += 1
    const child = Object.assign(new EventEmitter(), {
      stdin: new PassThrough(),
      stdout: new PassThrough(),
      kill: () => true
    })
    child.stdin.once('data', () =>
      child.stdout.write(`${JSON.stringify({ port: 3000, others: [], log: '/tmp/a.log' })}\n`)
    )
    child.stdin.once('end', () => {
      running -= 1
      child.emit('close')
    })
    // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: a kept app uses only these members.
    return child as unknown as ChildProcess
  })
})

const start = (command: string, given = new AbortController().signal) =>
  apps.start(
    { account: 20_003, project: 'shop', folder: '/work', command: [command], env: {}, waitMs: 1 },
    given
  )

it('starts nothing for a command that was cancelled already', async () => {
  await expect(start('dev', AbortSignal.abort())).rejects.toThrow('stopped before')
  expect(running).toBe(0)
})

it('ends an app with its own preview, and tells its command only to its account', async () => {
  const dev = await start('dev')
  dev.app.preview = { id: 'preview-a-3000', createdAt: 1 }
  // Another one still waits for its preview.
  await start('docs')
  await apps.endUnseen(({ createdAt }) => createdAt === 1)
  expect(running).toBe(2)
  // The same link shows another app now.
  await apps.endUnseen(({ createdAt }) => createdAt === 2)
  expect(running).toBe(1)

  expect(apps.commandOn('shop', 3000, 20_003)).toBe('docs')
  expect(apps.commandOn('shop', 3000, 20_004)).toBeUndefined()
  expect(apps.commandOn('shop', 3000, 30_001)).toBeUndefined()
})
