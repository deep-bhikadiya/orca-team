// Orca Team: tells a person with no GitHub account connected before their first push fails.
import { useEffect } from 'react'
import { toast } from 'sonner'
import { translate } from '@/i18n/i18n'
import { useAppStore } from '@/store/index'
import type { RuntimeClientTarget } from '../../../../../../shared/remote-runtime/host-catalog/runtime-client-target'
import { useTeamHosts } from '../use-team-host'
import { readTeamGithub } from './team-account-client'
import { teamNoticeTitle } from './team-notice-title'

const toastId = (userId: string): string => `team-github-notice-${userId}`
const seenKey = (userId: string): string => `orca.team.githubNoticeSeen.${userId}`

/** Whose notice is on screen, so that only the person closing it counts as having seen it. */
const showing = new Set<string>()

export const dismissTeamGithubNotice = (userId: string): void => {
  toast.dismiss(toastId(userId))
}

/** Shown when Orca opens until the person connects or closes it; Settings › Your account still says it. */
export function useTeamGithubNotice(enabled: boolean): void {
  const hosts = useTeamHosts(enabled)
  useEffect(() => {
    let live = true
    for (const userId of showing) {
      if (!hosts.some(({ me }) => me.user.id === userId)) {
        showing.delete(userId)
        toast.dismiss(toastId(userId))
      }
    }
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
            showNotice(target, id)
          }
        })
    }
    return () => {
      live = false
    }
  }, [hosts])
}

function showNotice(target: RuntimeClientTarget, userId: string): void {
  const title = translate('settings.teamAccount.github.dialogTitle', 'Connect your GitHub account')
  showing.add(userId)
  toast(teamNoticeTitle(target, title), {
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
        store.openSettingsTarget({ pane: 'team-account', repoId: null, hostScope: target })
        store.openSettingsPage()
      }
    },
    onDismiss: () => {
      if (showing.delete(userId)) {
        localStorage.setItem(seenKey(userId), '1')
      }
    }
  })
}
