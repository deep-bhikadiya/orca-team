import { afterEach, describe, expect, it, vi } from 'vitest'
import { installFakeAppEnvironment } from '../../../../config/scripts/test-runtime/environment/vitest-host-ports-setup'
import { agentHookServer } from '../../agent-hooks/server/agent-hook-server'
import { nativeChatScratchFolderFor } from '../../native-chat/conversation-files/native-chat-scratch-folder'
import { initOrcaProfilePaths } from '../../orca-profiles/profile-storage-paths'
import type { RpcMethod } from '../../runtime/rpc/core'
import { getRuntimeBrowserPageRegistry } from '../../runtime/browser/client-pages/runtime-browser-page-registry'
import { WorkspaceSelectorAmbiguousError } from '../../runtime/workspaces/catalog/workspace-selector-candidates'
import type { TeamUser } from '../store/team-store-types'
import { TeamDirectory, setActiveTeamDirectory } from './team-directory'
import { namedInCall, namesOtherProject } from './team-named-projects'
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

const method = (name: string, answer: unknown): RpcMethod =>
  // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: a minimal unary method for the wrapper under test.
  ({
    name,
    permission: 'workspace',
    share: 'not-shared',
    params: null,
    handler: async () => answer
  }) as unknown as RpcMethod

describe('team project scope', () => {
  afterEach(() => {
    setActiveTeamDirectory(null)
    vi.restoreAllMocks()
  })

  function setUp(): void {
    const directory = new TeamDirectory()
    directory.replace(
      [user('mem', 'member'), user('adm', 'admin')],
      [
        {
          deviceId: 'mem-device',
          userId: 'mem',
          label: null,
          linkedAt: 0,
          linkedBy: null,
          revokedAt: null
        },
        {
          deviceId: 'adm-device',
          userId: 'adm',
          label: null,
          linkedAt: 0,
          linkedBy: null,
          revokedAt: null
        }
      ],
      [{ userId: 'mem', projectId: 'repo-a' }],
      {
        owners: [
          { handle: 'term-mine', userId: 'mem' },
          { handle: 'term-shared', userId: 'adm' },
          { handle: 'term-private', userId: 'adm' }
        ],
        grants: [{ userId: 'mem', agentSessionId: 'term-shared', level: 'view' }]
      }
    )
    setActiveTeamDirectory(directory)
  }
  const memberScope = { kind: 'runtime-paired' as const, grants: [], teamDeviceIds: ['mem-device'] }
  const adminScope = { kind: 'runtime-paired' as const, grants: [], teamDeviceIds: ['adm-device'] }

  it('reads every way a call names a project', () => {
    const named = namedInCall('agent.launch', {
      worktree: { selector: 'id:repo-a::/w/a', runtimeId: 'runtime-1' },
      worktreeIds: ['repo-b::/w/b'],
      target: { create: { repo: 'id:repo-c', parentWorktree: 'path:/w/x' } },
      items: [{ workspaceId: 'repo-d::/w/d' }, { workspaceKey: 'worktree:repo-e::/w/e' }],
      workspace: 'branch:main',
      projectId: 'repo-f',
      folderWorkspaceId: 'f1',
      sessionId: 'chat-1'
    })
    expect(named.projects.sort()).toEqual([
      'folder:f1',
      'repo-a',
      'repo-b',
      'repo-c',
      'repo-d',
      'repo-e',
      'repo-f'
    ])
    expect(named.selectors.sort()).toEqual(['branch:main', 'path:/w/x'])
    expect(named.chats).toEqual(['chat-1'])
  })

  it("leaves other services' own workspaces and projects alone", () => {
    expect(namedInCall('linear.createIssue', { workspaceId: 'a1b2', projectId: 'c3d4' })).toEqual({
      projects: [],
      selectors: [],
      chats: [],
      pages: [],
      agents: []
    })
  })

  it('looks up whose workspace a path, branch or name is', async () => {
    const catalog = {
      showManagedWorktree: async (selector: string) => {
        if (selector === 'branch:main') {
          throw new Error('selector_ambiguous')
        }
        if (selector === 'name:shared') {
          throw new WorkspaceSelectorAmbiguousError('Two workspaces are called shared.', {
            selector,
            candidates: [],
            nextSteps: []
          })
        }
        if (selector === 'name:gone') {
          throw new Error('selector_not_found')
        }
        return { id: selector === 'path:/w/a' ? 'repo-a::/w/a' : 'repo-b::/w/b' }
      }
    }
    const runtime = { parts: { catalog } }
    const reaches = (selector: string): Promise<boolean> =>
      namesOtherProject(
        { projects: [], selectors: [selector], chats: [], pages: [], agents: [] },
        // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: only the workspace id is read.
        runtime as unknown as Parameters<typeof namesOtherProject>[1],
        { has: (project) => project === 'repo-a', terminal: () => null }
      )
    expect(await reaches('path:/w/a')).toBe(false)
    expect(await reaches('path:/w/b')).toBe(true)
    expect(await reaches('branch:main')).toBe(true)
    expect(await reaches('name:shared')).toBe(true)
    expect(await reaches('name:gone')).toBe(false)
  })

  it("counts a chat's scratch folder as the chat's project", async () => {
    installFakeAppEnvironment({ getPath: () => '/data' })
    initOrcaProfilePaths()
    const chats = [
      { sessionId: 'chat-a', location: { workspaceId: 'repo-a::/w/a' } },
      { sessionId: 'chat-b', location: { workspaceId: 'repo-b::/w/b' } }
    ]
    const catalog = {
      showManagedWorktree: async () => {
        throw new Error('selector_not_found')
      }
    }
    const host = {
      openAgentSessionRecordStore: async () => ({
        listConversations: () => chats,
        getConversation: (id: string) => chats.find(({ sessionId }) => sessionId === id) ?? null
      })
    }
    const runtime = { parts: { catalog, host } }
    const reaches = (chat: string): Promise<boolean> =>
      namesOtherProject(
        namedInCall('files.read', {
          worktree: `path:${nativeChatScratchFolderFor('/data', chat)}`
        }),
        // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: only the workspace and the chat records are read.
        runtime as unknown as Parameters<typeof namesOtherProject>[1],
        { has: (project) => project === 'repo-a', terminal: () => null }
      )
    expect(await reaches('chat-a')).toBe(false)
    expect(await reaches('chat-b')).toBe(true)
    expect(await reaches('deleted-chat')).toBe(true)
  })

  it('looks up a chat the server has not loaded yet in its saved record', async () => {
    const workspaces: Record<string, string> = {
      'chat-a': 'repo-a::/w/a',
      'chat-b': 'repo-b::/w/b',
      'chat-loose': 'global-floating-terminal',
      'chat-loose-mine': 'global-floating-terminal'
    }
    const host = {
      openAgentSessionRecordStore: async () => ({
        getConversation: (id: string) =>
          workspaces[id] ? { location: { workspaceId: workspaces[id] } } : null
      })
    }
    const runtime = { parts: { host } }
    const reaches = (sessionId: string): Promise<boolean> =>
      namesOtherProject(
        namedInCall('agentSession.history', { sessionId }),
        // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: only the saved record is read.
        runtime as unknown as Parameters<typeof namesOtherProject>[1],
        {
          has: (project) => project === 'repo-a',
          terminal: (chat) => (chat === 'chat-loose-mine' ? 'owner' : null)
        }
      )
    expect(await reaches('chat-a')).toBe(false)
    expect(await reaches('chat-b')).toBe(true)
    expect(await reaches('chat-loose')).toBe(true)
    expect(await reaches('chat-loose-mine')).toBe(false)
    expect(await reaches('chat-unknown')).toBe(false)
  })

  it("reaches an agent by its id only through its chat's project", async () => {
    const mine = '11111111-1111-4111-8111-111111111111'
    const theirs = '22222222-2222-4222-8222-222222222222'
    const workspaces: Record<string, string> = { [mine]: 'repo-a::/w/a', [theirs]: 'repo-b::/w/b' }
    const host = {
      openAgentSessionRecordStore: async () => ({
        getConversation: (id: string) =>
          workspaces[id] ? { sessionId: id, location: { workspaceId: workspaces[id] } } : null,
        listConversations: () => [],
        latestClearedFrom: () => null
      })
    }
    const runtime = { parts: { host } }
    const reaches = (name: string, id: string): Promise<boolean> =>
      namesOtherProject(
        namedInCall(name, { id }),
        // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: only the saved record is read.
        runtime as unknown as Parameters<typeof namesOtherProject>[1],
        { has: (project) => project === 'repo-a', terminal: () => null }
      )
    for (const name of ['agent.show', 'agent.read', 'agent.send', 'agent.wait']) {
      expect(await reaches(name, mine), name).toBe(false)
      expect(await reaches(name, theirs), name).toBe(true)
    }
    // When the server can't look, the agent may well be someone else's. Its terminals say it is none of theirs.
    vi.spyOn(agentHookServer, 'isTerminalAgentId').mockResolvedValue(false)
    vi.spyOn(agentHookServer, 'terminalAgentIdsOfProviderSession').mockResolvedValue([])
    expect(await reaches('agent.read', '33333333-3333-4333-8333-333333333333')).toBe(false)
    host.openAgentSessionRecordStore = async () => {
      throw new Error('The records are locked.')
    }
    expect(await reaches('agent.read', mine)).toBe(true)
  })

  it('refuses a member any call that names a project they were not granted', () => {
    setUp()
    const create = method('terminal.create', {})
    expect(admitTeamProjectCall(memberScope, create, { worktree: 'id:repo-a::/w' })).toEqual({
      method: create
    })
    expect(admitTeamProjectCall(memberScope, create, { worktree: 'id:repo-b::/w' })).toHaveProperty(
      'refusal'
    )
    expect(admitTeamProjectCall(adminScope, create, { worktree: 'id:repo-b::/w' })).toEqual({
      method: create
    })
  })

  it('reaches a browser page only through its project', async () => {
    setUp()
    const pages: Record<string, string> = { 'page-a': 'repo-a::/w/a', 'page-b': 'repo-b::/w/b' }
    // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: only the page's workspace is read.
    const runtime = {} as Parameters<typeof namesOtherProject>[1]
    getRuntimeBrowserPageRegistry(runtime).getPage = (id) =>
      // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: only the workspace id is read.
      (pages[id] ? { workspaceId: pages[id] } : null) as never
    const member = {
      has: (project?: string) => project === 'repo-a',
      terminal: () => null
    }
    const reaches = (page: string) =>
      namesOtherProject(namedInCall('browser.screenshot', { page }), runtime, member)
    expect(await reaches('page-a')).toBe(false)
    expect(await reaches('page-b')).toBe(true)
    const shot = method('browser.screenshot', {})
    expect(admitTeamProjectCall(memberScope, shot, {})).toHaveProperty('refusal')
    expect(admitTeamProjectCall(adminScope, shot, {})).toEqual({ method: shot })
    const profiles = method('browser.profileList', {})
    expect(admitTeamProjectCall(memberScope, profiles, {})).toEqual({ method: profiles })
  })

  it("keeps a member's lists to their projects and leaves admins' lists whole", async () => {
    setUp()
    const list = method('worktree.list', {
      worktrees: [{ id: 'repo-a::/w/a' }, { id: 'repo-b::/w/b' }],
      totalCount: 2
    })
    const run = async (scope: typeof memberScope) => {
      const admitted = admitTeamProjectCall(scope, list, {})
      if ('refusal' in admitted) {
        throw new Error(admitted.refusal)
      }
      // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: the handler ignores its context.
      return admitted.method.handler({}, {} as never)
    }
    expect(await run(memberScope)).toEqual({ worktrees: [{ id: 'repo-a::/w/a' }], totalCount: 1 })
    expect(await run(adminScope)).toEqual({
      worktrees: [{ id: 'repo-a::/w/a' }, { id: 'repo-b::/w/b' }],
      totalCount: 2
    })
  })

  it('sends the icons of only their projects, each for its new place in the list', async () => {
    setUp()
    const ICONS = {
      repos: [{ id: 'repo-b' }, { id: 'repo-a' }],
      deferredIcons: [
        { index: 0, id: 'icon-b' },
        { index: 1, id: 'icon-a' }
      ]
    }
    const admitted = admitTeamProjectCall(memberScope, method('repo.list', ICONS), {})
    // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: the handler ignores its context.
    const answer = 'method' in admitted && (await admitted.method.handler({}, {} as never))
    expect(answer).toEqual({
      repos: [{ id: 'repo-a' }],
      deferredIcons: [{ index: 0, id: 'icon-a' }]
    })
  })

  it("keeps other people's sessions private unless an admin granted view or control", () => {
    setUp()
    const read = method('terminal.read', {})
    const send = method('terminal.send', {})
    expect(admitTeamProjectCall(memberScope, send, { terminal: 'term-mine' })).toEqual({
      method: send
    })
    expect(admitTeamProjectCall(memberScope, read, { terminal: 'term-shared' })).toEqual({
      method: read
    })
    expect(admitTeamProjectCall(memberScope, send, { terminal: 'term-shared' })).toHaveProperty(
      'refusal'
    )
    expect(admitTeamProjectCall(memberScope, read, { terminal: 'term-private' })).toHaveProperty(
      'refusal'
    )
    expect(admitTeamProjectCall(memberScope, read, { terminal: 'term-unknown' })).toHaveProperty(
      'refusal'
    )
    expect(admitTeamProjectCall(adminScope, send, { terminal: 'term-private' })).toEqual({
      method: send
    })
  })
})
