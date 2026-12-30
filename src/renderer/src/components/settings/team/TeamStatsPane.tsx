// Orca Team: usage names everyone's projects and sessions, so a team server gives it to its admins only.
import { GrokUsagePane } from '@/components/stats/GrokUsagePane'
import { StatsPane } from '@/components/stats/StatsPane'
import type { StatsHost } from '@/components/stats/StatsHostScope'
import { useTranslate } from '@/i18n/use-translate'
import { useTeamAdminsOnly } from '@/runtime/team/team-admins-only'
import { useAppStoreKey } from '@/store/use-app-store-keys'
import { TeamAdminsOnlyNote } from './TeamAdminOnly'

export function TeamStatsPane({ host }: { host: StatsHost }): React.JSX.Element {
  const t = useTranslate()
  const isGrokSignedIn = useAppStoreKey('rateLimits', (limits) => limits.grokAuthConfigured)
  const isForAdmins = useTeamAdminsOnly({ target: host.target, onServer: true })
  return (
    <StatsPane
      host={host}
      insteadOfUsage={
        isForAdmins ? (
          <div className="space-y-4">
            <TeamAdminsOnlyNote>
              {t(
                'components.settings.team.usageAdminsOnly',
                'Only team admins can see usage by project and session.'
              )}
            </TeamAdminsOnlyNote>
            {/* In a browser. It is about the server's one Grok sign-in, and names no project. */}
            {host.name === null && isGrokSignedIn ? <GrokUsagePane /> : null}
          </div>
        ) : undefined
      }
    />
  )
}
