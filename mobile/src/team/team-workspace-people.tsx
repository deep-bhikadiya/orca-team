// Orca Team: whose workspace a row of the workspace list shows, as the desktop's side bar does: whoever made
// it, then everyone with a terminal or chat open in it.
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode
} from 'react'
import { Text, View } from 'react-native'
import { useQueries, useQueryClient, type UseQueryResult } from '@tanstack/react-query'
import {
  LOCAL_EXECUTION_HOST_ID,
  type ExecutionHostId
} from '../../../src/shared/execution-host/execution-host'
import {
  HOST_LIST_BACKSTOP_POLL_MS,
  NO_HOST_LIST_INPUT
} from '../host-screen/catalog/host-list-queries'
import type { HostScreenController } from '../host-screen/use-host-screen-controller'
import { useKeptByKey } from '../hooks/use-kept-by-key'
import type { Translate } from '../i18n/mobile-i18n'
import { retainHostConnectionInvalidation } from '../query/host-connection-invalidation'
import { hostObserverOptions } from '../query/host-query'
import { spacing, type } from '../theme/mobile-theme'
import { themedStyleSheet, useThemedStyles } from '../theme/themed-styles'
import { workspaceRouteExecutionHost } from '../worktree/execution-hosts/execution-host-scoped-rpc-client'
import { serverRouteRpcClient } from '../worktree/execution-hosts/server-route-rpc-client'
import type { Worktree } from '../worktree/workspace-list/workspace-list-types'
import { TeamPersonFace } from './TeamPersonFace'
import {
  teamMeQuery,
  teamWorkspaceKey,
  teamWorkspacesQuery,
  type PhoneTeam,
  type TeamWorkspacePeople
} from './use-team'

const MAX_FACES = 3
const FACE = 16

type Row = Pick<Worktree, 'worktreeId' | 'worktreeInstanceId' | 'hostId'>
type RowPeople = TeamWorkspacePeople & { team: PhoneTeam }

const keyOf = ({ worktreeId, worktreeInstanceId }: Row): string =>
  teamWorkspaceKey(worktreeId, worktreeInstanceId)

const dataOf = <T,>(results: UseQueryResult<T>[]): (T | undefined)[] =>
  results.map(({ data }) => data)

const nobody = (_row: Row): RowPeople | null => null
const RowPeopleContext = createContext(nobody)

/** Null for a row nobody is known for, and for every row of a server without a team. */
export const useTeamRowPeople = (row: Row): RowPeople | null => useContext(RowPeopleContext)(row)

/** Asks each server in the list once, for all of its rows. */
export function TeamWorkspaceListPeople({
  controller,
  children
}: {
  controller: Pick<
    HostScreenController,
    'catalog' | 'client' | 'connState' | 'displayWorktrees' | 'hostCapabilities' | 'hostId'
  >
  children: ReactNode
}) {
  const { catalog, client, connState, displayWorktrees, hostCapabilities, hostId = '' } = controller
  // Behind another page the list asks nothing.
  const enabled = connState === 'connected' && catalog.subscribed
  const keysOf = new Map<ExecutionHostId, string[]>()
  for (const row of displayWorktrees) {
    const routed = workspaceRouteExecutionHost(client, hostCapabilities, row.hostId)
    if (routed !== null) {
      const exec = routed ?? LOCAL_EXECUTION_HOST_ID
      keysOf.set(exec, [...(keysOf.get(exec) ?? []), keyOf(row)])
    }
  }
  const asked = [...keysOf]
    .map(([exec, keys]) => [exec, keys.toSorted().join('\n')] as const)
    .sort()
  // The list is a new one with every step of an agent. As long as it has the same rows, none of them renders for this.
  const questions = useKeptByKey(JSON.stringify(asked), asked)
  const servers = useMemo(
    () =>
      questions.map(([exec, workspaces]) => ({
        exec,
        hostId,
        client:
          client && exec !== LOCAL_EXECUTION_HOST_ID ? serverRouteRpcClient(client, exec) : client,
        workspaces
      })),
    [client, hostId, questions]
  )
  // A server that is reached through the paired computer may come later than its rows, which the phone keeps.
  const queryClient = useQueryClient()
  useEffect(() => {
    const stops = servers.map(({ client: serverClient }) =>
      enabled && serverClient
        ? retainHostConnectionInvalidation(queryClient, hostId, serverClient)
        : undefined
    )
    return () => stops.forEach((stop) => stop?.())
  }, [enabled, hostId, queryClient, servers])
  const people = useQueries({
    queries: servers.map((server) => ({
      ...hostObserverOptions(
        teamMeQuery,
        server.client,
        hostId,
        { exec: server.exec },
        NO_HOST_LIST_INPUT
      ),
      enabled
    })),
    combine: dataOf
  })
  const answers = useQueries({
    queries: servers.map(({ exec, client: serverClient, workspaces }, index) => ({
      ...hostObserverOptions(teamWorkspacesQuery, serverClient, hostId, { exec }, { workspaces }),
      enabled: enabled && Boolean(people[index]),
      // The server sends no notice when someone closes a terminal.
      refetchInterval: HOST_LIST_BACKSTOP_POLL_MS
    })),
    combine: dataOf
  })
  // A list that changes is a new question. Rows already shown keep their people until it is answered.
  const [last, setLast] = useState<ReadonlyMap<ExecutionHostId, (typeof answers)[number]>>(
    new Map()
  )
  const fresh = servers.flatMap(({ exec }, index) => {
    const answer = answers[index]
    return answer && answer !== last.get(exec) ? [[exec, answer] as const] : []
  })
  if (fresh.length > 0) {
    setLast(new Map([...last, ...fresh]))
  }
  const peopleOf = useCallback(
    (row: Row): RowPeople | null => {
      const exec = row.hostId?.startsWith('runtime:') ? row.hostId : LOCAL_EXECUTION_HOST_ID
      const index = servers.findIndex((server) => server.exec === exec)
      const me = people[index]
      const found = last.get(exec)?.[keyOf(row)]
      return me && found ? { ...found, team: { server: servers[index], me } } : null
    },
    [servers, people, last]
  )
  const hasTeam = people.some(Boolean)
  return (
    <RowPeopleContext.Provider value={hasTeam ? peopleOf : nobody}>
      {children}
    </RowPeopleContext.Provider>
  )
}

/** The same in words, in the desktop's. */
export function teamRowPeopleLabel(row: RowPeople | null, t: Translate): string | null {
  if (!row) {
    return null
  }
  const { maker } = row
  const others = row.people
    .filter(({ id }) => id !== maker?.id)
    .map(({ displayName, isYou }) => (isYou ? t('settings.team.you', 'You') : displayName))
    .join(', ')
  if (!maker) {
    return t('team.workspace.sessionsOf', 'Terminals and chats of: {{people}}', { people: others })
  }
  return [
    maker.isYou
      ? t('team.workspace.madeByYou', 'Made by you')
      : t('team.workspace.madeBy', 'Made by {{name}}', { name: maker.displayName }),
    others && t('team.workspace.alsoHere', 'Also here: {{people}}', { people: others })
  ]
    .filter(Boolean)
    .join(', ')
}

/** Their faces, and the name of whoever made it. The row says the rest to a screen reader. */
export function TeamRowFaces({
  row,
  ring,
  dotted
}: {
  row: RowPeople
  /** The row's own ground, around each face. */
  ring: string
  /** More of the line follows. */
  dotted: boolean
}) {
  const styles = useThemedStyles(stylesSheet)
  const hidden = row.people.length - MAX_FACES
  return (
    <View style={styles.people}>
      {row.people.slice(0, MAX_FACES).map((person, index) => (
        <View
          key={person.id}
          style={[styles.face, { backgroundColor: ring }, index > 0 && styles.stacked]}
        >
          <TeamPersonFace team={row.team} person={person} size={FACE} />
        </View>
      ))}
      {hidden > 0 ? <Text style={styles.name}>+{hidden}</Text> : null}
      {/* Whoever only has something open here must not look like the one who made it, and your own
          picture is enough for you. */}
      {row.maker && !row.maker.isYou ? (
        <Text style={[styles.name, styles.maker]} numberOfLines={1}>
          {row.maker.displayName}
        </Text>
      ) : null}
      {dotted ? <Text style={styles.dot}>·</Text> : null}
    </View>
  )
}

const RING = 1

const stylesSheet = themedStyleSheet((colors) => ({
  // Centred beside text that lines up by its baseline.
  people: { flexDirection: 'row', alignItems: 'center', alignSelf: 'center', flexShrink: 0 },
  face: { padding: RING, borderRadius: FACE / 2 + RING, marginLeft: -RING },
  stacked: { marginLeft: -5 },
  name: { ...type.meta, marginLeft: spacing.xs, color: colors.textSecondary },
  maker: { maxWidth: 96 },
  dot: { ...type.meta, marginHorizontal: spacing.xs, color: colors.textMuted }
}))
