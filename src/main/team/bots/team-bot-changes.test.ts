import { afterEach, expect, it, vi } from 'vitest'
import { makeTestBot } from '#shared/bots/core/bot.test-fixture'
import { botToolsEpoch } from '../../bots/tools/bot-tools-revision'
import { botHomeFolder } from '../../bots/workspaces/bot-home'
import {
  HOST_TEST_LOCATION,
  HOST_TEST_SESSION as CHAT
} from '../../native-chat/agent-session-wire/host/testing/structured-agent-session-host-test-data.test-fixture'
import { eventually } from '../../native-chat/agent-session-wire/host/testing/structured-agent-session-queued-message-rig-provider.test-fixture'
import {
  createQueuedMessageTestRig,
  type QueuedMessageTestRig
} from '../../native-chat/agent-session-wire/host/testing/structured-agent-session-queued-message-rig.test-fixture'
import { setStructuredAgentSessionHost } from '../../native-chat/agent-session-wire/host/structured-agent-session-registry'
import type { OrcaRuntimeService } from '../../runtime/orca-runtime'
import { TeamDirectory, setActiveTeamDirectory } from '../authz/team-directory'
import type { TeamUser } from '../store/team-store-types'
import { followBotPeople } from './team-bot-changes'
import { setTeamBotRuntime } from './team-bot-runtime'

let rig: QueuedMessageTestRig | undefined

afterEach(async () => {
  setStructuredAgentSessionHost(null)
  setActiveTeamDirectory(null)
  setTeamBotRuntime(null)
  await rig?.dispose()
  rig = undefined
})

function teamWithBot() {
  const directory = new TeamDirectory()
  const bot = makeTestBot({
    id: 'bot-scout',
    folderWorkspaceId: 'scout',
    skillProjects: ['repo-a', 'repo-b']
  })
  // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: what following the bots' people reads, with no mail held.
  setTeamBotRuntime({
    parts: {
      host: { store: null },
      bots: {
        wiredBots: () => [bot],
        records: { list: () => [bot] },
        botChangeNotices: { changed: vi.fn() }
      },
      events: { notifyMcpServersChanged: vi.fn(), notifyAutomationsChanged: vi.fn() },
      orchestration: { getOrchestrationDb: () => null }
    }
  } as unknown as OrcaRuntimeService)
  const load = (status: TeamUser['status'], projects: readonly string[]) =>
    directory.replace(
      [
        {
          id: 'mia',
          email: 'mia@example.com',
          displayName: 'Mia',
          gitName: null,
          gitEmail: null,
          role: 'member',
          status,
          hasPassword: true,
          createdAt: 0,
          updatedAt: 0,
          lastSignInAt: null
        }
      ],
      [],
      projects.map((projectId) => ({ userId: 'mia', projectId })),
      {},
      {},
      [{ projectId: 'folder:scout', userId: 'mia' }]
    )
  setActiveTeamDirectory(directory)
  return { bot, load, onLoaded: followBotPeople() }
}

it("ends a bot's running turn as soon as its person is suspended", async () => {
  const { load, onLoaded } = teamWithBot()
  load('active', [])
  rig = await createQueuedMessageTestRig({
    location: { ...HOST_TEST_LOCATION, workspaceId: 'folder:scout' }
  })
  const { host } = rig
  await rig.workingSend()
  setStructuredAgentSessionHost(host)
  const agent = () => host.collaboratorsForTests().sessions.get(CHAT)?.child
  onLoaded()
  expect(agent()).toBeDefined()
  load('suspended', [])
  onLoaded()
  await eventually(() => expect(agent()).toBeUndefined())
})

it("starts a bot's running chats anew when its person loses a project it was set up with", () => {
  const { bot, load, onLoaded } = teamWithBot()
  const epoch = () => botToolsEpoch(botHomeFolder(bot))
  const first = epoch()
  load('active', ['repo-a', 'repo-b'])
  onLoaded()
  load('active', ['repo-a', 'repo-b', 'repo-c'])
  onLoaded()
  expect(epoch()).toBe(first)
  load('active', ['repo-a', 'repo-c'])
  onLoaded()
  expect(epoch()).toBe(first + 1)
})
