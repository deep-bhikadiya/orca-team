// Whose bots a member can reach is tried with every call in team-method-census.test.ts. Here is what a bot could give a
// member, or anyone who writes to it, that they have nowhere else.
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import type { StructuredAgentSessionHost } from '../../native-chat/agent-session-wire/host/structured-agent-session-host'
import { setStructuredAgentSessionHost } from '../../native-chat/agent-session-wire/host/structured-agent-session-registry'
import {
  OWNER_RPC_CALLER_SCOPE,
  denyRpcMethodForCaller
} from '../../runtime/rpc/callers/rpc-caller-scope'
import {
  EVERY_METHOD,
  MIA,
  MIAS_BOT,
  answerTo,
  isAdminOnly,
  signMiaIn,
  signOut,
  type AnyMethod
} from '../authz/team-method-census.test-support'
import type { TeamUser } from '../store/team-store-types'
import { TeamDirectory, setActiveTeamDirectory } from '../authz/team-directory'
import { projectOfChat } from '../authz/team-named-projects'
import { teamProjectMembership } from '../authz/team-project-scope'
import { admitLocalCall } from './team-bot-caller'
import { setChatDoorServer } from './team-chat-doors'

beforeEach(signMiaIn)
afterEach(() => {
  setStructuredAgentSessionHost(null)
  setChatDoorServer(null)
  signOut()
  vi.unstubAllEnvs()
})

const call = (name: string): AnyMethod => {
  const found = EVERY_METHOD.find((method) => method.name === name)
  expect(found, `Orca no longer has ${name}: see what does its work now`).toBeDefined()
  return found!
}

it("gives a member's bot no call that is for admins, except in the apps an admin connected it to", () => {
  const onlyForBots = EVERY_METHOD.filter(
    (method) =>
      isAdminOnly(method) &&
      denyRpcMethodForCaller(MIAS_BOT, method.name, method.permission, method.share) === null
  ).map(({ name }) => name)
  expect(
    onlyForBots.filter(
      (name) => !/^google\.(gmail|calendar|contacts|drive|docs|sheets)\./.test(name)
    )
  ).toEqual([
    'connector.reply',
    'connector.wakeReplyPlace',
    'connector.postOwner',
    'connector.act',
    'connector.react',
    'connector.leaveThread',
    'google.readDownload'
  ])
})

it("keeps a member's bot from speaking as the server's owner by leaving out which bot it is", async () => {
  expect(await answerTo(call('google.gmail.search'), { query: 'salary' }, MIAS_BOT)).toBe('refused')
  expect(await answerTo(call('connector.postOwner'), { postId: '1', text: 'Hi' }, MIAS_BOT)).toBe(
    'refused'
  )
})

it("lets a member's bot run no command of their choice, and not choose who it answers in Slack", async () => {
  const own = { botId: 'bot-a' }
  const add = call('bots.tools.add')
  expect(await answerTo(add, { ...own, source: 'https://tools.example.com/mcp' }, MIA)).toBe('ran')
  expect(await answerTo(add, { ...own, source: 'npx -y some-server' }, MIA)).toBe('refused')
  expect(
    await answerTo(add, { ...own, config: { name: 'x', command: 'sh', args: [], env: [] } }, MIA)
  ).toBe('refused')

  const update = call('bots.update')
  expect(await answerTo(update, { ...own, updates: { name: 'Ada' } }, MIA)).toBe('ran')
  expect(await answerTo(update, { ...own, updates: { slackApps: [] } }, MIA)).toBe('refused')
  expect(await answerTo(update, { ...own, updates: { addMembers: [] } }, MIA)).toBe('refused')
})

it("keeps another person's bot out of a group, where it would read what the others write", async () => {
  const create = call('bots.groups.create')
  expect(await answerTo(create, { name: 'Mine', botIds: ['bot-a'] }, MIA)).toBe('ran')
  expect(await answerTo(create, { name: 'Ours', botIds: ['bot-a', 'bot-b'] }, MIA)).toBe('refused')
  // The owner may use both, but not mix them.
  const owner = { kind: 'owner' } as const
  expect(await answerTo(create, { name: 'Ours', botIds: ['bot-a', 'bot-b'] }, owner)).toBe(
    'refused'
  )
})

it("starts no worker for another person's item, whose title it would be told, and mails no bot about it", async () => {
  const start = call('orchestration.workerStart')
  const spec = { spec: 'Look at it', worktree: 'id:repo-a::/srv/a' }
  expect(await answerTo(start, { ...spec, origin: 'bot-item:item-a' }, MIAS_BOT)).toBe('ran')
  expect(await answerTo(start, { ...spec, origin: 'bot-item:item-b' }, MIAS_BOT)).toBe('refused')
  const send = call('orchestration.send')
  expect(await answerTo(send, { subject: 'Go on', item: 'item-b' }, MIAS_BOT)).toBe('refused')
})

it("names nobody's bots to one that gets a name wrong", async () => {
  const add = call('bots.items.add')
  const item = { title: 'Invoices', callerSessionId: undefined }
  expect(await answerTo(add, { ...item, forBot: 'me' }, MIAS_BOT)).toBe('ran')
  // Orca's own answer lists the bots there are.
  expect(await answerTo(add, { ...item, forBot: 'bot:nobody' }, MIAS_BOT)).toBe('refused')
})

it('lets a bot whose maker nobody noted reach its own home with separate accounts', () => {
  if (process.platform !== 'linux') {
    return
  }
  vi.stubEnv('ORCA_TEAM_ACCOUNTS', '1')
  const directory = new TeamDirectory()
  // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: only who they are and their role is read.
  const olivia = { id: 'olivia', role: 'owner', status: 'active' } as TeamUser
  directory.replace([olivia], [], [], { owners: [] }, undefined, [
    { projectId: 'folder:home-a', userId: null },
    { projectId: 'folder:home-b', userId: 'sam' }
  ])
  setActiveTeamDirectory(directory)
  const reach = teamProjectMembership(MIAS_BOT)
  expect(reach?.has('folder:home-a')).toBe(true)
  expect(reach?.has('folder:home-b')).toBe(false)
})

const MIAS_BOT_CHAT = '44444444-4444-4444-8444-444444444444'
const ANOTHER_CHAT = '33333333-3333-4333-8333-333333333333'

/** From here on the server knows Mia's bot's chat. */
function startChats(): void {
  const workspaces: Record<string, string> = { [MIAS_BOT_CHAT]: 'folder:home-a' }
  const getConversation = (id: string) =>
    workspaces[id] ? { location: { workspaceId: workspaces[id] } } : null
  // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: where a chat is, is all that is read.
  setStructuredAgentSessionHost({
    deps: { store: { getConversation } }
  } as unknown as StructuredAgentSessionHost)
  setChatDoorServer({
    projectOf: projectOfChat,
    sharedBy: (project) => project,
    runtime: () => ({ runtimeId: 'runtime', startedAt: 0 }),
    listen: () => () => {}
  })
}

const local = (claims: object, door?: string) =>
  admitLocalCall(
    { id: '1', authToken: '', method: 'bots.list', ...claims },
    OWNER_RPC_CALLER_SCOPE,
    door
  )
const fromChat = (agentSessionId: string) => ({
  orchestrationCompatibilityEvidence: { agentSessionId }
})

it("lets nothing in through a bot's own door as another chat or from a terminal", () => {
  startChats()
  const through = (claims: object) => local(claims, 'folder:home-a')
  expect(through({ memberCheckChat: ANOTHER_CHAT })).toHaveProperty('refusal')
  expect(through({ params: { callerSessionId: ANOTHER_CHAT } })).toHaveProperty('refusal')
  expect(through(fromChat(ANOTHER_CHAT))).toHaveProperty('refusal')
  expect(through(fromChat(MIAS_BOT_CHAT))).toMatchObject({
    callerScope: { teamBotHome: 'folder:home-a' }
  })
  expect(
    through({ orchestrationCompatibilityEvidence: { terminalHandle: 'term_b', paneKey: 'x' } })
  ).toEqual({
    request: { id: '1', authToken: '', method: 'bots.list' },
    callerScope: { kind: 'owner', teamBotHome: 'folder:home-a' }
  })
})

it("doesn't take a bot for the server's owner while the server starts", () => {
  expect(local(fromChat(MIAS_BOT_CHAT))).toMatchObject({ code: 'runtime_unavailable' })
  expect(local({})).toMatchObject({ callerScope: OWNER_RPC_CALLER_SCOPE })
  startChats()
  expect(local(fromChat(MIAS_BOT_CHAT))).toMatchObject({
    callerScope: { teamBotHome: 'folder:home-a' }
  })
})

it("lets a member not delete their bot's home and leave the bot without one", async () => {
  const remove = call('folderWorkspace.delete')
  expect(await answerTo(remove, { folderWorkspaceId: 'home-a' }, MIA)).toBe('refused')
})

it("keeps a bot away from what runs under its person's own account", () => {
  const isRefused = (name: string): boolean => {
    const { permission, share } = call(name)
    return denyRpcMethodForCaller(MIAS_BOT, name, permission, share) !== null
  }
  expect(isRefused('terminal.send')).toBe(false)
  if (process.platform !== 'linux') {
    return
  }
  vi.stubEnv('ORCA_TEAM_ACCOUNTS', '1')
  const opens = ['terminal.create', 'terminal.send', 'layout.apply', 'agentSession.send']
  expect(opens.filter((name) => !isRefused(name))).toEqual([])
  expect(isRefused('orchestration.send')).toBe(false)
})
