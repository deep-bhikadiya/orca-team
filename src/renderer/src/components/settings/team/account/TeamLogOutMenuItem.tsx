import React from 'react'
import { LogIn, LogOut } from 'lucide-react'
import { DropdownMenuItem, DropdownMenuSeparator } from '@/components/ui/dropdown-menu'
import { useTranslate } from '@/i18n/use-translate'
import { getRuntimeTargetHostId } from '@/runtime/rpc/targets/runtime-client-target'
import { useAppStoreKey } from '@/store/use-app-store-keys'
import { canSignInFromApp, requestTeamSignIn } from '../app-sign-in/team-sign-in-request'
import { useTeamHosts, type TeamHost } from '../use-team-host'
import { useTeamLogOut } from './use-team-log-out'

/** The rail menu's last row: out of the team server, or in to one from the app. */
export function TeamLogOutMenuItem(): React.JSX.Element | null {
  const t = useTranslate()
  const signedIn = useTeamHosts(true)
  const environments = useAppStoreKey('runtimeEnvironments')
  const { logOut } = useTeamLogOut()
  // Someone on several team servers has to see which one each row is about.
  const nameOf = ({ target, me }: TeamHost): string =>
    (signedIn.length > 1 &&
      target.kind === 'environment' &&
      environments.find(({ id }) => id === target.environmentId)?.name) ||
    me.user.displayName
  if (signedIn.length === 0 && !canSignInFromApp()) {
    return null
  }
  return (
    <>
      <DropdownMenuSeparator />
      {signedIn.map((host) => (
        <DropdownMenuItem
          key={getRuntimeTargetHostId(host.target)}
          onSelect={() => void logOut(host.target)}
        >
          <LogOut className="size-3.5" />
          {t('settings.teamAccount.logOut.action', 'Log out')}
          <span className="ml-auto truncate pl-2 text-xs text-muted-foreground">
            {nameOf(host)}
          </span>
        </DropdownMenuItem>
      ))}
      {signedIn.length === 0 ? (
        <DropdownMenuItem onSelect={() => requestTeamSignIn()}>
          <LogIn className="size-3.5" />
          {t('settings.teamAccount.signIn.menu', 'Sign in to a team server…')}
        </DropdownMenuItem>
      ) : null}
    </>
  )
}
