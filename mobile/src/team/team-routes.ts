// Orca Team: the addresses of the team pages.
import type { ExecutionHostId } from '../../../src/shared/execution-host/execution-host'
import { workspaceRouteParams } from '../navigation/workspace-execution-host'

type Where = { hostId: string; executionHost?: ExecutionHostId | undefined }

const teamHref = ({ hostId, executionHost }: Where, params: Record<string, string>): string => {
  const search = new URLSearchParams({
    ...workspaceRouteParams(executionHost),
    ...params
  }).toString()
  return `/h/${encodeURIComponent(hostId)}/team${search ? `?${search}` : ''}`
}

export const teamHomeHref = (where: Where): string => teamHref(where, {})

/** `project` is a repository's id, or `folder:<id>` for a folder workspace. */
export const teamProjectHref = (where: Where, project: string, name: string): string =>
  teamHref(where, { project, name })

/** `terminals` are the handles of a tab's panes. */
export const teamShareHref = (
  where: Where,
  terminals: readonly string[],
  project: string,
  name: string
): string => teamHref(where, { terminals: terminals.join(','), project, name })
