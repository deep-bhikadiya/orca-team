// Orca Team: in a workspace, whose each tab is when someone else started it, and faces beside chat messages.
import { createContext, useContext, useMemo, useState, type ReactNode } from 'react'
import { Text, View } from 'react-native'
import {
  TEAM_TYPIST,
  type PersonTypist
} from '../../../src/shared/agent-session/journal/agent-journal-typed-by'
import { useMobileTranslation } from '../i18n/use-mobile-translation'
import type { MobileSessionGroups } from '../session/mobile-session-groups'
import type { MobileSessionTab } from '../session/tabs/mobile-session-tabs'
import { spacing, type } from '../theme/mobile-theme'
import { themedStyleSheet, useThemedStyles } from '../theme/themed-styles'
import { TeamFace } from './TeamFace'
import { TeamPersonFace } from './TeamPersonFace'
import { teamSessionsOfTab } from './use-team-tab-menu'
import { teamTerminalsQuery, useTeamMe, useTeamQuery, type PhoneTeam } from './use-team'

type Person = { id: string; displayName: string }
type SessionPeople = {
  team: PhoneTeam
  /** By terminal or chat: whoever started it, unless that is this phone's owner. */
  others: ReadonlyMap<string, Person>
  tabs: readonly MobileSessionTab[]
}

const SessionPeopleContext = createContext<SessionPeople | null>(null)

/** Asks once for all tabs of the open workspace; nothing on a server without a team. */
export function TeamSessionPeople({
  controller,
  children
}: {
  controller: Pick<MobileSessionGroups, 'route' | 'connection' | 'tabState'>
  children: ReactNode
}) {
  const { hostId } = controller.route
  const { client, connState } = controller.connection
  const { sessionTabs } = controller.tabState
  const server = useMemo(() => ({ hostId, client }), [hostId, client])
  const connected = connState === 'connected'
  const { data: me } = useTeamMe(server, connected)
  const sessions = [...new Set(sessionTabs.flatMap((tab) => teamSessionsOfTab(tab, sessionTabs)))]
  const { data } = useTeamQuery(
    teamTerminalsQuery,
    server,
    { terminals: sessions.toSorted().join(',') },
    connected && Boolean(me) && sessions.length > 0
  )
  // One more tab is a new question. The others keep their people until it is answered.
  const [last, setLast] = useState(data)
  if (data && data !== last) {
    setLast(data)
  }
  const people = useMemo(
    () =>
      me
        ? {
            team: { server, me },
            others: new Map(
              (last?.terminals ?? []).flatMap(({ terminal, owner, access }) =>
                owner && access !== 'own' ? [[terminal, owner] as const] : []
              )
            ),
            tabs: sessionTabs
          }
        : null,
    [server, me, last, sessionTabs]
  )
  return <SessionPeopleContext.Provider value={people}>{children}</SessionPeopleContext.Provider>
}

/** Who started a tab, and the same in words, when that is someone else. */
export function useTeamTabStarter(
  tab: MobileSessionTab | undefined
): { person: Person; label: string } | null {
  const people = useContext(SessionPeopleContext)
  const t = useMobileTranslation()
  const person =
    people && tab
      ? teamSessionsOfTab(tab, people.tabs).flatMap((id) => people.others.get(id) ?? [])[0]
      : undefined
  return person
    ? {
        person,
        label: t('team.session.startedBy', 'Started by {{name}}', { name: person.displayName })
      }
    : null
}

/** Their face and name; the row or title around it says it to a screen reader. */
export function TeamTabStarter({
  person,
  inTitle = false
}: {
  person: Person
  /** The workspace's name follows on the same line. */
  inTitle?: boolean
}) {
  const styles = useThemedStyles(stylesSheet)
  const team = useContext(SessionPeopleContext)?.team
  return team ? (
    <View style={styles.starter} aria-hidden importantForAccessibility="no-hide-descendants">
      <TeamPersonFace team={team} person={person} size={14} />
      <Text style={[styles.name, inTitle && styles.titleName]} numberOfLines={1}>
        {person.displayName}
      </Text>
      {inTitle ? <Text style={[styles.name, styles.dot]}>·</Text> : null}
    </View>
  ) : null
}

/** Beside the name of whoever wrote in a shared chat; nothing for anyone who is not on the team. */
export function TeamTypistFace({ typist, size }: { typist: PersonTypist; size: number }) {
  const team = useContext(SessionPeopleContext)?.team
  if (!typist.team) {
    return null
  }
  const id = typist.accountId.slice(TEAM_TYPIST.length)
  return team ? (
    <TeamPersonFace team={team} person={{ id, displayName: typist.name }} size={size} />
  ) : (
    <TeamFace userId={id} name={typist.name} picture={undefined} size={size} />
  )
}

const stylesSheet = themedStyleSheet((colors) => ({
  // On a small phone both names in the title get shorter, the workspace's more so: it is often the longer one.
  starter: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
    flexShrink: 0.3,
    minWidth: 0
  },
  name: { ...type.meta, flexShrink: 1, minWidth: 0, color: colors.textSecondary },
  titleName: { maxWidth: 72 },
  dot: { flexShrink: 0 }
}))
