// Orca Team: a project someone clones is linked to its GitHub repository at once: they named it themselves.
import { cloneUrlFromForgePage } from '../../git/repositories/cloning/repo-clone-path'
import type { RpcCallerScope } from '../../runtime/rpc/callers/rpc-caller-scope'
import { isStreamingMethod, type RpcMethod, type RpcStreamingMethod } from '../../runtime/rpc/core'
import { requireTeamRuntime, resolveTeamActor } from '../admin/team-runtime'
import { activeTeamDirectory } from './team-directory'
import { projectsAnswered } from './team-project-creation'

const CLONES: ReadonlySet<string> = new Set([
  'repo.clone',
  'repo.cloneCancellable',
  'projectHostSetup.clone'
])

/** The call, for whoever makes it: a member, an admin or the owner. */
export function withClonedRepositoryLink<M extends RpcMethod | RpcStreamingMethod>(
  method: M,
  scope: RpcCallerScope | undefined
): M {
  if (!CLONES.has(method.name) || !activeTeamDirectory() || isStreamingMethod(method)) {
    return method
  }
  const handler: RpcMethod['handler'] = async (params, context) => {
    const result = await method.handler(params, context)
    const [project] = projectsAnswered(method.name, result)
    if (project !== undefined && hasUrl(params)) {
      // The clone is there either way; the project's menu can link it later.
      await link(project, params.url, scope).catch((error: unknown) =>
        console.warn(`[team] could not link the repository of a cloned project:`, error)
      )
    }
    return result
  }
  // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: only a unary method's handler is replaced, with one of the same signature.
  return { ...method, handler } as M
}

async function link(project: string, url: string, scope: RpcCallerScope | undefined) {
  const team = requireTeamRuntime()
  const address = cloneUrlFromForgePage(url.trim())
  await team.repositories?.linkClone(await resolveTeamActor(team, scope), project, address)
}

const hasUrl = (params: unknown): params is { url: string } =>
  typeof params === 'object' && params !== null && 'url' in params && typeof params.url === 'string'
