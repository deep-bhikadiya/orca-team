// A server whose people work in one project: Ben runs an agent in a terminal nobody else was given, and Mia
// has one of her own. Calls go through Orca's own dispatcher and their real params; what they would then do is
// only noted.
import type { OrcaRuntimeService } from '../../runtime/orca-runtime'
import { eraseRpcMethods } from '../../runtime/rpc/core'
import { RpcDispatcher } from '../../runtime/rpc/dispatcher'
import { loadAllRpcMethods } from '../../runtime/rpc/methods/rpc-method-registry'
import { noClientBrowserPages } from '../../runtime/rpc/testing/no-client-browser-pages.test-fixtures'
import { setTeamRuntime, type TeamRuntime } from '../admin/team-runtime'
import { callFrom, signInTeam, type Person } from '../attribution/signed-in-team.test-support'
import { setActiveTeamDirectory } from './team-directory'

const ALL_RPC_METHODS = await loadAllRpcMethods()

export const THEIRS = "This is another person's session. Ask a team admin for access."
export const WORKSPACE = 'shop::/work/shop'
export const OTHER_PROJECT = 'payroll::/work/payroll'
export const TABS = {
  mia: '11111111-1111-4111-8111-111111111111',
  ben: '22222222-2222-4222-8222-222222222222'
}
export const LEAVES = {
  mia: '33333333-3333-4333-8333-333333333333',
  ben: '55555555-5555-4555-8555-555555555555'
}
export const NEW_LEAF = '77777777-7777-4777-8777-777777777777'
/** Mia split Ben's terminal here, so the tab holds a pane of each. */
export const SHARED_TAB = '66666666-6666-4666-8666-666666666666'
export type Owner = keyof typeof TABS
const OWNERS: Owner[] = ['mia', 'ben']
export const paneOf = (owner: Owner) => `${TABS[owner]}:${LEAVES[owner]}`

export const launch = (owner: Owner) => ({
  agent: 'claude',
  operationId: `1700000000000-${'a'.repeat(32)}`,
  target: { kind: 'existing', worktree: `id:${WORKSPACE}` },
  prompt: { text: 'Print the keys', delivery: 'submit' },
  reuseTerminal: { handle: `term_${owner}` }
})
export const layout = (command: object) => ({
  command: { workspace: `worktree:${WORKSPACE}`, ...command }
})

export type Shop = {
  /** The calls that were let through. */
  done: string[]
  /** What the last of them would have carried out. */
  params: unknown
  /** Whether the terminals run, or ended with the server. */
  running: boolean
  /** The panes in the tab they share. */
  sharedPanes: string[]
  /** Where that tab is. */
  sharedWorkspace: string
  /** Where Mia's own terminal runs. */
  herWorkspace: string
  /** 'done', or the words the person is refused with. */
  call: (person: Person, method: string, params: object) => Promise<string>
}

export function openShop(): Shop {
  const directory = signInTeam({ projects: { mia: ['shop'], ben: ['shop'] } })
  OWNERS.forEach((name) =>
    directory.noteTerminalOwner(`term_${name}`, name, { leafId: LEAVES[name] })
  )
  // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: a launch into a workspace that is there reads nothing else.
  setTeamRuntime({ directory } as TeamRuntime)
  const listTerminals = async (selector?: string) => ({
    terminals: [
      ...OWNERS.map((name) => ({
        handle: `term_${name}`,
        tabId: TABS[name],
        leafId: LEAVES[name],
        worktreeId: name === 'mia' ? shop.herWorkspace : WORKSPACE,
        connected: true
      })),
      // Orca lists a saved tab as well when nothing runs in it.
      ...shop.sharedPanes.map((leafId) => ({
        handle: `saved_${leafId}`,
        tabId: SHARED_TAB,
        leafId,
        worktreeId: shop.sharedWorkspace,
        connected: false
      }))
    ].filter(({ worktreeId }) => !selector || selector === `id:${worktreeId}`)
  })
  const subscribeWorkspaceLayouts = () => {
    const terminal = { panes: shop.sharedPanes.map((leafId) => ({ leafId })) }
    const tabs = [{ id: SHARED_TAB, entityId: SHARED_TAB, terminal }]
    return {
      snapshot: [{ layout: { worktreeId: shop.sharedWorkspace, tabs } }],
      unsubscribe: () => {}
    }
  }
  const runtime = {
    getDefaultCreateProjectParent: () => '/work',
    listFolderWorkspaces: () => [],
    parts: {
      host: {
        getRuntimeId: () => 'server',
        openAgentSessionRecordStore: async () => ({ getConversation: () => null })
      },
      browser: noClientBrowserPages,
      catalog: { listRepos: () => [] },
      layout: { subscribeWorkspaceLayouts },
      records: {
        getTerminalHandleForPaneKey: (pane: string) => {
          const owner = OWNERS.find((name) => pane === paneOf(name))
          return owner && shop.running ? `term_${owner}` : null
        }
      },
      queries: {
        listTerminals,
        resolveTerminalPane: (pane: string) => ({
          handle: 'term_1',
          worktreeId: pane === paneOf('mia') ? WORKSPACE : OTHER_PROJECT
        })
      }
    }
  }
  const dispatcher = new RpcDispatcher({
    // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: what the checks look up, and what finding a pane answers.
    runtime: runtime as unknown as OrcaRuntimeService,
    methods: eraseRpcMethods(ALL_RPC_METHODS).flatMap((method) => {
      if (method.name.startsWith('orchestration.')) {
        return []
      }
      const handler = async (params: unknown) => {
        shop.done.push(method.name)
        shop.params = params
      }
      return [method.name === 'terminal.resolvePane' ? method : { ...method, handler }]
    })
  })
  const shop: Shop = {
    done: [],
    params: undefined,
    running: true,
    sharedPanes: [],
    sharedWorkspace: WORKSPACE,
    herWorkspace: WORKSPACE,
    call: async (person, method, params) => {
      const answer = await dispatcher.dispatch(
        { id: '1', authToken: '', method, params },
        callFrom(person)
      )
      return answer.ok ? 'done' : answer.error.message
    }
  }
  return shop
}

export function closeShop(): void {
  setTeamRuntime(null)
  setActiveTeamDirectory(null)
}
