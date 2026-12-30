// A closed tab may leave its agent at work on a team server. Once that agent asks something, its tab must
// come back by itself: with no tab, nobody would see the question. The chat host has to report it.
import { afterEach, expect, it, vi } from 'vitest'
import { z } from 'zod'
import type { AgentSessionStatusSummary } from '../../../shared/agent-session/agent-session-wire'
import { getStructuredAgentSessionHost } from '../../native-chat/agent-session-wire/host/structured-agent-session-registry'
import { createStructuredAgentSessionLogger } from '../../native-chat/agent-session-wire/host/structured-agent-session-logger'
import {
  authorityProfile,
  AuthorityRuntime,
  root
} from '../../runtime/agent-session/lifecycle/structured-agent-session-tab-authority.test-support'
import { openTestAgentSessionRecordStoreSlot } from '../../runtime/agent-session/records/agent-session-record-store-test-harness'
import { RpcDispatcher } from '../../runtime/rpc/dispatcher'
import { DEFAULT_RPC_DISPATCH_CONFIG } from '../../runtime/rpc/methods/eager-rpc-method-registry'
import { callFrom, signInTeam } from '../attribution/signed-in-team.test-support'
import { setActiveTeamDirectory } from './team-directory'

const CHAT = 'chat-shared-0001'
const Tabs = z.object({ tabs: z.array(z.looseObject({ sessionId: z.string().optional() })) })

afterEach(() => setActiveTeamDirectory(null))

it('brings the closed tab of a chat back for everyone once its agent needs an answer', async () => {
  const profile = await authorityProfile([CHAT], { visible: [CHAT] })
  const runtime = new AuthorityRuntime(profile.profile)
  await openTestAgentSessionRecordStoreSlot({
    stateDirectory: root,
    hostId: 'local',
    legacySessionTabIds: runtime.capturedSelection(),
    teammateHomeBots: () => [],
    logger: createStructuredAgentSessionLogger()
  })
  await runtime.parts.chatHost.ensureStructuredAgentSessionHost()
  const host = getStructuredAgentSessionHost()
  if (!host) {
    throw new Error('the chat host must be installed')
  }
  const project = `folder:${profile.folderId}`
  signInTeam({ projects: { mia: [project], ben: [project] } })
  const dispatcher = new RpcDispatcher({ runtime, ...DEFAULT_RPC_DISPATCH_CONFIG })
  const worktree = `id:${profile.workspace}`
  const call = async (person: string, method: string, params: object) => {
    const reply = await dispatcher.dispatch(
      { id: `${method}-${person}`, authToken: '', method, params: { worktree, ...params } },
      callFrom(person)
    )
    if (!reply.ok) {
      throw new Error(reply.error.message)
    }
    return reply.result
  }
  const chatsOf = async (person: string) =>
    Tabs.parse(await call(person, 'session.tabs.list', {})).tabs.flatMap(
      ({ sessionId }) => sessionId ?? []
    )
  // No agent runs here, so the test says what one would be doing.
  const agentIs = (status: 'working' | 'attention'): AgentSessionStatusSummary => ({
    sessionId: CHAT,
    workspaceId: profile.workspace,
    agent: 'codex',
    status,
    latestPrompt: 'fix the login',
    updatedAt: 1
  })
  vi.spyOn(host, 'readStatusSummary').mockReturnValue(agentIs('working'))

  expect(await chatsOf('ben')).toEqual([CHAT])
  await call('mia', 'session.tabs.close', { tabId: `agent-session:${CHAT}`, reason: 'user' })
  expect(await chatsOf('ben')).toEqual([])
  host.deps.onSessionStatusChanged?.(agentIs('working'), { replay: false })
  host.deps.onSessionStatusChanged?.(agentIs('attention'), { replay: false })
  await vi.waitFor(async () => expect(await chatsOf('ben')).toEqual([CHAT]), 10_000)
  expect(await chatsOf('mia')).toEqual([CHAT])
})
