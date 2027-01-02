// Orca Team on the phone. Host ⋯ › Team shows the person's account and, for those who may manage it,
// the team; with a project or a tab's terminals in the address it shows that project or sharing.
import { useCallback, useMemo, useState, type ReactNode } from 'react'
import { View } from 'react-native'
import { useLocalSearchParams } from 'expo-router'
import { useQueryClient } from '@tanstack/react-query'
import { LogOut, Users } from 'lucide-react-native'
import { OptionPager, useOptionPager } from '../components/bottom-drawer/BottomDrawer'
import {
  MobileLoadErrorState,
  MobileOfflineState,
  MobileStateView
} from '../components/feedback/MobileStateView'
import {
  HostOfflineBanner,
  useHostOfflineBanner
} from '../components/host-connection/HostOfflineBanner'
import { useMobileTranslation } from '../i18n/use-mobile-translation'
import { McpPageFrame } from '../mcp-servers/McpPageFrame'
import { useMcpHostName } from '../mcp-servers/use-mcp-host-name'
import { firstParam } from '../navigation/route-param-reader'
import { useRouteHandoff } from '../navigation/route-handoff'
import { useBackClaim } from '../navigation/use-back-claim'
import { hostScopeKey } from '../query/host-query-key'
import { themedStyleSheet, useThemedStyles } from '../theme/themed-styles'
import { useForceReconnect } from '../transport/connection/host-client-hooks'
import { useWorkspaceClient } from '../worktree/execution-hosts/use-workspace-client'
import { agentLimitWords } from '../../../src/shared/team/words/team-agent-limit-words'
import { TeamActivityPage } from './TeamActivityPage'
import { TeamAgentLimitsPage } from './TeamAgentLimitsPage'
import { TeamHomePage, type TeamSubpage } from './TeamHomePage'
import type { PhoneTeamUser } from './team-operations'
import { TeamOtherDevicesPage } from './TeamOtherDevicesPage'
import { TeamPeoplePage } from './TeamPeoplePage'
import { TeamPersonPage } from './TeamPersonPage'
import { TeamProjectPage } from './TeamProjectPage'
import { TeamRolesPage } from './TeamRolesPage'
import { TeamSharePage } from './TeamSharePage'
import { useTeamPage, type TeamPage } from './use-team-page'
import { phoneAccessEndedIn, teamMembersQuery, useTeamMe, useTeamQuery } from './use-team'
import { NO_HOST_LIST_INPUT } from '../host-screen/catalog/host-list-queries'

type Params = 'hostId' | 'project' | 'terminals' | 'name'

export function MobileTeamScreen() {
  const styles = useThemedStyles(stylesSheet)
  const t = useMobileTranslation()
  const router = useRouteHandoff()
  const queryClient = useQueryClient()
  const params = useLocalSearchParams<Partial<Record<Params, string | string[]>>>()
  const hostId = firstParam(params.hostId)
  const project = firstParam(params.project)
  const terminals = firstParam(params.terminals)
  const name = firstParam(params.name)
  const { client, state, workspaceServer } = useWorkspaceClient(hostId)
  const pairedHostName = useMcpHostName(hostId)
  const hostName = workspaceServer?.name?.trim() || pairedHostName
  const online = state === 'connected'
  const server = useMemo(() => ({ hostId, client }), [hostId, client])
  const me = useTeamMe(server)
  const { page: shared, overlays } = useTeamPage(server, online)
  const forceReconnect = useForceReconnect()
  const reconnect = useMemo(
    () =>
      hostId && !workspaceServer && forceReconnect
        ? () => void forceReconnect(hostId)
        : client
          ? () => client.notifyForeground('focus')
          : null,
    [client, forceReconnect, hostId, workspaceServer]
  )
  const offline = useHostOfflineBanner({
    client,
    connState: state,
    lastConnectedAt: client?.getLastConnectedAt() ?? null,
    outage: state === 'disconnected',
    forceReconnect: reconnect,
    hasData: true,
    asOf: me.dataUpdatedAt || null
  })
  const banner = offline ? (
    <HostOfflineBanner
      hostName={hostName}
      offline={offline.offline}
      asOf={me.data ? offline.asOf : null}
      onRetry={offline.retry}
    />
  ) : null

  const [refreshing, setRefreshing] = useState(false)
  const refresh = useCallback(() => {
    if (!online) {
      return
    }
    setRefreshing(true)
    void queryClient
      .refetchQueries({
        queryKey: hostScopeKey(hostId),
        type: 'active',
        predicate: ({ queryKey }) => String(queryKey[2]).startsWith('team.')
      })
      .finally(() => setRefreshing(false))
  }, [hostId, online, queryClient])

  const pager = useOptionPager<TeamSubpage>()
  const personPager = useOptionPager<'person'>()
  const [personId, setPersonId] = useState<string | null>(null)
  useBackClaim(() => {
    if (personPager.page) {
      personPager.close()
    } else if (pager.page) {
      pager.close()
    } else {
      return false
    }
    return true
  })

  const frame = (title: string, onBack: () => void, children: ReactNode, fill = false) => (
    <McpPageFrame
      title={title}
      subtitle={hostName}
      banner={banner}
      refreshing={refreshing}
      // Never taken away while a page shows: that builds the page anew and closes its open sheet.
      onRefresh={fill ? undefined : refresh}
      onBack={onBack}
      fill={fill}
    >
      {children}
    </McpPageFrame>
  )
  const back = () => router.back()

  // Before the rest: the last answer about the person is still there after they logged out.
  const ended = state === 'auth-failed' ? 'signed-out' : phoneAccessEndedIn(me.error)
  if (ended) {
    return frame(
      t('team.phone.title', 'Team'),
      back,
      <MobileStateView
        icon={LogOut}
        title={
          ended === 'signed-out'
            ? t('team.phone.signedOut', 'This phone is logged out')
            : t('team.phone.accessEnded', 'You no longer have access')
        }
        message={
          ended === 'signed-out'
            ? t(
                'team.phone.signedOutDetail',
                "To use {{host}} again, open the server's sign-in page on this phone and sign in.",
                { host: hostName }
              )
            : t('team.phone.accessEndedDetail', 'Ask a team admin of {{host}}.', { host: hostName })
        }
      />,
      true
    )
  }

  if (!me.data) {
    const reading = online || state === 'connecting' || state === 'reconnecting'
    return frame(
      t('team.phone.title', 'Team'),
      back,
      me.data === null ? (
        <MobileStateView
          icon={Users}
          title={t('team.phone.noTeam', '{{host}} has no team', { host: hostName })}
          message={t(
            'team.phone.noTeamDetail',
            'Accounts, sharing and previews are there only on an Orca Team server.'
          )}
        />
      ) : me.error ? (
        <MobileLoadErrorState error={me.error} onRetry={() => void me.refetch()} />
      ) : reading ? (
        <MobileStateView loading title={t('common.loading', 'Loading…')} />
      ) : (
        <MobileOfflineState hostName={hostName} onReconnect={reconnect} />
      ),
      true
    )
  }

  const page: TeamPage = { ...shared, me: me.data }
  const main = terminals ? (
    frame(
      name
        ? t('team.share.title', 'Share “{{session}}”', { session: name })
        : t('team.phone.share', 'Share'),
      back,
      <TeamSharePage page={page} terminals={terminals} projectId={project} />
    )
  ) : project ? (
    frame(
      name || t('team.phone.title', 'Team'),
      back,
      <TeamProjectPage page={page} projectId={project} />
    )
  ) : (
    <OptionPager
      pager={pager}
      fill
      main={frame(
        t('team.phone.title', 'Team'),
        back,
        <TeamHomePage page={page} onOpen={pager.open} />
      )}
      page={
        pager.page === 'people' ? (
          <OptionPager
            pager={personPager}
            fill
            main={frame(
              t('settings.team.people', 'People'),
              pager.close,
              <TeamPeoplePage
                page={page}
                onOpenPerson={(userId) => {
                  setPersonId(userId)
                  personPager.open('person')
                }}
              />
            )}
            page={
              personPager.page ? (
                <PersonFrame page={page} personId={personId}>
                  {(person, content) => frame(person.displayName, personPager.close, content)}
                </PersonFrame>
              ) : null
            }
          />
        ) : pager.page === 'roles' ? (
          frame(
            t('settings.team.roles.title', 'What each role may do'),
            pager.close,
            <TeamRolesPage page={page} />
          )
        ) : pager.page === 'limits' ? (
          frame(agentLimitWords(t).title, pager.close, <TeamAgentLimitsPage page={page} />)
        ) : pager.page === 'devices' ? (
          frame(
            t('settings.team.devices.others', "Everyone else's devices"),
            pager.close,
            <TeamOtherDevicesPage page={page} />
          )
        ) : pager.page === 'activity' ? (
          frame(
            t('settings.team.activity.title', 'Activity'),
            pager.close,
            <TeamActivityPage page={page} />
          )
        ) : null
      }
    />
  )
  return (
    <View style={styles.page}>
      {main}
      {overlays}
    </View>
  )
}

/** A person as the last read of the list has them; someone just removed keeps their page while it closes. */
function PersonFrame({
  page,
  personId,
  children
}: {
  page: TeamPage
  personId: string | null
  children: (person: PhoneTeamUser, content: ReactNode) => ReactNode
}) {
  const members = useTeamQuery(teamMembersQuery, page.server, NO_HOST_LIST_INPUT)
  const found = members.data?.find((member) => member.id === personId)
  const [shown, setShown] = useState(found)
  if (found && found !== shown) {
    setShown(found)
  }
  const person = found ?? (shown ? { ...shown, status: 'removed' as const } : undefined)
  return person ? children(person, <TeamPersonPage page={page} person={person} />) : null
}

const stylesSheet = themedStyleSheet((colors) => ({
  page: { flex: 1, backgroundColor: colors.sheetSurface }
}))
