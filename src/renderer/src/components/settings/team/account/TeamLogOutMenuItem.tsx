import React from 'react'
import { LogOut } from 'lucide-react'
import { isWebClientLocation } from '@/app-shell/platform/web-client-location'
import { DropdownMenuItem, DropdownMenuSeparator } from '@/components/ui/dropdown-menu'
import { useTranslate } from '@/i18n/use-translate'
import { useTeamHosts } from '../use-team-host'
import { useTeamLogOut } from './use-team-log-out'

/** The rail menu's last row, in a browser signed in to a team server. */
export function TeamLogOutMenuItem(): React.JSX.Element | null {
  const t = useTranslate()
  const [host] = useTeamHosts(isWebClientLocation())
  const { logOut } = useTeamLogOut()
  return host ? (
    <>
      <DropdownMenuSeparator />
      <DropdownMenuItem onSelect={() => void logOut()}>
        <LogOut className="size-3.5" />
        {t('settings.teamAccount.logOut.action', 'Log out')}
        <span className="ml-auto truncate pl-2 text-xs text-muted-foreground">
          {host.me.user.displayName}
        </span>
      </DropdownMenuItem>
    </>
  ) : null
}
