// Orca Team: with people's own accounts on, Orca itself is the one program that can open every project.
// So a member's call may name only files in their open project folders, followed through any link: a
// link in one project can point into another. Without separate accounts this does nothing.
import { basename, dirname, isAbsolute, join, resolve } from 'node:path'
import { realPath } from '@orca/process-host/folder-accounts'
import { isPathInsideOrEqual } from '../../../shared/file-access/cross-platform-path'
import type { RpcContext, RpcMethod, RpcStreamingMethod } from '../../runtime/rpc/core'
import { resolveSessionTabTarget } from '../../runtime/rpc/methods/session-tabs/session-tab-target'
import { TeamAdminError } from '../admin/team-admin-service'
import { GIVEN_FILES, PROJECT_ROOTS, SERVER_HOME } from '../accounts/account-launch'
import { checkingFirst } from './team-first-checks'
import { opensFolders } from './team-project-creation'
import { scratchFolderAround, scratchFolderNamed, visualImagePaths } from './team-chat-scratch'
import {
  WORKSPACE_FIELDS,
  reachesScratchFolder,
  selectorIn,
  type Reach
} from './team-named-projects'

type Row = Record<string, unknown>
const isRow = (value: unknown): value is Row => typeof value === 'object' && value !== null

type OpenFolders = (project: string) => Promise<readonly string[]>
let openFolders: OpenFolders | null = null

export function setTeamOpenFolders(value: OpenFolders | null): void {
  openFolders = value
}

type Member = Reach & { projects: () => ReadonlySet<string> }

const PATH_FIELD = /(?:path|cwd|file|folder|dir)s?$|paths?(?:text|restore|base)$|^images$/i
/** What a window shows, and history whose files the server looks up itself. The folder
 *  picker has limits of its own. */
const NOT_FILES = /^(?:(?:session|layout|ui|nativeChat|aiVault)\.|files\.browseServerDir$)/
/** These act on a link itself, never on what it points to. */
const LINK_ITSELF = /^(?:git\.(?!\w*diff)|files\.(?:delete|rename)$)/i
/** These work in the workspace they name. The rest name whole paths, or start in a terminal's own folder. */
const IN_WORKSPACE = /^(?:files|git)\.(?!\w*Terminal|hostPathsExist$)/
/** Names its file in a field of its own, and in more than one spelling. */
const VISUAL_IMAGE = 'agentSession.readVisualImage'
/** Names a tab, and the server opens the file that whoever made the tab said it shows. */
const MARKDOWN_TAB = /^markdown\.(?:read|save)Tab$/
const MAX_DEPTH = 6

const REFUSAL = 'That file is not in a project folder that is open to you on this server.'

function named(params: unknown): { paths: string[]; workspaces: string[] } {
  const found = { paths: new Set<string>(), workspaces: new Set<string>() }
  const walk = (value: unknown, depth: number): void => {
    if (!isRow(value) || depth > MAX_DEPTH) {
      return
    }
    for (const [field, entry] of Object.entries(value)) {
      for (const given of Array.isArray(entry) ? entry : [entry]) {
        const item = WORKSPACE_FIELDS.has(field) ? selectorIn(given) : given
        if (typeof item !== 'string') {
          walk(item, depth + 1)
        } else if (WORKSPACE_FIELDS.has(field)) {
          found.workspaces.add(item)
        } else if (item && PATH_FIELD.test(field)) {
          found.paths.add(item)
        }
      }
    }
  }
  walk(params, 0)
  return { paths: [...found.paths], workspaces: [...found.workspaces] }
}

function spelledOut(path: string): string {
  const plain = path.startsWith('file://') ? decodeURIComponent(path.slice(7)) : path
  return plain === '~' || plain.startsWith('~/') ? join(SERVER_HOME, plain.slice(1)) : plain
}

/** The folder relative paths start in. Null when the call needs none and names a workspace that can't be found. */
async function rootOf(
  workspace: string,
  runtime: RpcContext['runtime'],
  required: boolean
): Promise<string | null> {
  const scratch = scratchFolderNamed(workspace)
  if (scratch) {
    return scratch
  }
  const found = await runtime.parts.catalog
    .showManagedWorktree(workspace, undefined, { matchFolders: true })
    .catch(() => null)
  if (found || !required) {
    return found?.path ?? null
  }
  // As the call itself will look it up, or fail to: files that can't be checked must not be opened.
  return (await runtime.parts.commands.resolveRuntimeFileTarget(workspace)).worktree.path
}

async function check(
  method: string,
  params: unknown,
  context: RpcContext,
  member: Member,
  folders: OpenFolders
): Promise<void> {
  const { runtime } = context
  const { paths, workspaces } = named(params)
  const spelled = paths.map(spelledOut)
  const roots: string[] = []
  for (const workspace of workspaces) {
    const root = await rootOf(workspace, runtime, IN_WORKSPACE.test(method))
    if (root) {
      roots.push(root)
    }
  }
  const asked = spelled.flatMap((path) =>
    isAbsolute(path) ? [path] : roots.map((root) => resolve(root, path))
  )
  if (method === VISUAL_IMAGE && isRow(params)) {
    asked.push(...visualImagePaths(params, await runtime.parts.host.openAgentSessionRecordStore()))
  }
  if (MARKDOWN_TAB.test(method) && isRow(params)) {
    const { selector } = await resolveSessionTabTarget(
      // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: the call's own params, already read by its schema.
      params as Parameters<typeof resolveSessionTabTarget>[0],
      context
    )
    const { mobileMarkdownTabs } = runtime.parts.commands
    asked.push(resolve(await mobileMarkdownTabs.filePath(selector, String(params.tabId))))
  }
  if (asked.length + roots.length === 0) {
    return
  }
  const real = (path: string): string =>
    LINK_ITSELF.test(method) ? join(realPath(dirname(path)), basename(path)) : realPath(path)
  if (opensFolders(method)) {
    // Whether it is someone else's project is settled where it is opened.
    if (
      !asked.every((path) => PROJECT_ROOTS.some((root) => isPathInsideOrEqual(root, real(path))))
    ) {
      throw new TeamAdminError(
        'forbidden',
        `Projects on this server are kept under ${PROJECT_ROOTS.join(' or ')}.`
      )
    }
    return
  }
  const open = [
    ...(await Promise.all([...member.projects()].map(folders))).flat(),
    ...Object.values(GIVEN_FILES)
  ]
  for (const path of new Set([...asked, ...roots].map(real))) {
    if (open.some((folder) => isPathInsideOrEqual(folder, path))) {
      continue
    }
    const scratch = scratchFolderAround(path)
    if (!scratch || !(await reachesScratchFolder(scratch, runtime, member))) {
      throw new TeamAdminError('forbidden', REFUSAL)
    }
  }
}

/** A page shows an image it may not have as unavailable. An error would read as a lost connection. */
function withDeniedImage(read: RpcStreamingMethod['handler']): RpcStreamingMethod['handler'] {
  return async (params, context, emit) => {
    try {
      return await read(params, context, emit)
    } catch (error) {
      if (error instanceof TeamAdminError) {
        // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: the method's own refusal, which a stream's type leaves out.
        return { ok: false, error: 'denied' } as unknown as undefined
      }
      throw error
    }
  }
}

/** The call, refused when a file it names is outside the member's open folders, before or after it ran. */
export function withTeamPathScope<M extends RpcMethod | RpcStreamingMethod>(
  method: M,
  member: Member
): M {
  const folders = openFolders
  if (!folders || NOT_FILES.test(method.name)) {
    return method
  }
  const settle = (params: unknown, context: RpcContext): Promise<void> =>
    check(method.name, params, context, member, folders)
  const denies = method.name === VISUAL_IMAGE
  if (!denies && !READS.test(method.name)) {
    return checkingFirst(method, settle)
  }
  const checked: RpcStreamingMethod['handler'] = async (params, context, emit) => {
    await settle(params, context)
    // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: a unary handler ignores the extra argument.
    const result = await (method.handler as RpcStreamingMethod['handler'])(params, context, emit)
    // A link swapped in while the file was read must not get its content out.
    await settle(params, context)
    return result
  }
  const handler = denies ? withDeniedImage(checked) : checked
  // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: only the handler is replaced, with one of the same signature.
  return { ...method, handler } as M
}

const READS =
  /^files\.(?:read|stat|browse|list|search)|diff$|^(?:agentSession\.readVisualImage|markdown\.readTab)$/i
