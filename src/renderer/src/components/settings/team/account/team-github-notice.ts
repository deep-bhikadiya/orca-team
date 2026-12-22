// Orca Team: tells a person with no GitHub account connected before their first push fails.
import { useEffect } from 'react'
import { toast } from 'sonner'
import { translate } from '@/i18n/i18n'
import { useAppStore } from '@/store/index'
import { useTeamHosts } from '../use-team-host'
import { readTeamGithub } from './team-account-client'

const toastId = (userId: string): string => `team-github-notice-${userId}`
const seenKey = (userId: string): string => `orca.team.githubNoticeSeen.${userId}`

export const dismissTeamGithubNotice = (userId: string): void => {
  toast.dismiss(toastId(userId))
}

/** Shown when Orca opens until the person connects or closes it; Settings › Your account still says it. */
export function useTeamGithubNotice(enabled: boolean): void {
  const hosts = useTeamHosts(enabled)
  useEffect(() => {
    let live = true
    for (const { target, me } of hosts) {
      const { id, role } = me.user
      // The owner's sessions fall back to the server's own GitHub setup.
      if (role === 'owner' || localStorage.getItem(seenKey(id))) {
        continue
      }
      void readTeamGithub(target)
        .catch(() => null)
        .then((status) => {
          if (live && status?.connected === false) {
            showNotice(id)
          }
        })
    }
    return () => {
      live = false
    }
  }, [hosts])
}

function showNotice(userId: string): void {
  toast(translate('settings.teamAccount.github.dialogTitle', 'Connect your GitHub account'), {
    id: toastId(userId),
    description: translate(
      'settings.teamAccount.github.missingHint',
      "Git and gh in your terminals and agents can't sign in to GitHub until you connect."
    ),
    duration: Infinity,
    action: {
      label: translate('settings.teamAccount.github.connect', 'Connect'),
      onClick: () => {
        const store = useAppStore.getState()
        store.openSettingsTarget({ pane: 'team-account', repoId: null })
        store.openSettingsPage()
      }
    },
    onDismiss: () => localStorage.setItem(seenKey(userId), '1')
  })
}
