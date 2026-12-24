// Every way to open a terminal: it runs with the Git name and GitHub account of whoever opened it, and is
// theirs. Orca starts them all in one place, where a lost line would give everyone the server's own identity.
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { z } from 'zod'
import { RpcDispatcher } from '../../runtime/rpc/dispatcher'
import { TERMINAL_LIFECYCLE_METHODS } from '../../runtime/rpc/methods/terminal/terminal-lifecycle-methods'
import {
  LEAF_A,
  PTY_A,
  REPO,
  TAB_ID,
  WORKTREE_ID,
  setupMainOwnedWorkspace
} from '../../runtime/terminal/layout/main-owned-workspace-runtime-fixture'
import { setActiveTeamDirectory, type TeamDirectory } from '../authz/team-directory'
import { callFrom, signInTeam } from './signed-in-team.test-support'
import { setTeamSessionEnv, setTeamStartRecorder } from './team-attribution'
import { setTeamAutomationRecorder } from './team-automations'
import { recordTeamStarts } from './team-start-records'

type Env = Record<string, string | undefined>
let directory: TeamDirectory
let server: RpcDispatcher
let started: Env[]
let openTerminal: string

beforeEach(async () => {
  const fixture = await setupMainOwnedWorkspace()
  const { runtime } = fixture
  started = []
  runtime.setPtyController({
    write: () => true,
    kill: () => true,
    getForegroundProcess: async () => null,
    spawn: async ({ env = {}, tabId, leafId }) => {
      const id = `pty-new-${started.push(env)}`
      if (tabId && tabId !== TAB_ID && leafId) {
        fixture.bindPane(tabId, leafId, id)
      }
      return { id }
    }
  })
  vi.spyOn(runtime, 'resolveTerminalWorkspaceLaunchScope').mockResolvedValue({
    id: WORKTREE_ID,
    path: REPO.path,
    connectionId: null,
    repo: null,
    folderWorkspace: null
  })
  openTerminal = fixture.handleOf(PTY_A)
  directory = signInTeam({
    projects: { mia: [REPO.id], ben: [REPO.id] },
    terminals: { [openTerminal]: 'mia' }
  })
  recordTeamStarts(directory, {
    recordTerminalOwner: async () => {},
    appendAudit: async () => 1
  })
  setTeamSessionEnv(({ id }) => ({ GH_TOKEN: `${id}-token` }))
  server = new RpcDispatcher({ runtime, methods: TERMINAL_LIFECYCLE_METHODS })
})
afterEach(() => {
  setTeamSessionEnv(null)
  setTeamStartRecorder(null)
  setTeamAutomationRecorder(null)
  setActiveTeamDirectory(null)
  vi.restoreAllMocks()
})

const Opened = z.object({ handle: z.string() })
const Reply = z.object({
  result: z.union([z.object({ terminal: Opened }), z.object({ split: Opened })])
})

it.each([
  ['a new tab', () => ['terminal.create', { worktree: `id:${WORKTREE_ID}` }] as const],
  ['a split of a running terminal', () => ['terminal.split', { terminal: openTerminal }] as const],
  [
    'a split that the window draws first',
    () =>
      [
        'terminal.split',
        {
          pane: { worktreeId: WORKTREE_ID, tabId: TAB_ID, leafId: LEAF_A },
          newLeafId: '33333333-3333-4333-8333-333333333333'
        }
      ] as const
  ]
])('%s runs as the person who opened it, not as whoever the app names', async (_name, call) => {
  const [method, params] = call()
  // Names an app could send along by itself.
  const env = { GIT_AUTHOR_NAME: 'Olivia', GH_TOKEN: 'olivia-token', ORCA_TEAM_USER_ID: 'olivia' }
  const reply = await server.dispatch(
    { id: 'open', authToken: 'test', method, params: { ...params, env } },
    callFrom('mia')
  )
  expect(started).toEqual([
    expect.objectContaining({
      ORCA_TEAM_USER_ID: 'mia',
      GIT_AUTHOR_NAME: 'Mia',
      GIT_AUTHOR_EMAIL: 'mia@example.com',
      GIT_COMMITTER_NAME: 'Mia',
      GIT_COMMITTER_EMAIL: 'mia@example.com',
      GH_TOKEN: 'mia-token'
    })
  ])
  const { result } = Reply.parse(reply)
  const { handle } = 'terminal' in result ? result.terminal : result.split
  expect(directory.terminalOwner(handle)?.id).toBe('mia')
})
