// Orca Team: the homes of bots and of groups of bots. Each belongs to one person, so nobody hands them out as projects.
import type { NO_HOST_LIST_INPUT } from '../host-screen/catalog/host-list-queries'
import { defineHostQuery } from '../query/host-query'
import { runRpcOperation } from '../transport/rpc/rpc-operation'
import { teamBotGroupHomesRead, teamBotHomesRead } from './team-operations'
import { teamFolderProjectId, type PhoneTeamProject } from './use-team'

/** Their projects' ids. */
export const teamBotHomesQuery = defineHostQuery<typeof NO_HOST_LIST_INPUT, string[]>({
  family: 'team.botHomes',
  fetch: async (client) => {
    const [{ bots }, { groups }] = await Promise.all([
      runRpcOperation(client, teamBotHomesRead),
      runRpcOperation(client, teamBotGroupHomesRead)
    ])
    return [...bots, ...groups].flatMap(({ folderWorkspaceId }) =>
      folderWorkspaceId ? [teamFolderProjectId(folderWorkspaceId)] : []
    )
  },
  staleTime: 0,
  gcTime: 5 * 60_000,
  refetchOnWindowFocus: true
})

export function withoutBotHomes(
  projects: readonly PhoneTeamProject[],
  homes: readonly string[]
): PhoneTeamProject[] {
  // The server lists no groups while bots are turned off, but all homes share one project group.
  const homeGroups = new Set(
    projects.flatMap(({ id, groupId }) => (groupId && homes.includes(id) ? [groupId] : []))
  )
  return projects.filter(
    ({ id, groupId }) => !homes.includes(id) && !(groupId && homeGroups.has(groupId))
  )
}
