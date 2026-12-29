// What a member's app really receives, searched for a word that only the other project contains. It needs no
// knowledge of the answers' fields, so it still notices when upstream renames one and a filter finds nothing
// to take out, or when a new list is born that no filter knows.
import { expect, it, vi } from 'vitest'
import type { AgentSessionTurnCompletionEvent } from '../../shared/agent-session/view/agent-session-turn-completion-wire'
import { eraseRpcMethods, isStreamingMethod } from '../runtime/rpc/core'
import { loadAllRpcMethods } from '../runtime/rpc/methods/rpc-method-registry'
import { MOBILE_RPC_METHOD_ALLOWLIST } from '../runtime/rpc/server/runtime-rpc-mobile-method-allowlist'
import {
  CANARY,
  CANARY_CHAT,
  GARDEN_CHAT,
  MIA,
  SAM,
  startTeamServer,
  type Connection,
  type TeamServer
} from './team-server-people.test-support'
import { phoneOf } from './team-member-phone.test-support'

const ALL_RPC_METHODS = await loadAllRpcMethods()

type Project = TeamServer['projects']['garden']
type Caller = Pick<Connection, 'call' | 'request' | 'socket'>

/** What Sam, an admin, works on in Mia's own project: his session is his until he shares it. */
const SAMS_TASK = 'sams-private-task'

// Every list that tells its reader about whole projects, with what it is asked. Add a new one here.
const LISTS: Readonly<Record<string, unknown>> = {
  'agent.list': {},
  'automation.list': {},
  'folderWorkspace.list': {},
  'notifications.getMissedSince': { lastSeenSeq: 0 },
  'project.list': {},
  'projectGroup.list': {},
  'projectHostSetup.list': {},
  'repo.list': {},
  'session.tabs.listAll': {},
  'skills.discover': {},
  'terminal.list': {},
  'workspaceSpace.analyze': {},
  'workspaceSpace.getAnalysisPage': {},
  'workspaceSpace.getCachedAnalysis': {},
  'worktree.list': {},
  'worktree.ps': {}
}

// The live updates about whole projects. Add a new one here, with what makes it say something.
const STREAMS: Readonly<Record<string, unknown>> = {
  'agentSession.subscribeStatus': null,
  'agentSession.subscribeTurnCompletions': {},
  'layout.subscribe': {},
  'notifications.subscribe': {},
  'runtime.clientEvents.subscribe': null,
  'session.tabs.subscribeAll': null
}

/** Of those, the ones that show what an agent in a terminal works on. */
const NAMES_TASKS = [
  'layout.subscribe',
  'runtime.clientEvents.subscribe',
  'session.tabs.subscribeAll'
]

/** Reports on the projects while it measures them, and ends. */
const DISK_SCAN = 'workspaceSpace.analyzeStream'

/** Upstream's own review calls a method "filtered" when its answer spans workspaces. */
const spansWorkspaces = eraseRpcMethods(ALL_RPC_METHODS).filter(
  (method) =>
    typeof method.callers.teammate === 'object' &&
    method.callers.teammate.class === 'filtered' &&
    (method.permission === 'workspace' || method.permission === 'device-self') &&
    (method.params === null || method.params.safeParse({}).success)
)

/** Phones have fewer calls than computers. */
const onPhones = (methods: readonly string[]): string[] =>
  methods.filter((method) => MOBILE_RPC_METHOD_ALLOWLIST.has(method))

const says = (received: unknown, words: readonly string[]): boolean => {
  const text = JSON.stringify(received)
  return words.some((word) => text.includes(word))
}
const wordsOf = (project: Project, chat: string): string[] => [
  project.folder.name,
  project.folder.id,
  project.repoId,
  chat
]

/** An agent at work in a new terminal; `task` is in its title, its output and its prompt. */
async function startAgent(team: TeamServer, by: Caller, where: Project, task: string) {
  const tab = await team.openTerminal(by, where)
  // ast-grep-ignore: test-no-wall-clock -- the server compares it with the real clock
  const now = Date.now()
  team.runtime.parts.ingestion.onPtyData(
    tab.ptyId,
    `\x1b]0;${task} title\x07${task} output\r\n`,
    now
  )
  team.hooks.ingestTerminalStatus({
    paneKey: `${tab.parentTabId}:${tab.leafId}`,
    worktreeId: where.workspace,
    connectionId: null,
    payload: { state: 'working', prompt: `${task} prompt`, agentType: 'claude' }
  })
  return tab.parentTabId
}

async function diskScan(by: Caller): Promise<unknown[]> {
  const frames: unknown[] = []
  await by.socket.subscribe(DISK_SCAN, {}, 30_000, {
    onResponse: (frame) => frames.push(frame),
    onError: (error) => frames.push(error)
  })
  await vi.waitFor(() => expect(says(frames, ['"kind":"result'])).toBe(true), 30_000)
  return frames
}

const agentFinished = (team: TeamServer, where: Project): void =>
  void team.runtime.parts.events.mobileNotifications.dispatch({
    type: 'notification',
    source: 'agent-task-complete',
    title: `Finished in ${where.folder.name}`,
    body: '',
    worktreeId: where.workspace
  })

it(
  "a member's lists tell only about the project they were given",
  async () => {
    const team = await startTeamServer()
    const { garden, canary } = team.projects
    const mia = await team.connect(MIA)
    const phone = phoneOf(team, mia)
    await startAgent(team, team.owner, canary, CANARY)
    await startAgent(team, await team.connect(SAM), garden, SAMS_TASK)
    await startAgent(team, mia, garden, 'water-the-plants')
    for (const project of [garden, canary]) {
      agentFinished(team, project)
      await team.owner.call('automation.create', {
        name: `${project.folder.name} every morning`,
        prompt: 'Tidy up',
        agentId: 'claude',
        rrule: 'FREQ=DAILY;BYHOUR=9;BYMINUTE=30',
        dtstart: Date.UTC(2100, 0, 1),
        repo: `id:${project.repoId}`,
        workspaceMode: 'new_per_run'
      })
    }

    const asked = {
      ...Object.fromEntries(
        spansWorkspaces
          .filter((method) => !isStreamingMethod(method))
          .map((method) => [method.name, method.params === null ? null : {}])
      ),
      ...LISTS
    }
    const answers = {
      owner: new Map<string, unknown>(),
      mia: new Map<string, unknown>(),
      phone: new Map<string, unknown>()
    }
    for (const [method, params] of Object.entries(asked)) {
      answers.owner.set(method, await team.owner.request(method, params))
      answers.mia.set(method, await mia.request(method, params))
      answers.phone.set(method, await phone.request(method, params))
    }
    answers.owner.set(DISK_SCAN, await diskScan(team.owner))
    answers.mia.set(DISK_SCAN, await diskScan(mia))
    const everyList = [...Object.keys(LISTS), DISK_SCAN].sort()
    const telling = (who: keyof typeof answers, words: readonly string[]): string[] =>
      [...answers[who]].flatMap(([method, answer]) => (says(answer, words) ? [method] : [])).sort()

    expect(telling('mia', wordsOf(canary, CANARY_CHAT))).toEqual([])
    expect(telling('mia', [SAMS_TASK])).toEqual([])
    expect(telling('phone', [...wordsOf(canary, CANARY_CHAT), SAMS_TASK])).toEqual([])
    // All would also be so if the lists were empty, refused or gone.
    expect(telling('mia', wordsOf(garden, GARDEN_CHAT))).toEqual(everyList)
    expect(telling('phone', wordsOf(garden, GARDEN_CHAT))).toEqual(onPhones(everyList))
    expect(telling('owner', wordsOf(canary, CANARY_CHAT))).toEqual(everyList)
    expect(telling('owner', [SAMS_TASK])).toEqual(
      expect.arrayContaining(['session.tabs.listAll', 'terminal.list', 'worktree.ps'])
    )
  },
  /* It starts a whole server. */ 120_000
)

it(
  "a member's live updates tell only about the project they were given",
  async () => {
    // A new kind of update about whole projects has to join the table, or nobody would look at it.
    expect(Object.keys(STREAMS)).toEqual(
      expect.arrayContaining(spansWorkspaces.filter(isStreamingMethod).map((method) => method.name))
    )
    const team = await startTeamServer()
    const { garden, canary } = team.projects
    const mia = await team.connect(MIA)
    const announceTurn = turnAnnouncer(team)
    const everyStream = Object.keys(STREAMS)
    const listen = async (by: Caller, methods = Object.keys(STREAMS)) => {
      const heard = new Map<string, unknown[]>()
      for (const method of methods) {
        const frames: unknown[] = []
        heard.set(method, frames)
        await by.socket.subscribe(method, STREAMS[method], 30_000, {
          onResponse: (frame) => frames.push(frame),
          onError: (error) => frames.push(error)
        })
      }
      return (words: readonly string[]): string[] =>
        [...heard].flatMap(([method, frames]) => (says(frames, words) ? [method] : []))
    }
    const ownerHeard = await listen(team.owner)
    const miaHeard = await listen(mia)
    const phoneHeard = await listen(phoneOf(team, mia), onPhones(everyStream))

    const workIn = async (by: Caller, project: Project, chat: string, task: string) => {
      const tab = await startAgent(team, by, project, task)
      agentFinished(team, project)
      announceTurn(project, chat)
      // Only words that this work brought about, except for the chat's name in the list of chats.
      return [tab, `Finished in ${project.folder.name}`, chat]
    }
    const hidden = await workIn(team.owner, canary, CANARY_CHAT, CANARY)
    await vi.waitFor(() => expect(ownerHeard(hidden)).toEqual(everyStream), 30_000)
    await workIn(await team.connect(SAM), garden, GARDEN_CHAT, SAMS_TASK)
    const everywhere = () => expect.arrayContaining([...NAMES_TASKS, ...ownerHeard([SAMS_TASK])])
    await vi.waitFor(() => expect(ownerHeard([SAMS_TASK])).toEqual(everywhere()), 30_000)
    // Each stream keeps its order: once Mia hears of her own work, all before it has reached her.
    const own = await workIn(mia, garden, GARDEN_CHAT, 'water-the-plants')
    await vi.waitFor(() => expect(miaHeard(own)).toEqual(everyStream), 30_000)
    // Orca itself keeps news of agents off a phone's client events: phones get it as notifications.
    const phoneStreams = onPhones(everyStream).filter(
      (one) => one !== 'runtime.clientEvents.subscribe'
    )
    await vi.waitFor(() => expect(phoneHeard(own)).toEqual(phoneStreams), 30_000)
    await vi.waitFor(() => expect(miaHeard(['water-the-plants'])).toEqual(everywhere()), 30_000)

    expect(miaHeard([...hidden, ...wordsOf(canary, CANARY_CHAT)])).toEqual([])
    expect(miaHeard([SAMS_TASK])).toEqual([])
    expect(phoneHeard([...hidden, ...wordsOf(canary, CANARY_CHAT), SAMS_TASK])).toEqual([])
  },
  /* It starts a whole server. */ 120_000
)

/** Says that a chat's turn ended, to everyone the chat host really has listening. */
function turnAnnouncer(team: TeamServer) {
  const listeners: ((event: AgentSessionTurnCompletionEvent) => void)[] = []
  const subscribe = team.host.subscribeTurnCompletions
  team.host.subscribeTurnCompletions = (subscriber) => {
    listeners.push(subscriber.emit)
    return subscribe(subscriber)
  }
  return (project: Project, sessionId: string): void =>
    listeners.forEach((emit) =>
      emit({
        type: 'completion',
        completion: {
          scope: {
            executionHostId: 'local',
            wslDistro: null,
            workspaceId: project.workspace,
            workspaceKind: 'folder'
          },
          sessionId,
          turnId: 'turn-1',
          outcome: 'success',
          completedAt: 1
        }
      })
    )
}
