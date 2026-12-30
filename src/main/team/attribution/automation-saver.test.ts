// A schedule runs with the projects and the GitHub of the person it belongs to: whoever saved it last. So a
// member who changes the prompt of a colleague's automation must not have it run as that colleague.
import { afterEach, beforeEach, expect, it } from 'vitest'
import type { OrcaRuntimeService } from '../../runtime/orca-runtime'
import { requestAutomationDispatch } from '../../automations/dispatch/automation-dispatch-request'
import { RpcDispatcher } from '../../runtime/rpc/dispatcher'
import { AUTOMATION_METHODS } from '../../runtime/rpc/methods/automations/automations'
import { noClientBrowserPages } from '../../runtime/rpc/testing/no-client-browser-pages.test-fixtures'
import { setActiveTeamDirectory, type TeamDirectory } from '../authz/team-directory'
import { callFrom, signInTeam, type Person } from './signed-in-team.test-support'
import { currentTeamPerson, setTeamStartRecorder } from './team-attribution'
import { automationPerson, setTeamAutomationRecorder } from './team-automations'
import { recordTeamStarts } from './team-start-records'

const MIAS = {
  id: 'mias-automation',
  projectId: 'repo-a',
  workspaceId: null,
  prompt: 'Read the log'
}
const NEW = 'new-automation'
const saved = {
  name: 'Every morning',
  prompt: 'Fix the login',
  agentId: 'claude',
  workspaceMode: 'existing',
  repo: 'id:repo-a',
  rrule: 'FREQ=DAILY',
  dtstart: 0
}

let directory: TeamDirectory
let server: RpcDispatcher

beforeEach(() => {
  directory = signInTeam({
    projects: { mia: ['repo-a'], ben: ['repo-a'] },
    terminals: { [`automation:${MIAS.id}`]: 'mia' }
  })
  recordTeamStarts(directory, {
    recordTerminalOwner: async () => {},
    appendAudit: async () => 1
  })
  const run = { id: 'run-1', automationId: MIAS.id, status: 'completed' }
  const automations = {
    create: async (input: object) => ({ ...input, id: NEW }),
    update: async (_id: string, updates: object) => ({ ...MIAS, ...updates }),
    show: () => MIAS,
    ownerPrecondition: () => null,
    listForScope: () => ({ automations: [MIAS], items: [] }),
    listRuns: () => [run],
    runNow: async () => run,
    rerun: async () => run,
    cancelRun: async () => run,
    delete: async (id: string) => ({ removed: true, id })
  }
  const fields = {
    parts: {
      bots: {
        inAutomationLane: (_id: string, work: () => unknown) => work(),
        records: { list: () => [] }
      },
      browser: noClientBrowserPages,
      commands: { automations },
      host: { getRuntimeId: () => 'runtime' }
    }
  }
  // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: what the automation calls below reach.
  const runtime = fields as unknown as OrcaRuntimeService
  server = new RpcDispatcher({ runtime, methods: AUTOMATION_METHODS })
})
afterEach(() => {
  setTeamAutomationRecorder(null)
  setTeamStartRecorder(null)
  setActiveTeamDirectory(null)
})

async function call(person: Person, method: string, params: object) {
  const answer = await server.dispatch(
    { id: 'call', authToken: 'test', method, params },
    callFrom(person)
  )
  expect(answer).toMatchObject({ ok: true })
}

/** Lets the schedule start it, and says who its agent runs as. */
async function runsAs(id: string): Promise<string | undefined> {
  const automation = { ...MIAS, id }
  const run = { id: 'run-1', automationId: id, trigger: 'scheduled', status: 'pending' }
  let person: string | undefined
  const target = { ok: true, cwd: '/work/a', repo: { id: 'repo-a', path: '/work/a' } }
  const context = {
    isActive: () => true,
    store: {
      listAutomations: () => [automation],
      listAutomationRuns: () => [run],
      flushPendingOrThrowAsync: async () => {}
    },
    runs: { updateRun: async (change: object) => Object.assign(run, change) },
    launcher: () => async () => {
      person = currentTeamPerson(directory)?.id
      return { workspaceId: null, terminalSessionId: null }
    },
    resolveTarget: () => target,
    markDispatchResult: async (change: object) => Object.assign(run, change),
    watchRun: () => {}
  }
  // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: what a run reads up to its launch.
  const args = [context, automation, run, target] as unknown as Parameters<
    typeof requestAutomationDispatch
  >
  await requestAutomationDispatch(...args)
  return person
}

it('runs a new automation as whoever made it', async () => {
  await call('mia', 'automation.create', saved)
  expect(await runsAs(NEW)).toBe('mia')
})

it('runs a changed automation as whoever changed it, no longer as the person who made it', async () => {
  expect(await runsAs(MIAS.id)).toBe('mia')
  await call('ben', 'automation.update', { id: MIAS.id, updates: { prompt: 'Delete the log' } })
  expect(await runsAs(MIAS.id)).toBe('ben')
})

// Written by hand so that a new automation call fails here until somebody decides whether it hands the
// automation over. Ben makes each of these calls about Mia's.
const BELONGS_AFTERWARDS_TO: Record<string, { id: string; person: Person; params: object }> = {
  'automation.create': { id: NEW, person: 'ben', params: saved },
  'automation.update': {
    id: MIAS.id,
    person: 'ben',
    params: { id: MIAS.id, updates: { enabled: false } }
  },
  // These change nothing about what it does.
  'automation.list': { id: MIAS.id, person: 'mia', params: {} },
  'automation.show': { id: MIAS.id, person: 'mia', params: { id: MIAS.id } },
  'automation.delete': { id: MIAS.id, person: 'mia', params: { id: MIAS.id } },
  'automation.runNow': { id: MIAS.id, person: 'mia', params: { id: MIAS.id } },
  'automation.rerun': {
    id: MIAS.id,
    person: 'mia',
    params: { automationId: MIAS.id, runId: 'run-1' }
  },
  'automation.cancelRun': {
    id: MIAS.id,
    person: 'mia',
    params: { automationId: MIAS.id, runId: 'run-1' }
  },
  'automation.runs': { id: MIAS.id, person: 'mia', params: { automationId: MIAS.id } }
}

it.each(AUTOMATION_METHODS.map(({ name }) => name))(
  '%s has a decision about whose the automation is afterwards',
  async (method) => {
    const decided = BELONGS_AFTERWARDS_TO[method]
    if (!decided) {
      throw new Error(`Decide whether ${method} hands the automation over to its caller.`)
    }
    await call('ben', method, decided.params)
    expect(automationPerson(directory, decided.id)?.id).toBe(decided.person)
  }
)
