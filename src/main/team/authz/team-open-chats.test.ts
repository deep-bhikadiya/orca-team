import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import type { StructuredAgentSessionHost } from '../../native-chat/agent-session-wire/host/structured-agent-session-host'
import { setStructuredAgentSessionHost } from '../../native-chat/agent-session-wire/host/structured-agent-session-registry'
import type { RpcContext, RpcMethod } from '../../runtime/rpc/core'
import { TeamAccessService } from '../admin/team-access-service'
import { setTeamRuntime, type TeamRuntime } from '../admin/team-runtime'
import type { TeamUser } from '../store/team-store-types'
import type { TeamStoreRemote } from '../store/team-store-ops'
import { TeamDirectory, setActiveTeamDirectory } from './team-directory'
import { admitTeamProjectCall } from './team-project-scope'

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
const people = [user('mia', 'member'), user('sam', 'member')]
const device = {
  deviceId: 'laptop',
  userId: 'mia',
  label: null,
  linkedAt: 0,
  linkedBy: null,
  revokedAt: null
}
const miasLaptop = { kind: 'runtime-paired' as const, grants: [], teamDeviceIds: ['laptop'] }

/** Sam started this chat in a project Mia has too. */
const CHAT = 'sams-chat'
const store = {
  getConversation: (id: string) =>
    id === CHAT ? { location: { workspaceId: 'repo-a::/w/a' } } : null
}
const approvalPrompt = async () => ({
  body: {
    kind: 'approval',
    options: [
      { id: 'yes', intent: 'allow_once' },
      { id: 'no', intent: 'reject_once' }
    ]
  }
})
const audit = vi.fn(async (_entry: { action: string }) => {})
let directory: TeamDirectory

beforeEach(() => {
  audit.mockClear()
  directory = new TeamDirectory()
  directory.replace(people, [device], [{ userId: 'mia', projectId: 'repo-a' }], {
    owners: [{ handle: CHAT, userId: 'sam' }]
  })
  setActiveTeamDirectory(directory)
  // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: only what the calls below read.
  const host = { deps: { store }, reads: { approvalPrompt } } as unknown
  // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: as above.
  setStructuredAgentSessionHost(host as StructuredAgentSessionHost)
  // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: the log reads nothing else.
  setTeamRuntime({
    directory,
    store: { getUser: async () => people[0], appendAudit: audit }
  } as unknown as TeamRuntime)
})
afterEach(() => {
  vi.useRealTimers()
  setTeamRuntime(null)
  setStructuredAgentSessionHost(null)
  setActiveTeamDirectory(null)
})

const worker = { worktree_id: 'repo-a::/w/b' }
const context = {
  caller: { kind: 'paired-device', deviceId: 'laptop' },
  clientKind: 'mobile',
  runtime: {
    parts: {
      host: { openAgentSessionRecordStore: async () => store },
      records: { getTerminalHandleForPaneKey: () => undefined },
      // A worker of Sam's chat, in a terminal.
      orchestration: {
        getExistingOrchestrationDb: () => ({
          workerDispatches: { getWorkerDispatch: () => worker },
          dispatches: { getDispatchContextById: () => null },
          remoteAttachments: { getRemoteDispatchAttachment: () => worker }
        })
      }
    }
  }
}

function admit(name: string, params: object, answer: object = { ok: true }) {
  // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: a minimal unary method.
  const method = { name, handler: async () => answer } as unknown as RpcMethod
  const admitted = admitTeamProjectCall(miasLaptop, method, params)
  if ('refusal' in admitted) {
    throw new Error(admitted.refusal)
  }
  return () =>
    // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: only the saved chats are read.
    admitted.method.handler(params as never, context as unknown as RpcContext)
}

it.each(['send', 'cancel', 'respondToQuestion', 'respondToApproval', 'rename', 'delete'])(
  "lets a member %s in a colleague's chat until they lose the project",
  async (name) => {
    const params = { envelope: { sessionId: CHAT }, itemId: 'item', optionId: 'yes' }
    const call = admit(`agentSession.${name}`, params)
    await expect(call()).resolves.toMatchObject({ ok: true })
    // The same open connection, and a call that was already let in.
    directory.replace(people, [device], [], { owners: [{ handle: CHAT, userId: 'sam' }] })
    await expect(call()).rejects.toThrow('do not have access')
  }
)

it('logs who approved a request and who deleted a chat, and nothing that did not happen', async () => {
  const now = 1_800_000_000_000
  vi.useFakeTimers({ toFake: ['Date'], now })
  const by = (resolvedBy: string, resolvedAt = now) => ({
    ok: true,
    replayed: false,
    value: { resolution: { resolvedBy, resolvedAt } }
  })
  const answer = (optionId: string, result: object) =>
    admit(
      'agentSession.respondToApproval',
      { envelope: { sessionId: CHAT }, itemId: 'item', optionId },
      result
    )()
  await answer('no', by('laptop'))
  await answer('yes', { ok: false })
  await answer('yes', { ...by('laptop'), replayed: true })
  // Somebody was faster, or Mia herself was before.
  await answer('yes', by('sams-laptop'))
  await answer('yes', by('laptop', now - 60_000))
  await admit('agentSession.delete', { sessionId: CHAT }, { outcome: 'refused' })()
  const answerWorker = (decision: string) =>
    admit('orchestration.approvalAnswer', { dispatch: 'ctx_1', prompt: 'item', decision }, {})()
  await answerWorker('deny')
  expect(audit).not.toHaveBeenCalled()

  await answer('yes', by('laptop'))
  await answerWorker('allow')
  await admit('agentSession.delete', { sessionId: CHAT }, { outcome: 'deleted' })()
  const logged = { actorUserId: 'mia', detail: { projectId: 'repo-a' } }
  expect(audit.mock.calls).toEqual([
    [{ ...logged, action: 'chat.approved' }],
    [{ ...logged, action: 'chat.approved' }],
    [{ ...logged, action: 'chat.deleted' }]
  ])
})

it("shares terminals but no chats, and gives nobody someone's chat without a project", async () => {
  const grantSessionAccess = vi.fn(async (grant: object) => grant)
  const access = new TeamAccessService({
    // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: a grant reaches nothing else.
    store: {
      userHasPermission: async () => true,
      grantSessionAccess,
      appendAudit: audit
    } as unknown as TeamStoreRemote,
    reloadDirectory: () => {},
    noteProjects: () => {},
    unsavedStarts: () => [],
    isOwnChat: (project) => project === 'folder:own'
  })
  const grant = (terminal: string) =>
    access.grantSessionAccess(user('ben', 'owner'), { userId: 'mia', terminal, level: 'control' })
  await expect(grant(CHAT)).rejects.toThrow('Only terminals')
  expect(grantSessionAccess).not.toHaveBeenCalled()
  await grant('term_1')
  expect(grantSessionAccess).toHaveBeenCalled()
  const own = { userId: 'mia', projectId: 'folder:own', level: 'use' } as const
  const refusal = 'only for the person who started it'
  await expect(access.grantProject(user('ben', 'owner'), own)).rejects.toThrow(refusal)
  await expect(access.revokeProject(user('ben', 'owner'), 'mia', 'folder:own')).rejects.toThrow(
    refusal
  )
})
