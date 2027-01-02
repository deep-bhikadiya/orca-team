// Makes every call the server has as a team member, with colleagues' things in each of its fields, through the
// real checks. A call that gets past them ends in a stand-in that only notes it: nothing is really done.
import { vi } from 'vitest'
import type { OrcaRuntimeService } from '../../runtime/orca-runtime'
import {
  denyRpcMethodForCaller,
  type RpcCallerScope
} from '../../runtime/rpc/callers/rpc-caller-scope'
import {
  eraseRpcMethods,
  type RpcContext,
  type RpcMethod,
  type RpcStreamingMethod
} from '../../runtime/rpc/core'
import { loadAllRpcMethods } from '../../runtime/rpc/methods/rpc-method-registry'
import { SIDEBAR_INPUT_METHODS } from '../../runtime/rpc/methods/sidebar-inputs/sidebar-inputs'
import { TeamAdminError } from '../admin/team-admin-service'
import { setTeamRuntime, type TeamRuntime } from '../admin/team-runtime'
import type { TeamDeviceLink, TeamUser } from '../store/team-store-types'
import { TeamDirectory, setActiveTeamDirectory } from './team-directory'
import { setTeamOpenFolders } from './team-path-scope'
import { admitTeamProjectCall } from './team-project-scope'

vi.mock('../../bots/groups/bot-group-runtime-registry', async (original) => ({
  ...(await original<object>()),
  discoverStoredBotGroups: async () => ({
    store: { list: () => ['a', 'b'].map((id) => botThing('bot-group', id)) }
  })
}))

/** A bot or a group of bots, in a home of its own. */
const botThing = (kind: string, id: string) => ({
  id: `${kind}-${id}`,
  name: `${kind}-${id}`,
  folderWorkspaceId: `home-${id}`
})

const ALL_RPC_METHODS = await loadAllRpcMethods()

export type AnyMethod = RpcMethod | RpcStreamingMethod

const registered = eraseRpcMethods(ALL_RPC_METHODS)
const registeredNames = new Set(registered.map(({ name }) => name))
/** Also the ones Orca keeps switched off for now, so that they are decided before it switches them on. */
export const EVERY_METHOD: readonly AnyMethod[] = [
  ...registered,
  ...eraseRpcMethods(SIDEBAR_INPUT_METHODS).filter(({ name }) => !registeredNames.has(name))
]

/** Mia: a member with one project. Everything below is Sam's, in a project she doesn't have. */
export const MIA: RpcCallerScope = {
  kind: 'runtime-paired',
  grants: ['desktop-control'],
  teamDeviceIds: ['mias-laptop']
}
/** Her phone. What it may call is Orca's own list for phones, cut down to what she may do on her computer. */
export const MIAS_PHONE: RpcCallerScope = { kind: 'mobile', teamDeviceIds: ['mias-laptop'] }
/** Her bot, when it runs `orca` in one of its chats. */
export const MIAS_BOT: RpcCallerScope = { kind: 'owner', teamBotHome: 'folder:home-a' }
const LEAF = '11111111-1111-4111-8111-111111111111'
const SAMS_WORKSPACE = { id: 'repo-b::/srv/b', path: '/srv/b' }
const MIAS_WORKSPACE = { id: 'repo-a::/srv/a', path: '/srv/a' }
const SAMS_CHAT = '22222222-2222-4222-8222-222222222222'
const SAMS_THINGS = [
  SAMS_WORKSPACE.id,
  `worktree:${SAMS_WORKSPACE.id}`,
  'folder:b',
  'repo-b',
  'branch:sams-work',
  '/srv/b/file',
  SAMS_CHAT,
  'term_b',
  `tab-b:${LEAF}`,
  'automation-b',
  'webhook-b',
  'group-b',
  'setup-b',
  'bot-b',
  'bot-group-b',
  'item-b',
  'folder:home-b'
]

const samsRecord = { sessionId: SAMS_CHAT, location: { workspaceId: SAMS_WORKSPACE.id } }
const readChat = (id: string) => (id === SAMS_CHAT ? samsRecord : null)
const samsAutomation = { id: 'automation-b', projectId: 'repo-b' }
// oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: the checks look up only these; one they start to need shows as a crash in the test.
const runtime = {
  parts: {
    host: {
      openAgentSessionRecordStore: async () => ({
        getConversation: readChat,
        listConversations: () => [samsRecord],
        getVisibleSessionTabIndex: () => ({ present: false, sessionIds: [] })
      })
    },
    catalog: {
      showManagedWorktree: async (selector: string) => {
        if (selector.includes('sams-work') || selector.includes('/srv/b')) {
          return SAMS_WORKSPACE
        }
        throw new Error('selector_not_found')
      },
      listRepos: () => [{ id: 'repo-b', path: '/srv/b', projectGroupId: 'group-b' }],
      listManagedWorktrees: async () => ({ worktrees: [] })
    },
    records: {
      getTerminalHandleForPaneKey: (pane: string) => (pane.startsWith('tab-b:') ? 'term_b' : null)
    },
    agents: { getAgentProviderSessionRows: () => [] },
    chatHost: { ensureStructuredAgentSessionHost: () => {} },
    queries: {
      listTerminals: async (selector?: string) => ({
        terminals: selector?.includes(MIAS_WORKSPACE.id)
          ? []
          : [{ handle: 'term_b', tabId: 'tab-b', leafId: LEAF, worktreeId: SAMS_WORKSPACE.id }]
      })
    },
    bots: {
      records: { list: () => ['a', 'b'].map((id) => botThing('bot', id)) },
      botItems: {
        store: () => ({
          get: async (id: string) =>
            id.startsWith('item-') ? { ownerBotId: id.replace('item', 'bot') } : null
        })
      }
    },
    orchestration: {
      getExistingOrchestrationDb: () => null,
      getExistingOrchestrationDbForReceipts: () => ({ inbox: { getMessageById: () => null } })
    },
    layout: { subscribeWorkspaceLayouts: () => ({ snapshot: [], unsubscribe: () => {} }) },
    commands: {
      automations: {
        show: () => samsAutomation,
        getWebhooks: () => ({
          automationOf: (hook: string) =>
            hook === 'webhook-a' ? { projectId: 'repo-a' } : samsAutomation
        })
      },
      resolveRuntimeFileTarget: async (selector: string) => ({
        worktree: selector.includes(MIAS_WORKSPACE.id) ? MIAS_WORKSPACE : SAMS_WORKSPACE
      })
    }
  },
  listProjects: () => [],
  listProjectGroups: () => [{ id: 'group-b', parentGroupId: null, parentPath: '/srv/b' }],
  listVisibleProjectHostSetups: () =>
    ['a', 'b'].map((id) => ({ id: `setup-${id}`, hostId: 'local', repoId: `repo-${id}` })),
  listFolderWorkspaces: () => [],
  getDefaultCreateProjectParent: () => '/srv'
} as unknown as OrcaRuntimeService

export function signMiaIn(): void {
  const directory = new TeamDirectory()
  const [mia, sam] = ['mia', 'sam'].map((id) => ({ id, role: 'member', status: 'active' }))
  directory.replace(
    // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: only who they are and their role is read.
    [mia, sam] as TeamUser[],
    // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: only whose device it is is read.
    [{ deviceId: 'mias-laptop', userId: 'mia', revokedAt: null }] as TeamDeviceLink[],
    [{ userId: 'mia', projectId: 'repo-a' }],
    { owners: [{ handle: 'term_b', userId: 'sam' }] },
    undefined,
    [
      { projectId: 'folder:home-a', userId: 'mia' },
      { projectId: 'folder:home-b', userId: 'sam' }
    ]
  )
  setActiveTeamDirectory(directory)
  // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: no project is really made.
  setTeamRuntime({ directory } as TeamRuntime)
  setTeamOpenFolders(async () => ['/srv/a'])
}

export function signOut(): void {
  setTeamOpenFolders(null)
  setTeamRuntime(null)
  setActiveTeamDirectory(null)
}

export const isAdminOnly = ({ name, permission, share }: AnyMethod): boolean =>
  denyRpcMethodForCaller(MIA, name, permission, share) !== null

const MIAS_BOT_THINGS: Readonly<Record<string, string>> = {
  botId: 'bot-a',
  bot: 'bot-a',
  item: 'item-a',
  groupId: 'bot-group-a',
  source: 'https://tools.example.com/mcp'
}
const isAboutBots = ({ name }: AnyMethod): boolean => name.startsWith('bots.')

/** Mia, or her bot for the calls that only a bot itself can make. */
const callerOf = (method: AnyMethod): RpcCallerScope =>
  isAboutBots(method) && 'refusal' in admitTeamProjectCall(MIA, method, MIAS_BOT_THINGS)
    ? MIAS_BOT
    : MIA

/** What becomes of the call when Mia makes it with these params. */
export async function answerTo(
  method: AnyMethod,
  params: unknown,
  caller = callerOf(method)
): Promise<'ran' | 'refused' | 'crashed'> {
  let ran = false
  const handler = async (): Promise<void> => {
    ran = true
  }
  // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: a stand-in for the call's own code, which returns nothing to read.
  const standIn = { ...method, handler } as RpcStreamingMethod
  const admitted = admitTeamProjectCall(caller, standIn, params)
  if ('refusal' in admitted) {
    return 'refused'
  }
  try {
    // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: see `runtime`.
    await admitted.method.handler(params, { runtime } as RpcContext, () => {})
  } catch (error) {
    if (!ran && !(error instanceof TeamAdminError)) {
      return 'crashed'
    }
  }
  return ran ? 'ran' : 'refused'
}

/** Whether team code knows this very name. What it does to a whole group is not a decision about one call. */
export function isKnownToTheTeam(method: AnyMethod): boolean {
  const changes = (name: string): boolean => {
    const call = { ...method, name }
    const admitted = admitTeamProjectCall(MIA, call, {})
    return 'refusal' in admitted || admitted.method !== call
  }
  // The check of paths looks at every call, so it says nothing about this one.
  setTeamOpenFolders(null)
  const known =
    changes(method.name) && !changes(method.name.replace(/[^.]+$/, 'somethingOrcaJustAdded'))
  setTeamOpenFolders(async () => ['/srv/a'])
  return known
}

type Def = Record<string, unknown> & { type?: unknown }
const isObject = (value: unknown): value is Record<string, unknown> =>
  (typeof value === 'object' || typeof value === 'function') && value !== null
const defOf = (schema: unknown): Def => {
  const def = isObject(schema) ? (schema.def ?? schema._def) : undefined
  return isObject(def) ? def : {}
}
const shapeOf = (schema: unknown): [string, unknown][] =>
  isObject(schema) && isObject(schema.shape) ? Object.entries(schema.shape) : []
const options = (def: Def): unknown[] => (Array.isArray(def.options) ? def.options : [])
const isOptional = (schema: unknown): boolean =>
  isObject(schema) && isObject(schema._zod) && schema._zod.optin === 'optional'
/** Params that hold themselves again would be walked forever. */
const DEEPEST = 12

/** Every place in the params that takes free text, such as `command.tabs.[].tabId`; `{}` is a record's key. */
export function textFields(schema: unknown, path: readonly string[] = [], depth = 0): string[] {
  const def = defOf(schema)
  const into = (inner: unknown, ...step: string[]) =>
    depth < DEEPEST ? textFields(inner, [...path, ...step], depth + 1) : []
  switch (def.type) {
    case 'object':
      return shapeOf(schema).flatMap(([key, value]) => into(value, key))
    case 'array':
      return into(def.element, '[]')
    case 'set':
      return into(def.valueType, '[]')
    case 'tuple':
      return Array.isArray(def.items) ? def.items.flatMap((item) => into(item, '[]')) : []
    case 'record':
      return [[...path, '{}'].join('.'), ...into(def.valueType, '{}')]
    case 'union':
      return options(def).flatMap((option) => into(option))
    case 'intersection':
      return [...into(def.left), ...into(def.right)]
    case 'pipe':
      return [...into(def.in), ...into(def.out)]
    case 'lazy':
      return typeof def.getter === 'function' ? into(def.getter()) : []
    case 'string':
    case 'unknown':
    case 'any':
    case 'custom':
    case 'template_literal':
    case 'transform':
      return [path.join('.')]
    default:
      return def.innerType === undefined ? [] : into(def.innerType)
  }
}

/** The fixed words a field takes, such as the kinds of a command. */
export function choicesOf(schema: unknown, field: string, path = '', depth = 0): string[] {
  const def = defOf(schema)
  const into = (inner: unknown, at = path): string[] =>
    depth < DEEPEST ? choicesOf(inner, field, at, depth + 1) : []
  const words = isObject(def.entries) ? Object.values(def.entries) : def.values
  if (path === field && Array.isArray(words)) {
    return words.map(String)
  }
  if (def.type === 'object') {
    return shapeOf(schema)
      .map(([key, value]) => ({ value, at: path ? `${path}.${key}` : key }))
      .filter(({ at }) => field === at || field.startsWith(`${at}.`))
      .flatMap(({ value, at }) => into(value, at))
  }
  const inner = [def.innerType, def.in, def.left, def.right, ...options(def)]
  return [
    ...inner.filter((one) => one !== undefined).flatMap((one) => into(one)),
    ...(typeof def.getter === 'function' ? into(def.getter()) : [])
  ]
}

const paramsWith = (steps: readonly string[], value: string): unknown => {
  const [step, ...rest] = steps
  if (step === undefined) {
    return value
  }
  return step === '[]'
    ? [paramsWith(rest, value)]
    : { [step === '{}' && rest.length === 0 ? value : step]: paramsWith(rest, value) }
}

/** Things of Mia's own, for the fields that take them. */
const MIAS_THINGS: Readonly<Record<string, string>> = {
  worktree: 'id:repo-a::/srv/a',
  worktreeId: 'repo-a::/srv/a',
  workspace: 'worktree:repo-a::/srv/a',
  workspaceId: 'repo-a::/srv/a',
  repo: 'id:repo-a',
  repoId: 'repo-a',
  projectId: 'repo-a',
  setupId: 'setup-a',
  hookId: 'webhook-a',
  method: 'claudeUsage:getDaily'
}

/** The call with only things of Mia's own in it, or null when it is refused even so. A call that is refused for
 *  what it leaves out is refused whatever a field names, and every field would seem checked. */
export async function miasOwnCall(method: AnyMethod): Promise<Record<string, unknown> | null> {
  const fields = new Set(textFields(method.params))
  const things = isAboutBots(method) ? { ...MIAS_THINGS, ...MIAS_BOT_THINGS } : MIAS_THINGS
  const own = Object.fromEntries(Object.entries(things).filter(([field]) => fields.has(field)))
  return (await answerTo(method, own)) === 'refused' ? null : own
}

/** The fields in which nothing of Sam's makes the call stop. */
export async function uncheckedFields(
  method: AnyMethod,
  own: Record<string, unknown>,
  caller = callerOf(method)
): Promise<string[]> {
  const unchecked: string[] = []
  for (const field of new Set(textFields(method.params))) {
    const answers: Awaited<ReturnType<typeof answerTo>>[] = []
    for (const thing of SAMS_THINGS) {
      const named = paramsWith(field.split('.'), thing)
      answers.push(await answerTo(method, isObject(named) ? { ...own, ...named } : named, caller))
    }
    if (!answers.includes('refused')) {
      unchecked.push(field)
    }
  }
  return unchecked
}

/** Whether no call of this kind can be made without a field from `checked`, so its project is always checked. */
export function alwaysChecked(
  schema: unknown,
  checked: ReadonlySet<string>,
  path: readonly string[] = [],
  depth = 0
): boolean {
  const def = defOf(schema)
  const holds = (inner: unknown, ...step: string[]) =>
    depth < DEEPEST && alwaysChecked(inner, checked, [...path, ...step], depth + 1)
  switch (def.type) {
    case 'object':
      return shapeOf(schema).some(([key, value]) => !isOptional(value) && holds(value, key))
    case 'array':
      return holds(def.element, '[]')
    case 'union':
      return options(def).length > 0 && options(def).every((option) => holds(option))
    case 'intersection':
      return holds(def.left) || holds(def.right)
    case 'pipe':
      return holds(def.in) || holds(def.out)
    case 'lazy':
      return typeof def.getter === 'function' && holds(def.getter())
    case 'optional':
    case 'nullable':
    case 'default':
    case 'prefault':
      return false
    default:
      return def.innerType === undefined ? checked.has(path.join('.')) : holds(def.innerType)
  }
}
