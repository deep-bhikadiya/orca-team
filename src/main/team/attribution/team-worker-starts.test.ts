// An agent that worked for another one in Mia's terminal, and comes back in a new one: with the settings she
// chose only for her, and after a restart of the server as hers, whoever brings it back.
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { getLocalPtyProvider } from '../../providers/pty/registry'
import { restoreOrcadTerminalAuthority } from '../../orcad/host-runtime/orcad-restored-terminal-authority'
import type { OrcaRuntimeService } from '../../runtime/orca-runtime'
import { OrchestrationDb } from '../../runtime/orchestration/db/orchestration-db'
import { TerminalWorkerRestartResume } from '../../runtime/orchestration/workers/restart-resume/terminal-worker-restart-resume'
import { runWithActiveRpcCaller } from '../../runtime/rpc/callers/active-call'
import { OrcadFeatureReadiness } from '../../runtime/rpc/startup/orcad-readiness'
import { openClosedWorkerTerminal } from '../../runtime/rpc/methods/orchestration/worker/follow-up/closed-worker-terminal'
import { chooseWorkerFollowUpPlacement } from '../../runtime/rpc/methods/orchestration/worker/follow-up/worker-follow-up-choice'
import { setActiveTeamDirectory, type TeamDirectory } from '../authz/team-directory'
import { laptopOf, signInTeam } from './signed-in-team.test-support'
import { currentTeamPerson, isSomeoneActing, teamChatEnv } from './team-attribution'

const WORKSPACE = 'shop::/work/shop'
const LEAF = '33333333-3333-4333-8333-333333333333'
const HERS = {
  recipe: { agentCommand: 'claude --verbose', agentArgs: '', agentEnv: { MODE: 'hers' } },
  session: {
    key: 'session_id',
    id: 'conversation-1',
    permissionMode: 'bypassPermissions',
    cwd: '/home/mia/elsewhere'
  }
}
// Without a recipe of its own, it starts with the server's settings.
const PLAIN = {
  recipe: null,
  session: { key: 'session_id', id: 'conversation-1' }
}

let directory: TeamDirectory
let db: OrchestrationDb
let dispatchId: string
let comesBackWith: unknown[]

const signIn = (projects: string[]) => {
  directory = signInTeam({ projects: { mia: projects, ben: ['shop'] } })
  directory.noteTerminalOwner('term_worker', 'mia', { leafId: LEAF })
}
beforeEach(() => {
  vi.spyOn(console, 'warn').mockImplementation(() => {})
  vi.spyOn(console, 'info').mockImplementation(() => {})
  signIn(['shop'])
  comesBackWith = []
  db = new OrchestrationDb(':memory:')
  const run = db.runs.createRun({
    objective: 'tidy up',
    coordinatorHandle: 'term_coordinator',
    coordinatorPaneKey: 'tab:coordinator'
  })
  const { dispatch } = db.workerStarts.createStartingWorkerDispatch({
    creator: { kind: 'system' },
    maxDepth: 5,
    taskId: db.tasks.createTask({ spec: 'sweep the floor', runId: run.id }).id,
    startOptions: { topology: 'current', agent: 'claude' }
  })
  dispatchId = dispatch.id
  db.workerAuthority.prepareStartingWorkerAuthority({
    dispatchId,
    handle: 'term_worker',
    paneKey: `tab:${LEAF}`,
    processIncarnation: 'pty:11111111-1111-4111-8111-111111111111',
    worktreeId: WORKSPACE,
    setupState: 'not_applicable',
    effects: [],
    terminalOwnership: 'created'
  })
  db.workerDispatches.markWorkerDispatchReady(dispatchId)
  setWorker(
    'resume_session',
    JSON.stringify({
      agent: 'claude',
      providerSession: HERS.session,
      connectionId: null,
      launchConfig: HERS.recipe
    })
  )
})
afterEach(() => {
  db.close()
  setActiveTeamDirectory(null)
  vi.unstubAllEnvs()
  vi.restoreAllMocks()
})

const setWorker = (column: 'resume_session' | 'ownership_state' | 'release_state', value: string) =>
  db.db
    .prepare(`UPDATE worker_terminal_resources SET ${column} = ? WHERE owner_dispatch_id = ?`)
    .run(value, dispatchId)

// oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: what a closed worker is looked up with, and the start that this is about.
const runtime = {
  parts: {
    records: { getLiveTerminalPaneKey: () => null },
    agents: { getAgentRowsForProviderSession: () => [] },
    catalog: { showManagedTerminalWorkspace: async () => ({}) },
    mobileTerminals: {
      resumeAgentSessionInWorkspace: async (
        _workspace: string,
        { launchConfig, providerSession }: { launchConfig: unknown; providerSession: unknown }
      ) => {
        comesBackWith.push({ recipe: launchConfig, session: providerSession })
        return { ok: true, handle: 'term_new', paneKey: 'tab:new', ptyId: 'pty-new' }
      }
    }
  }
} as unknown as OrcaRuntimeService

it.each<[string, () => Promise<unknown>]>([
  ['is opened again', () => openClosedWorkerTerminal(runtime, db, 'term_worker')],
  [
    'gets more work',
    async () => {
      const [latest, worker] = [
        db.dispatches.getDispatchContextById(dispatchId)!,
        db.workerTerminals.getWorkerTerminalResourceByHandle('term_worker')
      ]
      const release = { admit: () => {}, requested: () => {} }
      const placed = await chooseWorkerFollowUpPlacement(runtime, db, latest, worker, release)
      return placed.reopen!('dispatch-2')
    }
  ]
])(
  'a closed worker that %s takes the settings of its person only for them',
  async (_what, comeBack) => {
    setWorker('ownership_state', 'released')
    setWorker('release_state', 'released')
    for (const person of ['mia', 'ben', 'sam']) {
      await runWithActiveRpcCaller(laptopOf(person), comeBack)
    }
    expect(comesBackWith).toEqual([HERS, PLAIN, PLAIN])
  }
)

/** The server started again, and with it went the worker's terminal. */
function afterRestart(resumeByItself: boolean) {
  const lost = vi.fn()
  const resume = new TerminalWorkerRestartResume({
    getDb: () => db,
    resumeWorkOnRestart: () => resumeByItself,
    reopen: async (_workspace, { launchConfig, providerSession }) => {
      const as = isSomeoneActing() ? currentTeamPerson(directory)?.id : undefined
      comesBackWith.push({ as, recipe: launchConfig, session: providerSession })
      return { handle: 'term_new' }
    },
    closeTerminal: async () => undefined,
    reportResting: async () => undefined,
    reportContinueWithheld: async () => undefined,
    decideHeldRest: () => {},
    offersChanged: () => {},
    terminalAuthority: () => ({ paneKey: 'tab:new', processIncarnation: 'pty:new' }),
    handleForPane: () => null,
    paneConversation: () => 'unknown',
    paneSessions: () => [],
    waitForAgentReady: async () => true,
    sendPrompt: async () => true,
    setTimer: () => ({ cancel: () => {} })
  })
  resume.holdForReopen(dispatchId, lost)
  resume.settleStartup()
  return { lost, pressResume: () => resume.resumeOffered(dispatchId, lost) }
}

it.each([
  ['the server by itself', true],
  ['an admin who presses Resume', false]
])('after a restart a worker comes back as its person, with %s', async (_who, byItself) => {
  const { lost, pressResume } = afterRestart(byItself)
  if (!byItself) {
    expect(comesBackWith).toEqual([])
    expect(await runWithActiveRpcCaller(laptopOf('sam'), pressResume)).toBe(true)
  }
  await vi.waitFor(() => expect(comesBackWith).toEqual([{ as: 'mia', ...HERS }]))
  expect(lost).not.toHaveBeenCalled()
})

it('what goes on by itself when the Docker server starts waits until the server knows its team', async () => {
  vi.stubEnv('ORCA_TEAM_MODE', '1')
  directory.noteTerminalOwner('chat_1', 'mia')
  setActiveTeamDirectory(null)
  let chat: Promise<Record<string, string>> | undefined
  const starting = {
    parts: {
      recovery: {
        refreshRestoredOrchestrationAuthority: async () => {
          chat = teamChatEnv('chat_1')
        },
        reconcileLegacyWorkerTerminals: async () => {},
        reportWorkerStopsAcrossRestartOnce: async () => void afterRestart(true)
      },
      queries: {},
      agents: { agentTransitions: { seedRestoredRows: () => {} } },
      sidebar: {}
    }
  }
  await restoreOrcadTerminalAuthority(
    // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: the steps of this part of the start.
    starting as unknown as OrcaRuntimeService,
    async (_step, run) => run(),
    new OrcadFeatureReadiness(),
    getLocalPtyProvider
  )
  await new Promise((resolve) => setImmediate(resolve))
  expect(comesBackWith).toEqual([])
  setActiveTeamDirectory(directory)
  expect(await chat).toMatchObject({ ORCA_TEAM_USER_ID: 'mia' })
  await vi.waitFor(() => expect(comesBackWith).toEqual([{ as: 'mia', ...HERS }]))
})

it('the server does not bring back a worker whose person lost the project', async () => {
  signIn([])
  const { lost } = afterRestart(true)
  await vi.waitFor(() => expect(lost).toHaveBeenCalledOnce())
  expect(comesBackWith).toEqual([])
})

it('an admin who brings it back gets only its conversation', async () => {
  signIn([])
  const { pressResume } = afterRestart(false)
  expect(await runWithActiveRpcCaller(laptopOf('sam'), pressResume)).toBe(true)
  expect(comesBackWith).toEqual([{ as: 'sam', recipe: undefined, session: PLAIN.session }])
})
