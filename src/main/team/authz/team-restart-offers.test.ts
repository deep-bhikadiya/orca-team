import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import type { StructuredAgentSessionHost } from '../../native-chat/agent-session-wire/host/structured-agent-session-host'
import { setStructuredAgentSessionHost } from '../../native-chat/agent-session-wire/host/structured-agent-session-registry'
import type { RpcContext, RpcMethod } from '../../runtime/rpc/core'
import { STRUCTURED_AGENT_SESSION_RESTART_RESUME_METHODS } from '../../runtime/rpc/methods/structured-sessions/conversation/structured-agent-session-restart-resume'
import type { TeamUser } from '../store/team-store-types'
import { TeamDirectory, setActiveTeamDirectory } from './team-directory'
import { admitTeamProjectCall } from './team-project-scope'

/** Chats by id: `theirs` is a colleague's in the member's project, `elsewhere` is in another one. */
const WORKSPACES: Record<string, string> = {
  mine: 'repo-a::/w/a',
  'mine-failed': 'repo-a::/w/a',
  theirs: 'repo-a::/w/a',
  elsewhere: 'repo-b::/w/b'
}
const row = (sessionId: string) => ({
  sessionId,
  agent: 'claude',
  latestPrompt: `ask ${sessionId}`
})
const ids = (rows: unknown): unknown =>
  Array.isArray(rows) ? rows.map((entry) => entry.sessionId) : rows

const restartResume = {
  list: vi.fn(async () => ['mine', 'theirs', 'elsewhere'].map(row)),
  listFailures: vi.fn(async () => ['mine-failed', 'elsewhere'].map(row)),
  dismiss: vi.fn(async (sessionIds?: string[]) => sessionIds?.length ?? 99),
  continueAfterRestart: vi.fn(async () => ({
    resumed: [],
    continued: ['mine', 'elsewhere'].map(row),
    skipped: ['mine', 'theirs', 'elsewhere']
  }))
}
const workers = {
  list: () => [{ ...row('worker'), surface: 'terminal' }],
  owned: (named: string[]) => named.filter((id) => id === 'worker'),
  dismiss: vi.fn((named: string[]) => named.length),
  continue: vi.fn(async (named: string[]) => named.map(row))
}
const store = {
  getConversation: (id: string) =>
    WORKSPACES[id] ? { location: { workspaceId: WORKSPACES[id] } } : null
}
const runtime = {
  parts: {
    host: { openAgentSessionRecordStore: async () => store },
    recovery: { terminalWorkerRestartOffers: workers },
    layout: {
      answerLayoutWrite: async (answer: () => Promise<object>) => ({
        ...(await answer()),
        frameSeq: 1
      })
    },
    chats: {
      structuredAgentSessionLaunchContinuation: {
        taken: Promise.resolve(['mine', 'elsewhere'].map(row)),
        done: Promise.resolve({ continued: new Set(['mine', 'elsewhere']) }),
        markAnswered: () => {}
      }
    }
  }
}

const user = (id: string, role: TeamUser['role']): TeamUser => ({
  id,
  email: `${id}@example.com`,
  displayName: id,
  gitName: null,
  gitEmail: null,
  role,
  status: 'active',
  hasPassword: true,
  createdAt: 0,
  updatedAt: 0,
  lastSignInAt: null
})

beforeEach(() => {
  vi.clearAllMocks()
  const directory = new TeamDirectory()
  directory.replace(
    [user('mem', 'member'), user('col', 'member')],
    [{ deviceId: 'd', userId: 'mem', label: null, linkedAt: 0, linkedBy: null, revokedAt: null }],
    [{ userId: 'mem', projectId: 'repo-a' }],
    { owners: [{ handle: 'theirs', userId: 'col' }] }
  )
  setActiveTeamDirectory(directory)
  // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: only what the restart calls read.
  const host = { restartResume, reads: { knownAgentIds: () => [] }, deps: { store } } as unknown
  // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: as above.
  setStructuredAgentSessionHost(host as StructuredAgentSessionHost)
})
afterEach(() => {
  setStructuredAgentSessionHost(null)
  setActiveTeamDirectory(null)
})

async function call(name: string, params: object): Promise<Record<string, unknown>> {
  const method = STRUCTURED_AGENT_SESSION_RESTART_RESUME_METHODS.find(
    (entry) => entry.name === name
  )
  const admitted = admitTeamProjectCall(
    { kind: 'runtime-paired', grants: [], teamDeviceIds: ['d'] },
    // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: the real method, called with the params its schema allows.
    method as unknown as RpcMethod,
    params
  )
  if ('refusal' in admitted) {
    throw new Error(admitted.refusal)
  }
  // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: only what the restart calls read.
  const answer = await admitted.method.handler(params, { runtime } as unknown as RpcContext)
  // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: these methods answer with objects.
  return answer as Record<string, unknown>
}

it("shows a member the offers of their projects' chats, with no terminal workers", async () => {
  const offers = await call('agentSession.restartResumable', {})
  expect(ids(offers.sessions)).toEqual(['mine', 'theirs'])
  expect(ids(offers.failed)).toEqual(['mine-failed'])
  const taken = await call('agentSession.restartLaunchSettled', { until: 'taken' })
  expect(ids(taken.sessions)).toEqual(['mine'])
  const settled = await call('agentSession.restartLaunchSettled', {})
  expect(settled.continuedSessionIds).toEqual(['mine'])
})

it("continues and dismisses only chats of a member's projects when the call names none", async () => {
  const answer = await call('agentSession.restartContinue', {})
  expect(restartResume.continueAfterRestart.mock.calls[0]).toContainEqual(['mine', 'theirs'])
  expect(workers.continue).toHaveBeenCalledWith([])
  expect(ids(answer.continued)).toEqual(['mine'])
  expect(answer.skipped).toEqual(['mine', 'theirs'])

  expect(await call('agentSession.restartResumableDismiss', {})).toMatchObject({ dismissed: 3 })
  expect(restartResume.dismiss.mock.calls[0]).toContainEqual(['mine', 'theirs', 'mine-failed'])
  expect(workers.dismiss).toHaveBeenCalledWith([])
})

it('never acts on a terminal worker or another project a member names', async () => {
  await call('agentSession.restartContinue', { sessionIds: ['mine', 'worker'] })
  expect(restartResume.continueAfterRestart.mock.calls[0]).toContainEqual(['mine'])
  expect(workers.continue).toHaveBeenCalledWith([])
  // Nothing of theirs left must not turn into "all of them".
  expect(
    await call('agentSession.restartResumableDismiss', { sessionIds: ['worker'] })
  ).toMatchObject({ dismissed: 0 })
  await expect(
    call('agentSession.restartResumableDismiss', { sessionIds: ['elsewhere'] })
  ).rejects.toThrow('do not have access')
  expect(restartResume.dismiss).not.toHaveBeenCalled()
})
