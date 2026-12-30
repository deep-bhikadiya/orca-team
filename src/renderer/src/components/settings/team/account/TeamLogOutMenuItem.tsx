import React from 'react'
import { LogOut } from 'lucide-react'
import { isWebClientLocation } from '@/app-shell/platform/web-client-location'
import { TeamFace } from '@/components/team-people/TeamFace'
import { DropdownMenuItem, DropdownMenuSeparator } from '@/components/ui/dropdown-menu'
import { useTranslate } from '@/i18n/use-translate'
import { useTeamHosts } from '../use-team-host'
import { useTeamLogOut } from './use-team-log-out'

/** The rail menu's last row, in a browser signed in to a team server. */
export function TeamLogOutMenuItem(): React.JSX.Element | null {
  const t = useTranslate()
  const isBrowser = isWebClientLocation()
  const [host] = useTeamHosts(isBrowser)
  const { logOut } = useTeamLogOut()
  // The desktop app can know team servers too, but logging out here would clear the app's own data.
  return isBrowser && host ? (
    <>
      <DropdownMenuSeparator />
      <DropdownMenuItem onSelect={() => void logOut()}>
        <LogOut className="size-3.5" />
        {t('settings.teamAccount.logOut.action', 'Log out')}
        <span className="ml-auto flex min-w-0 items-center gap-1.5 pl-2 text-xs text-muted-foreground">
          <TeamFace target={host.target} userId={host.me.user.id} name={host.me.user.displayName} />
          <span className="min-w-0 truncate">{host.me.user.displayName}</span>
        </span>
      </DropdownMenuItem>
    </>
  ) : null
}
