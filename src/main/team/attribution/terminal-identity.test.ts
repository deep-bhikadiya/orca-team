// Every way to open a terminal: it runs with the Git name and GitHub account of whoever opened it, and is
// theirs. Only a saved tab starts again as the person whose pane it is, whoever opens it. Orca starts them all
// in one place, where a lost line would give everyone the server's own identity.
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { z } from 'zod'
import type { OrcaRuntimeService } from '../../runtime/orca-runtime'
import { runWithActiveRpcCaller } from '../../runtime/rpc/callers/active-call'
import { RpcDispatcher } from '../../runtime/rpc/dispatcher'
import { TERMINAL_LIFECYCLE_METHODS } from '../../runtime/rpc/methods/terminal/terminal-lifecycle-methods'
import { LAYOUT_APPLY_METHODS } from '../../runtime/rpc/methods/workspace-layout/workspace-layout'
import {
  LEAF_A,
  PTY_A,
  REPO,
  TAB_ID,
  WORKTREE_ID,
  setupMainOwnedWorkspace
} from '../../runtime/terminal/layout/main-owned-workspace-runtime-fixture'
import { setActiveTeamDirectory, type TeamDirectory } from '../authz/team-directory'
import { callFrom, laptopOf, signInTeam } from './signed-in-team.test-support'
import { setTeamSessionEnv, setTeamStartRecorder } from './team-attribution'
import { setTeamAutomationRecorder } from './team-automations'
import { recordTeamStarts } from './team-start-records'

type Env = Record<string, string | undefined>
let directory: TeamDirectory
let runtime: OrcaRuntimeService
let server: RpcDispatcher
let started: Env[]
let commands: string[]
let openTerminal: string
let openPty: object

beforeEach(async () => {
  const fixture = await setupMainOwnedWorkspace()
  ;({ runtime } = fixture)
  started = []
  commands = []
  runtime.parts.ptyHost.setPtyController({
    write: () => true,
    kill: () => true,
    stopAndWait: async () => true,
    listProcesses: async () => [],
    getForegroundProcess: async () => null,
    spawn: async ({ env = {}, command = '', tabId, leafId }) => {
      commands.push(command)
      const id = `pty-new-${started.push(env)}`
      if (tabId && leafId && (tabId !== TAB_ID || leafId === LEAF_A)) {
        fixture.bindPane(tabId, leafId, id)
      }
      return { id }
    }
  })
  vi.spyOn(runtime.parts.catalog, 'resolveTerminalWorkspaceLaunchScope').mockResolvedValue({
    id: WORKTREE_ID,
    path: REPO.path,
    connectionId: null,
    repo: null,
    folderWorkspace: null
  })
  // The checks ask what runs in every workspace, for which this fixture has no catalog.
  vi.spyOn(runtime.parts.queries, 'listTerminals').mockResolvedValue({
    terminals: [],
    totalCount: 0,
    truncated: false
  })
  openTerminal = fixture.handleOf(PTY_A)
  openPty = fixture.ptyRecord(PTY_A)!
  directory = signInTeam({
    projects: { mia: [REPO.id], ben: [REPO.id] },
    terminals: { [openTerminal]: 'mia' }
  })
  recordTeamStarts(directory, {
    recordTerminalOwner: async () => {},
    appendAudit: async () => 1
  })
  setTeamSessionEnv(({ id }) => ({ GH_TOKEN: `${id}-token` }))
  const methods = [...TERMINAL_LIFECYCLE_METHODS, ...LAYOUT_APPLY_METHODS]
  server = new RpcDispatcher({ runtime, methods })
})
afterEach(() => {
  setTeamSessionEnv(null)
  setTeamStartRecorder(null)
  setTeamAutomationRecorder(null)
  setActiveTeamDirectory(null)
  vi.restoreAllMocks()
})

const Opened = z.object({ handle: z.string() })
const Reply = z.object({
  result: z.union([z.object({ terminal: Opened }), z.object({ split: Opened })])
})

it.each([
  ['a new tab', () => ['terminal.create', { worktree: `id:${WORKTREE_ID}` }] as const],
  ['a split of a running terminal', () => ['terminal.split', { terminal: openTerminal }] as const],
  [
    'a split that the window draws first',
    () =>
      [
        'terminal.split',
        {
          pane: { worktreeId: WORKTREE_ID, tabId: TAB_ID, leafId: LEAF_A },
          newLeafId: '33333333-3333-4333-8333-333333333333'
        }
      ] as const
  ]
])('%s runs as the person who opened it, not as whoever the app names', async (_name, call) => {
  const [method, params] = call()
  // Names an app could send along by itself.
  const env = { GIT_AUTHOR_NAME: 'Olivia', GH_TOKEN: 'olivia-token', ORCA_TEAM_USER_ID: 'olivia' }
  const reply = await server.dispatch(
    { id: 'open', authToken: 'test', method, params: { ...params, env } },
    callFrom('mia')
  )
  expect(started).toEqual([
    expect.objectContaining({
      ORCA_TEAM_USER_ID: 'mia',
      GIT_AUTHOR_NAME: 'Mia',
      GIT_AUTHOR_EMAIL: 'mia@example.com',
      GIT_COMMITTER_NAME: 'Mia',
      GIT_COMMITTER_EMAIL: 'mia@example.com',
      GH_TOKEN: 'mia-token'
    })
  ])
  const { result } = Reply.parse(reply)
  const { handle } = 'terminal' in result ? result.terminal : result.split
  expect(directory.terminalOwner(handle)?.id).toBe('mia')
})

const CONVERSATION = '0bc9e9f8-192c-4bd4-beb8-8b745c59c8b0'
const SAVED = {
  worktreeId: WORKTREE_ID,
  tabId: 'tab-saved',
  leafId: '44444444-4444-4444-8444-444444444444'
}
const saveTabOfMia = async (): Promise<void> => {
  const { worktreeId: workspace, tabId, leafId } = SAVED
  await runtime.parts.layout.applyLayoutCommand({
    type: 'createTerminalTab',
    workspace,
    tabId,
    leafId
  })
  directory.noteTerminalOwner('term_before_the_restart', 'mia', { leafId })
}

it("a saved tab starts again as its person's when a colleague opens it first", async () => {
  await saveTabOfMia()
  await runWithActiveRpcCaller(laptopOf('ben'), () =>
    runtime.parts.restoredPanes.ensureRestoredPaneStarted(SAVED)
  )
  expect(started).toEqual([
    expect.objectContaining({ ORCA_TEAM_USER_ID: 'mia', GH_TOKEN: 'mia-token' })
  ])
  const { tabId, leafId } = SAVED
  const handle = directory.terminalInPane(leafId)!
  expect(handle).not.toBe('term_before_the_restart')
  expect(handle).toBe(runtime.parts.records.getTerminalHandleForPaneKey(`${tabId}:${leafId}`))
  expect(directory.terminalOwner(handle)?.id).toBe('mia')
  expect(directory.terminalAccess('ben', handle)).toBeNull()
})

it.each([
  ['mia', /resume'? '?0bc9e9f8/],
  ['ben', /^$/]
])('the conversation that the app of %s says a saved tab goes on with', async (person, runs) => {
  await saveTabOfMia()
  const resumeHint = {
    agent: 'codex' as const,
    providerSession: { key: 'session_id' as const, id: CONVERSATION }
  }
  await runWithActiveRpcCaller(laptopOf(person), () =>
    runtime.parts.restoredPanes.ensureRestoredPaneStarted(SAVED, { resumeHint })
  )
  expect(started).toEqual([expect.objectContaining({ ORCA_TEAM_USER_ID: 'mia' })])
  expect(commands).toEqual([expect.stringMatching(runs)])
})

const HER_COMMAND = 'claude --verbose'
const saveSleepingAgentOfMia = async (): Promise<typeof SAVED> => {
  const pane = { ...SAVED, tabId: '55555555-5555-4555-8555-555555555555' }
  const { worktreeId, tabId, leafId } = pane
  const paneKey = `${tabId}:${leafId}`
  const record = {
    paneKey,
    worktreeId,
    agent: 'claude',
    providerSession: { key: 'session_id', id: CONVERSATION },
    prompt: '',
    state: 'done',
    capturedAt: 1,
    updatedAt: 1,
    origin: 'worktree-sleep',
    launchConfig: { agentCommand: HER_COMMAND, agentArgs: '', agentEnv: { MODE: 'hers' } }
  }
  for (const command of [
    { type: 'createTerminalTab', workspace: worktreeId, tabId, leafId },
    { type: 'sleep', workspace: worktreeId, tabId, paneKeys: [paneKey], records: [record] }
  ]) {
    const request = { id: 'layout', authToken: 'test', method: 'layout.apply', params: { command } }
    expect(await server.dispatch(request, callFrom('mia'))).toMatchObject({ result: { ok: true } })
  }
  return pane
}
const openAs = (person: string, pane: typeof SAVED) =>
  runWithActiveRpcCaller(laptopOf(person), () =>
    runtime.parts.restoredPanes.ensureRestoredPaneStarted(pane)
  )

it('a tab in which nothing ran yet starts as its maker, with what they chose for it', async () => {
  await openAs('ben', await saveSleepingAgentOfMia())
  expect(started).toEqual([expect.objectContaining({ ORCA_TEAM_USER_ID: 'mia', MODE: 'hers' })])
  expect(commands).toEqual([expect.stringContaining(HER_COMMAND)])
})

it('once its person lost the project, an admin goes on with the conversation and nothing else', async () => {
  const pane = await saveSleepingAgentOfMia()
  directory = signInTeam({ projects: { ben: [REPO.id] } })
  directory.noteTerminalOwner('term_before_the_restart', 'mia', { leafId: pane.leafId })
  await expect(runtime.parts.restoredPanes.ensureRestoredPaneStarted(pane)).rejects.toThrow(
    'when an admin opens it'
  )
  expect(started).toEqual([])
  await openAs('sam', pane)
  expect(started).toEqual([expect.objectContaining({ ORCA_TEAM_USER_ID: 'sam' })])
  expect(started[0]).not.toHaveProperty('MODE')
  expect(commands).toEqual([expect.stringContaining(CONVERSATION)])
  expect(commands[0]).not.toContain('--verbose')
})

it("a colleague who goes on with a conversation of someone's tab does it without that person's command", async () => {
  await saveSleepingAgentOfMia()
  const resumed = await runWithActiveRpcCaller(laptopOf('ben'), () =>
    runtime.parts.mobileTerminals.resumeAgentSessionInWorkspace(WORKTREE_ID, {
      agent: 'claude',
      providerSession: { key: 'session_id', id: CONVERSATION },
      captureHostId: 'local',
      mutationId: 'follow-up-1'
    })
  )
  expect(resumed).toMatchObject({ ok: true })
  expect(started).toEqual([expect.objectContaining({ ORCA_TEAM_USER_ID: 'ben' })])
  expect(started[0]).not.toHaveProperty('MODE')
  expect(commands).toEqual([expect.stringContaining(CONVERSATION)])
  expect(commands[0]).not.toContain('--verbose')
})

it.each([
  ['mia', 'hers'],
  ['sam', undefined]
])(
  "in a new tab, %s goes on with a saved agent of Mia's with the setting %s",
  async (who, MODE) => {
    const { tabId, leafId } = await saveSleepingAgentOfMia()
    await runWithActiveRpcCaller(laptopOf(who), () =>
      runtime.parts.launches.ensureAgentSession({
        kind: 'explicit',
        worktree: `id:${WORKTREE_ID}`,
        agent: 'claude',
        providerSession: { key: 'session_id', id: CONVERSATION },
        resumeOrigin: 'saved',
        restoreSourcePaneKey: `${tabId}:${leafId}`
      })
    )
    expect(started).toEqual([expect.objectContaining({ ORCA_TEAM_USER_ID: who })])
    expect(started[0]?.MODE).toBe(MODE)
    expect(commands).toEqual([expect.stringContaining(CONVERSATION)])
  }
)

it.each([
  ['with her settings', [REPO.id], 'mia', 'hers'],
  ['without them once she lost the project', [], 'sam', undefined]
])('an admin restarts the agent in her tab %s', async (_how, projects, runsAs, MODE) => {
  directory = signInTeam({ projects: { mia: projects } })
  directory.noteTerminalOwner(openTerminal, 'mia', { leafId: LEAF_A })
  Object.assign(openPty, {
    launchConfig: { agentCommand: HER_COMMAND, agentArgs: '', agentEnv: { MODE: 'hers' } }
  })
  const restarted = await runWithActiveRpcCaller(laptopOf('sam'), () =>
    runtime.parts.restarts.restartAgentPaneInPlace(PTY_A, {
      agent: 'claude',
      providerSession: { key: 'session_id', id: CONVERSATION }
    })
  )
  expect(restarted).toMatchObject({ ok: true })
  expect(started).toEqual([expect.objectContaining({ ORCA_TEAM_USER_ID: runsAs })])
  expect(started[0]?.MODE).toBe(MODE)
  expect(commands).toEqual([expect.stringContaining(CONVERSATION)])
})
