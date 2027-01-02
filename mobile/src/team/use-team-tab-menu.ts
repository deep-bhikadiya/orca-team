// Orca Team: in a tab's menu, who started it and, for those who may give others access, Share.
import { UserPlus } from 'lucide-react-native'
import { getRepoIdFromWorktreeId } from '../../../src/shared/worktree/id'
import type { ActionSheetAction } from '../components/sheets/ActionSheetModal'
import { useMobileTranslation } from '../i18n/use-mobile-translation'
import { useWorkspaceExecutionHost } from '../navigation/workspace-execution-host'
import type { MobileSessionGroups } from '../session/mobile-session-groups'
import type { MobileSessionTab } from '../session/tabs/mobile-session-tabs'
import { teamShareHref } from './team-routes'
import { teamTerminalsQuery, useTeamMe, useTeamQuery } from './use-team'

/** A tab's panes are shared together; a chat goes by its own id where a terminal goes by its handle. */
export function teamSessionsOfTab(
  tab: MobileSessionTab | null,
  tabs: readonly MobileSessionTab[]
): string[] {
  if (tab?.type === 'agent-session') {
    return [tab.sessionId]
  }
  if (tab?.type !== 'terminal') {
    return []
  }
  const panes = tabs.flatMap((other) =>
    other.type === 'terminal' && other.terminal && other.parentTabId === tab.parentTabId
      ? [other.terminal]
      : []
  )
  return tab.parentTabId ? panes : tab.terminal ? [tab.terminal] : []
}

export function useTeamTabMenu(
  controller: Pick<MobileSessionGroups, 'route' | 'connection' | 'tabState'>,
  tab: MobileSessionTab | null,
  visible: boolean
): { startedBy: string | null; actions: ActionSheetAction[] } {
  const { hostId, router, worktreeId } = controller.route
  const { client, connState } = controller.connection
  const { sessionTabs } = controller.tabState
  const t = useMobileTranslation()
  const executionHost = useWorkspaceExecutionHost()
  const server = { hostId, client }
  const sessions = teamSessionsOfTab(tab, sessionTabs)
  const asks = visible && connState === 'connected'
  const { data: me } = useTeamMe(server, asks)
  const { data } = useTeamQuery(
    teamTerminalsQuery,
    server,
    { terminals: sessions.join(',') },
    asks && Boolean(me) && sessions.length > 0
  )
  const owner = data?.terminals.find((one) => one.owner && one.access !== 'own')?.owner
  return {
    startedBy: owner
      ? t('team.session.startedBy', 'Started by {{name}}', { name: owner.displayName })
      : null,
    actions:
      tab?.type === 'terminal' && data?.canShare && data.terminals.length > 0
        ? [
            {
              id: 'teamShare',
              label: t('team.phone.share', 'Share'),
              icon: UserPlus,
              navigates: true,
              closeBeforePress: true,
              onPress: () =>
                router.push(
                  teamShareHref(
                    { hostId, executionHost },
                    sessions,
                    worktreeId.startsWith('folder:')
                      ? worktreeId
                      : getRepoIdFromWorktreeId(worktreeId),
                    tab.title
                  )
                )
            }
          ]
        : []
  }
}
