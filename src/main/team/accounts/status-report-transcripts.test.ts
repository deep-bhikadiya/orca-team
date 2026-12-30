import type * as Fs from 'node:fs'
import { mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import type * as FsPromises from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { HOOK_SOURCE_BY_PATHNAME } from '../../../shared/agent-hook-listener/source-routing'
import { makePaneKey } from '../../../shared/workspace-layout/stable-pane-id'
import { AgentHookServer } from '../../agent-hooks/server/agent-hook-server'
import {
  GOOD_PANE,
  PANE,
  buildBody,
  postHookEvent
} from '../../agent-hooks/server/testing/server.test-fixtures'
import type * as AccountLaunch from './account-launch'
import { setHookPaneAccounts } from './hook-transcripts'
import type * as TranscriptMirror from './transcript-mirror'

const LEAF_1 = '11111111-1111-4111-8111-111111111111'
const OLD_PANE = makePaneKey('tab-old', '33333333-3333-4333-8333-333333333333')
const [BEN, MIA] = [20_002, 20_003]
const disk = vi.hoisted(() => ({
  root: `${process.env.TMPDIR ?? '/tmp'}/status-report-${process.pid}`,
  opened: new Array<string>(),
  owners: new Map<string, number>()
}))
/** The real functions, which also write down each path they are asked for. */
const noting = vi.hoisted(() => (fs: object): object => {
  const noted = Object.entries(fs).map(([name, value]) => {
    if (typeof value === 'object' && (name === 'default' || name === 'promises')) {
      return [name, noting(value)]
    }
    if (typeof value !== 'function' || !/^[a-z]/.test(name)) {
      return [name, value]
    }
    const call = (...args: unknown[]) => {
      disk.opened.push(String(args[0]))
      return value(...args)
    }
    return [name, Object.assign(call, value)]
  })
  return Object.fromEntries(noted)
})
vi.mock('node:fs', async (original) => noting(await original<typeof Fs>()))
vi.mock('node:fs/promises', async (original) => noting(await original<typeof FsPromises>()))
vi.mock('./account-launch', async (original) => ({
  ...(await original<typeof AccountLaunch>()),
  SERVER_HOME: disk.root,
  personHome: (uid: number) => `${disk.root}/people/${uid}/home`
}))
vi.mock('./transcript-mirror', async (original) => ({
  ...(await original<typeof TranscriptMirror>()),
  transcriptOwner: (path: string) => disk.owners.get(path)
}))
vi.mock('../../telemetry/client', () => ({ track: vi.fn() }))
vi.mock('../../telemetry/cohort-classifier', () => ({ getCohortAtEmit: () => ({}) }))

const data = join(disk.root, 'data')
const conversation = (name: string): string => join('.claude/projects/-workspaces-alpha', name)
const inHomeOf = (uid: number, name: string): string =>
  join(disk.root, 'people', String(uid), 'home', conversation(name))
const reply = (text: string): string => {
  const message = { role: 'assistant', content: [{ type: 'text', text }] }
  return `${JSON.stringify({ type: 'assistant', message })}\n`
}
function save(path: string, text: string): string {
  mkdirSync(dirname(path), { recursive: true })
  writeFileSync(path, reply(text))
  return path
}
const openedIn = (folder: string): string[] =>
  disk.opened.filter((path) => path.startsWith(folder)).toSorted()
const shownReply = (paneKey: string): string | undefined =>
  server.getStatusSnapshot().find((row) => row.paneKey === paneKey)?.lastAssistantMessage

let server: AgentHookServer
let theirs: string[]
beforeEach(() => {
  server = new AgentHookServer()
  setHookPaneAccounts(() => [BEN])
  // The server has its own name for each conversation, at the same place in its own home.
  save(inHomeOf(BEN, 'ben.jsonl'), "Ben's reply")
  save(join(disk.root, conversation('ben.jsonl')), "Ben's reply")
  disk.owners.set(join(disk.root, conversation('ben.jsonl')), BEN)
  theirs = [
    save(inHomeOf(MIA, 'mia.jsonl'), "Mia's reply"),
    save(join(disk.root, conversation('mia.jsonl')), "Mia's reply")
  ]
  disk.owners.set(theirs[1], MIA)
})
afterEach(() => {
  server.stop()
  setHookPaneAccounts(null)
  disk.owners.clear()
  rmSync(disk.root, { recursive: true, force: true })
})

const stop = (transcript_path: string) => ({ hook_event_name: 'Stop', transcript_path })

it("shows a person the last reply of their own agent, and never reads another person's conversation", async () => {
  await server.start({ env: 'production', userDataPath: data })
  disk.opened.length = 0
  await postHookEvent(server, buildBody(stop(theirs[0]), { paneKey: OLD_PANE, tabId: 'tab-old' }))
  await postHookEvent(server, buildBody(stop(theirs[1]), { paneKey: GOOD_PANE, tabId: 'tab-good' }))
  await postHookEvent(server, buildBody(stop(inHomeOf(BEN, 'ben.jsonl'))))
  await vi.waitFor(() => expect(shownReply(PANE)).toBe("Ben's reply"), 10_000)
  expect(theirs.flatMap(openedIn)).toEqual([])
  expect([OLD_PANE, GOOD_PANE].map(shownReply)).toEqual([undefined, undefined])
})

it('keeps to that also for reports that were left while the server was off', async () => {
  const panes = [
    [OLD_PANE, 'tab-old', theirs[0]],
    [GOOD_PANE, 'tab-good', theirs[1]],
    [PANE, 'tab-1', inHomeOf(BEN, 'ben.jsonl')]
  ]
  const left = panes.map(([paneKey, tabId, path]) =>
    JSON.stringify({
      ...buildBody(stop(path), { paneKey, tabId }),
      source: 'claude',
      // ast-grep-ignore: test-no-wall-clock -- the spool drops records older than a week by the real clock
      receivedAt: Date.now()
    })
  )
  mkdirSync(join(data, 'agent-hooks', 'spool'), { recursive: true })
  writeFileSync(join(data, 'agent-hooks', 'spool', 'pane-1.jsonl'), `${left.join('\n')}\n`)
  disk.opened.length = 0
  await server.start({ env: 'production', userDataPath: data })
  await vi.waitFor(() => expect(shownReply(PANE)).toBe("Ben's reply"), 10_000)
  expect(theirs.flatMap(openedIn)).toEqual([])
  expect([OLD_PANE, GOOD_PANE].map(shownReply)).toEqual([undefined, undefined])
})

/** Every name in the code that reads reports and sounds like a file or folder. A list of today's names would
 *  miss the one that upstream adds next. */
function namesOfFiles(): string[] {
  const names = new Set<string>()
  const src = join(import.meta.dirname, '../../..')
  for (const folder of ['shared/agent-hook-listener', 'main/agent-hooks/server']) {
    const files = readdirSync(join(src, folder), { recursive: true, encoding: 'utf8' })
    for (const file of files.filter((name) => name.endsWith('.ts') && !name.includes('test'))) {
      const words = readFileSync(join(src, folder, file), 'utf8').match(/\b[a-z]\w{2,40}\b/g) ?? []
      words
        .filter((word) => /path|file|home|dir|folder|root|transcript|cwd/i.test(word))
        .forEach((word) => names.add(word))
    }
  }
  return [...names]
}

it('opens no other file or folder that a report of any agent names, under any name', async () => {
  await server.start({ env: 'production', userDataPath: data })
  const elsewhere = save(join(disk.root, 'elsewhere', 'beta.jsonl'), 'Words of another project')
  const named = Object.fromEntries(namesOfFiles().map((name) => [name, elsewhere]))
  const events = ['SessionStart', 'UserPromptSubmit', 'PostToolUse', 'PermissionRequest']
  const reportAll = async (tab: string): Promise<string[]> => {
    disk.opened.length = 0
    for (const path of Object.keys(HOOK_SOURCE_BY_PATHNAME)) {
      const tabId = `${tab}-${path.slice('/hook/'.length)}`
      const pane = { paneKey: `${tabId}:${LEAF_1}`, tabId }
      for (const hook_event_name of [...events, 'SubagentStop', 'Stop', 'stop']) {
        const payload = { ...named, hook_event_name, session_id: LEAF_1, prompt: 'Hi' }
        await postHookEvent(server, { ...named, ...buildBody(payload, pane) }, path)
      }
    }
    return openedIn(join(disk.root, 'elsewhere'))
  }
  expect(await reportAll('with-accounts')).toEqual([])
  // The same reports without accounts, so that the empty list above says something.
  setHookPaneAccounts(null)
  expect(await reportAll('without')).toContain(elsewhere)
})
