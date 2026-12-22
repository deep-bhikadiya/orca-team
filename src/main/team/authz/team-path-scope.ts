// Orca Team: with people's own accounts on, Orca itself is the one program that can open every project.
// So a member's call may name only files in their open project folders, followed through any link: a
// link in one project can point into another. Without separate accounts this does nothing.
import { basename, dirname, isAbsolute, join, resolve } from 'node:path'
import { realPath } from '@orca/process-host/folder-accounts'
import { isPathInsideOrEqual } from '../../../shared/file-access/cross-platform-path'
import type { RpcContext, RpcMethod, RpcStreamingMethod } from '../../runtime/rpc/core'
import { TeamAdminError } from '../admin/team-admin-service'
import { PEOPLE_CHATS, PROJECT_ROOTS, SERVER_HOME } from '../accounts/account-launch'
import { isInOtherProject, opensFolders } from './team-project-creation'
import { WORKSPACE_FIELDS } from './team-named-projects'

type Row = Record<string, unknown>
const isRow = (value: unknown): value is Row => typeof value === 'object' && value !== null

type OpenFolders = (project: string) => Promise<readonly string[]>
let openFolders: OpenFolders | null = null

export function setTeamOpenFolders(value: OpenFolders | null): void {
  openFolders = value
}

type Member = { projects: () => ReadonlySet<string>; has: (project: string | undefined) => boolean }

const PATH_FIELD = /(?:path|cwd|file|folder|dir)s?$|paths?(?:text|restore|base)$/i
/** What a window shows, and history whose files the server looks up itself. */
const NOT_FILES = /^(?:session|layout|ui|nativeChat|aiVault)\./
/** These act on a link itself, never on what it points to. */
const LINK_ITSELF = /^(?:git\.(?!\w*diff)|files\.(?:delete|rename)$)/i
const MAX_DEPTH = 6

const REFUSAL = 'That file is not in a project folder that is open to you on this server.'

function named(params: unknown): { paths: string[]; workspaces: string[] } {
  const found = { paths: new Set<string>(), workspaces: new Set<string>() }
  const walk = (value: unknown, depth: number): void => {
    if (!isRow(value) || depth > MAX_DEPTH) {
      return
    }
    for (const [field, entry] of Object.entries(value)) {
      for (const item of Array.isArray(entry) ? entry : [entry]) {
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

async function check(
  method: string,
  params: unknown,
  runtime: RpcContext['runtime'],
  member: Member,
  folders: OpenFolders
): Promise<void> {
  const { paths, workspaces } = named(params)
  const roots: string[] = []
  for (const workspace of workspaces) {
    const found = await runtime
      .showManagedWorktree(workspace, undefined, { matchFolders: true })
      .catch(() => null)
    if (found) {
      roots.push(found.path)
    }
  }
  const asked = paths
    .map(spelledOut)
    .flatMap((path) => (isAbsolute(path) ? [path] : roots.map((root) => resolve(root, path))))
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
  const open = (await Promise.all([...member.projects()].map(folders))).flat()
  const isOpen = (path: string): boolean =>
    [...open, PEOPLE_CHATS].some((folder) => isPathInsideOrEqual(folder, real(path)))
  if (method === 'files.browseServerDir') {
    for (const path of asked) {
      const at = real(path)
      const above = PROJECT_ROOTS.some((root) => isPathInsideOrEqual(at, root))
      const within = PROJECT_ROOTS.some((root) => isPathInsideOrEqual(root, at))
      if (
        !isOpen(path) &&
        !above &&
        (!within || (await isInOtherProject(at, runtime, member.has)))
      ) {
        throw new TeamAdminError('forbidden', REFUSAL)
      }
    }
    return
  }
  if (![...asked, ...roots].every(isOpen)) {
    throw new TeamAdminError('forbidden', REFUSAL)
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
  const handler: RpcStreamingMethod['handler'] = async (params, context, emit) => {
    await check(method.name, params, context.runtime, member, folders)
    // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: a unary handler ignores the extra argument.
    const result = await (method.handler as RpcStreamingMethod['handler'])(params, context, emit)
    if (READS.test(method.name)) {
      // A link swapped in while the file was read must not get its content out.
      await check(method.name, params, context.runtime, member, folders)
    }
    return result
  }
  // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: only the handler is replaced, with one of the same signature.
  return { ...method, handler } as M
}

const READS = /^files\.(?:read|stat|browse|list|search)|diff$/i
