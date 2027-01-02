// Orca Team: who the phone's owner is on this server, and what the team pages read from it.
import { useMemo, useState } from 'react'
import type { UseQueryResult } from '@tanstack/react-query'
import {
  LOCAL_EXECUTION_HOST_ID,
  type ExecutionHostId
} from '../../../src/shared/execution-host/execution-host'
import type { FolderWorkspace } from '../../../src/shared/folder-workspaces/folder-workspace-types'
import { isThreadHomeRequestOrGroup } from '../../../src/shared/folder-workspaces/thread-home'
import { teamAccessEndedIn, type TeamAccessEnded } from '../../../src/shared/team/team-access'
import { MAX_TEAM_PICTURES_PER_CALL } from '../../../src/shared/team/team-pictures'
import {
  TEAM_ADMIN_CHOICES,
  TEAM_PEOPLE_READERS,
  type TeamRoleChoice
} from '../../../src/shared/team/team-role-permissions'
import { hostRepoCatalogQuery, NO_HOST_LIST_INPUT } from '../host-screen/catalog/host-list-queries'
import { mcpFolderWorkspacesRead } from '../mcp-servers/mcp-server-operations'
import { useWorkspaceExecutionHost } from '../navigation/workspace-execution-host'
import { defineHostQuery, useHostQuery, type HostQuery } from '../query/host-query'
import type { HostQueryParams } from '../query/host-query-key'
import type { RpcClient } from '../transport/rpc/rpc-client-contract'
import { runRpcOperation } from '../transport/rpc/rpc-operation'
import { RpcRefusedError } from '../transport/rpc/rpc-refused-error'
import * as team from './team-operations'

const FRESH = { staleTime: 0, gcTime: 5 * 60_000, refetchOnWindowFocus: true } as const

// A server without a team refuses the question: this Orca with team mode off, or any other Orca.
const NO_TEAM = /Team mode is not on|not available to mobile clients/
const hasNoTeam = (error: unknown): boolean =>
  error instanceof RpcRefusedError &&
  (error.code === 'method_not_found' || NO_TEAM.test(error.message))

/** Why this phone can no longer use the server, or null while it can. */
export const phoneAccessEndedIn = (error: unknown): TeamAccessEnded | null =>
  !(error instanceof RpcRefusedError)
    ? null
    : error.code === 'unauthorized'
      ? 'signed-out'
      : teamAccessEndedIn(error.message)

// Null on a server without a team.
export const teamMeQuery = defineHostQuery<typeof NO_HOST_LIST_INPUT, team.PhoneTeamMe | null>({
  family: 'team.me',
  fetch: async (client) => {
    try {
      return await runRpcOperation(client, team.teamMe)
    } catch (error) {
      if (hasNoTeam(error)) {
        return null
      }
      throw error
    }
  },
  staleTime: 60_000,
  gcTime: 30 * 60_000,
  refetchOnWindowFocus: true
})

export const teamMembersQuery = defineHostQuery({
  ...FRESH,
  family: 'team.members',
  fetch: async (client) =>
    (await runRpcOperation(client, team.teamMembersRead)).members.filter(
      (member) => member.status !== 'removed'
    )
})
/** By person: their picture's image address, and which picture that is. */
type TeamPictures = { images: ReadonlyMap<string, string>; versions: ReadonlyMap<string, string> }

/** `people` are ids, separated by commas. */
const teamPicturesQuery = defineHostQuery({
  family: 'team.pictures',
  fetch: async (
    client,
    _target,
    input: { people: string },
    previous: TeamPictures | undefined
  ): Promise<TeamPictures> => {
    const people = input.people.split(',').map((id) => ({ id, has: previous?.versions.get(id) }))
    const images = new Map<string, string>()
    const versions = new Map<string, string>()
    for (let at = 0; at < people.length; at += MAX_TEAM_PICTURES_PER_CALL) {
      const { pictures } = await runRpcOperation(client, team.teamPicturesRead, {
        people: people.slice(at, at + MAX_TEAM_PICTURES_PER_CALL)
      })
      for (const { id, version, jpeg } of pictures) {
        // Without `jpeg` it is still the one this phone has.
        const image = jpeg ? `data:image/jpeg;base64,${jpeg}` : previous?.images.get(id)
        if (version !== null && image) {
          images.set(id, image)
          versions.set(id, version)
        }
      }
    }
    return { images, versions }
  },
  staleTime: 60_000,
  gcTime: 30 * 60_000,
  refetchOnWindowFocus: true
})
export const teamInvitesQuery = defineHostQuery({
  ...FRESH,
  family: 'team.invites',
  fetch: async (client) => (await runRpcOperation(client, team.teamInvitesRead, {})).invites
})
export const teamDevicesQuery = defineHostQuery({
  ...FRESH,
  family: 'team.devices',
  fetch: async (client) =>
    (await runRpcOperation(client, team.teamDevicesRead)).devices.toSorted(
      (a, b) => (b.lastSeenAt ?? 0) - (a.lastSeenAt ?? 0)
    )
})
export const teamGithubQuery = defineHostQuery({
  ...FRESH,
  family: 'team.github',
  fetch: (client) => runRpcOperation(client, team.teamGithubRead)
})
export const teamRolesQuery = defineHostQuery({
  ...FRESH,
  family: 'team.roles',
  fetch: async (client) => (await runRpcOperation(client, team.teamRolesRead)).roles
})
export const teamGrantsQuery = defineHostQuery({
  ...FRESH,
  family: 'team.grants',
  fetch: async (client) => (await runRpcOperation(client, team.teamGrantsRead, {})).grants
})
export const teamSessionAccessQuery = defineHostQuery({
  ...FRESH,
  family: 'team.sessionAccess',
  fetch: async (client) => (await runRpcOperation(client, team.teamSessionAccessRead)).grants
})
export const teamPreviewsQuery = defineHostQuery({
  ...FRESH,
  family: 'team.previews',
  fetch: (client, _target, input: { projectId: string }) =>
    runRpcOperation(client, team.teamPreviewsRead, input)
})
export const teamRepositoriesQuery = defineHostQuery({
  ...FRESH,
  family: 'team.repositories',
  fetch: (client, _target, input: { projectId: string }) =>
    runRpcOperation(client, team.teamRepositoriesRead, input)
})
/** Whose a tab's terminals are, and what this person may do with them; the handles are separated by commas. */
export const teamTerminalsQuery = defineHostQuery({
  ...FRESH,
  family: 'team.terminals',
  fetch: (client, _target, input: { terminals: string }) =>
    runRpcOperation(client, team.teamTerminalsRead, { terminals: input.terminals.split(',') })
})
const teamFoldersQuery = defineHostQuery({
  ...FRESH,
  family: 'team.folders',
  fetch: async (client) =>
    mcpFolderWorkspacesRead.interpret(await mcpFolderWorkspacesRead.request(client))
      .folderWorkspaces,
  signal: { events: ['reposChanged'] }
})

/** `exec` names a server reached through a paired computer; a page inside its route leaves it out. */
export type TeamServer = {
  hostId: string
  client: RpcClient | null
  exec?: ExecutionHostId | undefined
}

export function useTeamQuery<TInput extends HostQueryParams, TData>(
  query: HostQuery<TInput, TData>,
  server: TeamServer,
  input: TInput,
  enabled = true,
  refetchInterval: number | false = false
): UseQueryResult<TData> {
  const routed = useWorkspaceExecutionHost()
  const exec = server.exec ?? routed ?? LOCAL_EXECUTION_HOST_ID
  const target = useMemo(() => ({ exec }), [exec])
  return useHostQuery(query, server, target, input, { enabled, refetchInterval })
}

const NO_PICTURES: TeamPictures['images'] = new Map()

/** The pictures of these people. Someone without one, or not answered yet, is left out. */
export function useTeamPictures(
  { server, me }: { server: TeamServer; me: team.PhoneTeamMe | null | undefined },
  userIds: readonly (string | null | undefined)[]
): TeamPictures['images'] {
  const people = [...new Set(userIds.filter(Boolean))].toSorted().join(',')
  const isAsked = me?.keepsPictures === true && people !== ''
  const images = useTeamQuery(teamPicturesQuery, server, { people }, isAsked).data?.images
  // A list that grows is a new question. Those already shown keep their pictures until it is answered.
  const [last, setLast] = useState(NO_PICTURES)
  if (images && images !== last) {
    setLast(images)
  }
  return images ?? last
}

/** Who this phone belongs to on the server; undefined until it answers, null without a team. */
export const useTeamMe = (
  server: TeamServer,
  enabled = true
): UseQueryResult<team.PhoneTeamMe | null> =>
  useTeamQuery(teamMeQuery, server, NO_HOST_LIST_INPUT, enabled)

export const teamAllows = (me: team.PhoneTeamMe, permission: TeamRoleChoice): boolean =>
  me.permissions.includes(permission)

/** Whether there is anything about other people this person may see. */
export const canManageTeam = (me: team.PhoneTeamMe): boolean =>
  TEAM_ADMIN_CHOICES.some((permission) => teamAllows(me, permission))

export const canListTeamPeople = (me: team.PhoneTeamMe): boolean =>
  TEAM_PEOPLE_READERS.some((permission) => teamAllows(me, permission))

/** The server names a folder workspace's project this way. */
export const teamFolderProjectId = (folderId: FolderWorkspace['id']): string => `folder:${folderId}`

export type PhoneTeamProject = {
  id: string
  name: string
  folder: string
  /** A chat without a project: it has a folder on the server, and nobody chooses who opens it. */
  isThread?: boolean
  /** The project group a folder is in. */
  groupId?: string
}

/** Every project this person can open on the server, by name. */
export function useTeamProjects(server: TeamServer): {
  projects: PhoneTeamProject[] | undefined
  error: Error | null
  refetch: () => void
} {
  const repos = useTeamQuery(hostRepoCatalogQuery, server, NO_HOST_LIST_INPUT)
  const folders = useTeamQuery(teamFoldersQuery, server, NO_HOST_LIST_INPUT)
  const projects =
    repos.data && folders.data
      ? [
          ...repos.data.catalog.map((repo) => ({
            id: repo.id,
            name: repo.displayName ?? repo.id,
            folder: repo.path ?? ''
          })),
          ...folders.data.map((folder) => ({
            id: teamFolderProjectId(folder.id),
            name: folder.name ?? folder.folderPath,
            folder: folder.folderPath,
            isThread: isThreadHomeRequestOrGroup(String(folder.projectGroupId)),
            ...(typeof folder.projectGroupId === 'string' ? { groupId: folder.projectGroupId } : {})
          }))
        ].toSorted((a, b) => a.name.localeCompare(b.name))
      : undefined
  return {
    projects,
    error: repos.error ?? folders.error,
    refetch: () => {
      void repos.refetch()
      void folders.refetch()
    }
  }
}
