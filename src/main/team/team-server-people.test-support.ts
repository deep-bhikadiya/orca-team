// A started team server on a real runtime and profile, with people who connect to it over its real
// socket as their apps do. "garden" is the project Mia was given. Everything of the other project has
// CANARY in its name, so whatever contains the word tells about that project.
import { execFileSync } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { afterEach, vi } from 'vitest'
import { z } from 'zod'
import type { FolderWorkspace } from '../../shared/folder-workspaces/folder-workspace-types'
import type { AgentSessionRecord } from '../../shared/agent-session/lifecycle/agent-session-record'
import {
  agentSessionLeaseFixture,
  agentSessionRecordFixture
} from '../../shared/agent-session/lifecycle/records/agent-session-record.test-fixture'
import { getDefaultWorkspaceSession } from '../../shared/orca-profiles/constants'
import { structuredAgentSessionTabId } from '../../shared/agent-session/view/structured-agent-session-projection'
import { RemoteRuntimeSharedControlConnection } from '../../shared/remote-runtime/control/remote-runtime-shared-control-connection'
import {
  pairedRuntimeConnectionFromOffer,
  type PairedRuntimeConnection
} from '../../shared/remote-runtime/pairing/paired-runtime-connection'
import { parsePairingCode } from '../../shared/remote-runtime/pairing/pairing'
import { ELECTRON_REMOTE_RUNTIME_CLIENT_CAPABILITIES } from '../../shared/remote-runtime/protocol/electron-remote-runtime-client-capabilities'
import { folderWorkspaceKey } from '../../shared/workspace/identity/workspace-scope'
import { AgentHookServer } from '../agent-hooks/server/agent-hook-server'
import { agentHookRuntimeDeps } from '../agent-hooks/runtime/agent-hook-runtime-deps'
import { AgentStatusObservedPaneIdentities } from '../runtime/terminal/identity/agent-status-observed-pane-identity'
import { initOrcaProfilePaths } from '../orca-profiles/profile-storage-paths'
import { createStore } from '../persistence/persistence-test-harness'
import {
  AuthorityRuntime,
  openAuthorityRuntime,
  root
} from '../runtime/agent-session/lifecycle/structured-agent-session-tab-authority.test-support'
import { seedTestAgentSessionRecordStore } from '../runtime/agent-session/records/agent-session-record-store-persistence.test-fixture'
import { withChatTabChanges } from '../runtime/session-tabs/chat/agent-session-tab-layout'
import { publishHeadlessRuntimeGraph } from '../runtime/session-graph/headless-runtime-graph'
import type { PtyProcessInfo } from '../providers/pty/process-info'
import { committingSpawn } from '../runtime/terminal/layout/bind-first-pane.test-fixture'
import { chatTabCommandsSettled } from '../runtime/terminal/layout/session-layout-apply.test-fixture'
import { setTeamStartRecorder } from './attribution/team-attribution'
import { setTeamAutomationRecorder } from './attribution/team-automations'
import { recordTeamStarts } from './attribution/team-start-records'
import { setTeamDeviceLookup } from './authz/team-device-ids'
import { TeamDirectory, setActiveTeamDirectory } from './authz/team-directory'
import type { TeamDeviceLink, TeamUser } from './store/team-store-types'
import { TeamRuntimeRpcServer } from './team-runtime-rpc-server'

export const CANARY = 'canary-b'
export const GARDEN_CHAT = 'chat-garden-0001'
export const CANARY_CHAT = 'chat-hidden-0002'

const person = (id: string, displayName: string, role: TeamUser['role']): TeamUser => ({
  id,
  role,
  displayName,
  email: `${id}@example.com`,
  gitName: null,
  gitEmail: null,
  status: 'active',
  hasPassword: true,
  createdAt: 0,
  updatedAt: 0,
  lastSignInAt: null
})
export const OLIVIA = person('olivia', 'Olivia', 'owner')
export const SAM = person('sam', 'Sam', 'admin')
/** Works in the garden only. */
export const MIA = person('mia', 'Mia', 'member')
/** Works in the other project only. */
export const BEN = person('ben', 'Ben', 'member')

const JUST_LINKED = { label: null, linkedAt: 0, linkedBy: null, revokedAt: null }

type Project = { folder: FolderWorkspace; workspace: string; path: string; repoId: string }
/** A project is its folder and its repository here: an admin gives a person each of them. */
const idsOf = ({ folder, repoId }: Project): string[] => [repoId, `folder:${folder.id}`]

const Added = z.object({ repo: z.object({ id: z.string() }) })
const Id = z.string()
const OpenedTerminal = z.object({
  tab: z.looseObject({ parentTabId: Id, leafId: Id, ptyId: Id, terminal: Id })
})

let finish: (() => Promise<void>) | null = null
/** Every test file that starts a server gets this: it runs before the profile's own teardown. */
afterEach(async () => {
  await finish?.()
  finish = null
  vi.unstubAllEnvs()
  setActiveTeamDirectory(null)
  setTeamDeviceLookup(() => undefined)
  setTeamStartRecorder(null)
  setTeamAutomationRecorder(null)
})

type Call = (method: string, params?: unknown) => Promise<unknown>
export type TeamServer = Awaited<ReturnType<typeof startTeamServer>>
export type Connection = Awaited<ReturnType<TeamServer['connect']>>

export async function startTeamServer() {
  // Nothing of the computer this runs on: programs, chats and settings are looked for in the home folder.
  vi.stubEnv('HOME', join(root, 'home'))
  const profile = createStore()
  initOrcaProfilePaths()
  const folderProject = (name: string): FolderWorkspace => {
    const parentPath = join(root, 'projects', name)
    const folderPath = join(parentPath, `${name}-folder`)
    mkdirSync(folderPath, { recursive: true })
    const group = profile.createProjectGroup({
      name,
      parentPath,
      connectionId: null,
      parentGroupId: null,
      createdFrom: 'manual'
    })
    return profile.createFolderWorkspace({ projectGroupId: group.id, folderPath, name })
  }
  const folders = { garden: folderProject('garden'), canary: folderProject(CANARY) }
  const chats = {
    [GARDEN_CHAT]: { workspace: folderWorkspaceKey(folders.garden.id), name: 'Garden chat' },
    [CANARY_CHAT]: { workspace: folderWorkspaceKey(folders.canary.id), name: `${CANARY} chat` }
  }
  profile.setWorkspaceSession(await seedChats(chats))
  await profile.flushPendingOrThrowAsync()
  const hooks = new AgentHookServer()
  await hooks.start({ env: 'production', userDataPath: join(root, 'hooks') })
  const { runtime, host } = await openAuthorityRuntime(
    {
      profile,
      workspace: folderWorkspaceKey(folders.garden.id),
      groupId: folders.garden.projectGroupId,
      folderId: folders.garden.id
    },
    new AuthorityRuntime(
      profile,
      undefined,
      agentHookRuntimeDeps(hooks, new AgentStatusObservedPaneIdentities(), () =>
        profile.getSettings()
      )
    )
  )
  const detachHooks = runtime.attachAgentStatusStore(hooks)
  const running = new Map<string, PtyProcessInfo>()
  runtime.setPtyController({
    spawn: committingSpawn(runtime, async ({ sessionId, worktreeId, cwd, preAllocatedHandle }) => {
      const id = sessionId ?? `${worktreeId}@@${randomUUID()}`
      running.set(id, {
        id,
        cwd: cwd ?? root,
        title: 'shell',
        ...(worktreeId ? { worktreeId } : {}),
        ...(preAllocatedHandle ? { terminalHandle: preAllocatedHandle } : {})
      })
      runtime.vouchSpawnedTerminal(id)
      return { id }
    }),
    write: () => true,
    kill: (ptyId) => {
      running.delete(ptyId)
      void runtime.onPtyExit(ptyId, 0)
      return true
    },
    hasPty: (ptyId) => running.has(ptyId),
    listProcesses: async () => [...running.values()],
    getForegroundProcess: async () => null
  })
  // As a server without a window starts (orcad-runtime-attachments.ts).
  publishHeadlessRuntimeGraph(runtime)
  await runtime.restoreStructuredAgentSessionTabs()
  const server = new TeamRuntimeRpcServer({
    runtime,
    userDataPath: root,
    enableWebSocket: true,
    wsPort: 0
  })
  const directory = new TeamDirectory((handle) => server.projectOfTerminal(handle))
  setActiveTeamDirectory(directory)
  setTeamDeviceLookup((deviceId) => server.pairedDevice(deviceId))
  recordTeamStarts(directory, { recordTerminalOwner: async () => {}, appendAudit: async () => 0 })
  const connections = new Set<RemoteRuntimeSharedControlConnection>()
  finish = async () => {
    for (const connection of connections) {
      connection.close()
    }
    await server.stop()
    detachHooks()
    hooks.stop()
    await chatTabCommandsSettled()
  }
  await server.start()

  /** A sign-in link, made with the arguments a person's sign-in uses (team-mode.ts). */
  const offer = (name: string) => {
    const made = server.createPairingOffer({ address: '127.0.0.1', name, fresh: true })
    const pairing = made.available ? parsePairingCode(made.pairingUrl) : null
    if (!made.available || !pairing) {
      throw new Error('the server made no sign-in link')
    }
    return { deviceId: made.deviceId, pairing }
  }
  const open = (deviceId: string, connection: PairedRuntimeConnection) => {
    const socket = new RemoteRuntimeSharedControlConnection(connection, {
      clientCapabilities: ELECTRON_REMOTE_RUNTIME_CLIENT_CAPABILITIES
    })
    connections.add(socket)
    const request = (method: string, params: unknown = null) =>
      socket.request(method, params, 30_000)
    return {
      deviceId,
      connection,
      socket,
      request,
      /** The answer to a call that must succeed. */
      call: async (method: string, params: unknown = null): Promise<unknown> => {
        const answer = await request(method, params)
        if (!answer.ok) {
          throw new Error(`${method}: ${answer.error.message}`)
        }
        return answer.result
      },
      /** The words a call is refused with; null when it went through. */
      refusal: async (method: string, params: unknown = null): Promise<string | null> => {
        const answer = await request(method, params)
        return answer.ok ? null : answer.error.message
      }
    }
  }
  const links: TeamDeviceLink[] = []
  /** The person signs in and their app connects. */
  const connect = async (user: TeamUser) => {
    const { deviceId, pairing } = offer(user.displayName)
    links.push({ ...JUST_LINKED, deviceId, userId: user.id })
    directory.noteLink(deviceId, user)
    return open(deviceId, pairedRuntimeConnectionFromOffer(pairing))
  }
  /** The person's phone, let in by their computer as Orca's own apps do it. */
  const phoneOf = (computer: { deviceId: string; connection: PairedRuntimeConnection }) => {
    const { devices } = server['syncDelegatedMobileDevices'](computer.deviceId, [
      { phoneKey: 'phone', name: 'Phone' }
    ])
    const [phone] = devices
    if (!phone?.token) {
      throw new Error('the phone got no pass')
    }
    return open(phone.deviceId, {
      ...computer.connection,
      credential: { kind: 'token', deviceToken: phone.token }
    })
  }
  /** The team as its store would answer now. */
  const setPeople = (people: readonly TeamUser[], miasProjects: readonly string[]) =>
    directory.replace(people, links, [
      ...miasProjects.map((projectId) => ({ userId: MIA.id, projectId })),
      ...idsOf(projects.canary).map((projectId) => ({ userId: BEN.id, projectId }))
    ])

  // The owner's own pairing, made the way `orca pair` makes it: no person is linked to it.
  const setup = offer('Own computer')
  directory.replace([OLIVIA], [])
  const owner = open(setup.deviceId, pairedRuntimeConnectionFromOffer(setup.pairing))
  const repository = async (name: string): Promise<string> => {
    const path = join(root, 'projects', name, `${name}-repo`)
    mkdirSync(path, { recursive: true })
    const git = (...args: string[]) =>
      execFileSync(
        'git',
        ['-c', 'user.name=Olivia', '-c', 'user.email=olivia@example.com', ...args],
        { cwd: path, stdio: 'pipe' }
      )
    git('init', '-q', '-b', 'main')
    writeFileSync(join(path, `${name}.txt`), name)
    git('add', '.')
    git('commit', '-q', '-m', name)
    return Added.parse(await owner.call('repo.add', { path, kind: 'git' })).repo.id
  }
  const project = async (name: string, folder: FolderWorkspace): Promise<Project> => ({
    folder,
    workspace: folderWorkspaceKey(folder.id),
    path: folder.folderPath,
    repoId: await repository(name)
  })
  const projects = {
    garden: await project('garden', folders.garden),
    canary: await project(CANARY, folders.canary)
  }
  const gardenIds = idsOf(projects.garden)
  setPeople([OLIVIA, SAM, MIA, BEN], gardenIds)

  return {
    server,
    runtime,
    host,
    hooks,
    directory,
    projects,
    gardenIds,
    owner,
    offer,
    open,
    connect,
    phoneOf,
    setPeople,
    openTerminal: async (by: { call: Call }, where: Project) =>
      OpenedTerminal.parse(
        await by.call('session.tabs.createTerminal', { worktree: `id:${where.workspace}` })
      ).tab
  }
}

async function seedChats(chats: Record<string, { workspace: string; name: string }>) {
  const entries = Object.entries(chats)
  await seedTestAgentSessionRecordStore(root, {
    records: entries.map(([sessionId, { workspace, name }]): AgentSessionRecord => {
      const record = agentSessionRecordFixture(
        agentSessionLeaseFixture({
          sessionId,
          ownerProcess: null,
          reservedSpawnToken: null,
          claimStatus: 'released'
        })
      )
      return {
        ...record,
        conversationName: name,
        location: { ...record.location, workspaceId: workspace }
      }
    }),
    sessionTabs: entries.map(([sessionId]) => ({
      tabId: structuredAgentSessionTabId(sessionId),
      sessionId
    }))
  })
  return entries.reduce(
    (session, [sessionId, { workspace }]) =>
      withChatTabChanges('local', session, workspace, [
        { open: { sessionId, agent: 'codex', tabId: structuredAgentSessionTabId(sessionId) } }
      ]) ?? session,
    getDefaultWorkspaceSession()
  )
}
