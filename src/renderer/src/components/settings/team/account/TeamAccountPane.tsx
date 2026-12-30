// Settings › Your account: the signed-in person on a team server. Each part is its own group.
import React, { useState } from 'react'
import { isWebClientLocation } from '@/app-shell/platform/web-client-location'
import { Button } from '@/components/ui/button'
import { TeamFace } from '@/components/team-people/TeamFace'
import { useTranslate } from '@/i18n/use-translate'
import { teamRoleLabel } from '../../../../../../shared/team/words/team-role-labels'
import { SettingsGroup } from '../../section-layout/SettingsGroup'
import { TeamDevices } from '../TeamDevices'
import type { TeamHost } from '../use-team-host'
import { TeamGithubGroup } from './TeamGithubGroup'
import { TeamPictureRow } from './TeamPictureRow'
import { TeamPasswordDialog } from './TeamPasswordDialog'
import { useTeamLogOut } from './use-team-log-out'

export function TeamAccountPane({ host }: { host: TeamHost }): React.JSX.Element {
  const { target, me } = host
  const t = useTranslate()
  const { logOut, loggingOut } = useTeamLogOut()
  const [changingPassword, setChangingPassword] = useState(false)
  return (
    <div className="space-y-6">
      <SettingsGroup title={t('settings.teamAccount.signedInAs', 'Signed in as')}>
        <div data-settings-row="" className="flex min-h-12 items-center gap-3 py-2">
          <TeamFace
            target={target}
            userId={me.user.id}
            name={me.user.displayName}
            className="size-10"
          />
          <span className="min-w-0 flex-1">
            <span className="block truncate text-sm font-medium">{me.user.displayName}</span>
            <span className="block truncate text-xs text-muted-foreground">{me.user.email}</span>
          </span>
          <span className="shrink-0 text-xs text-muted-foreground">
            {teamRoleLabel(me.user.role, t)}
          </span>
          {isWebClientLocation() ? (
            <Button variant="outline" size="sm" disabled={loggingOut} onClick={() => void logOut()}>
              {t('settings.teamAccount.logOut.action', 'Log out')}
            </Button>
          ) : null}
        </div>
        {me.keepsPictures ? <TeamPictureRow host={host} /> : null}
        <div data-settings-row="" className="flex min-h-12 items-center gap-3 py-2">
          <span className="min-w-0 flex-1">
            <span className="block text-sm font-medium">
              {t('settings.teamAccount.password.title', 'Password')}
            </span>
            <span className="block text-xs text-muted-foreground">
              {t(
                'settings.teamAccount.password.hint',
                'Changing it signs you out on your other browsers and devices.'
              )}
            </span>
          </span>
          <Button variant="outline" size="sm" onClick={() => setChangingPassword(true)}>
            {t('settings.teamAccount.password.change', 'Change password')}
          </Button>
        </div>
      </SettingsGroup>
      <TeamGithubGroup host={host} />
      <TeamDevices host={host} whose="own" />
      {changingPassword ? (
        <TeamPasswordDialog
          target={target}
          email={me.user.email}
          onClose={() => setChangingPassword(false)}
        />
      ) : null}
    </div>
  )
}
