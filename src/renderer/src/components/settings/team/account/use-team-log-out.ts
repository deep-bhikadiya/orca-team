import { useState } from 'react'
import { useConfirmationDialog } from '@/components/dismiss/confirmation/confirmation-dialog-context'
import { useTranslate } from '@/i18n/use-translate'
import { useAppStore } from '@/store/index'
import { endTeamSignIn, leaveToTeamSignIn } from '@/web/team/team-browser-sign-in'

/** Logs this browser out of its team server. Only the browser client has a sign-in of its own. */
export function useTeamLogOut(): { logOut: () => Promise<void>; loggingOut: boolean } {
  const t = useTranslate()
  const confirm = useConfirmationDialog()
  const [loggingOut, setLoggingOut] = useState(false)

  const logOut = async (): Promise<void> => {
    if (
      useAppStore.getState().openFiles.some((file) => file.isDirty) &&
      !(await confirm({
        title: t('settings.teamAccount.logOut.unsaved', 'Log out without saving?'),
        description: t(
          'settings.teamAccount.logOut.unsavedDetail',
          'Some open files have changes that are not saved. Logging out discards them.'
        ),
        confirmLabel: t('settings.teamAccount.logOut.action', 'Log out'),
        confirmVariant: 'destructive'
      }))
    ) {
      return
    }
    setLoggingOut(true)
    try {
      await endTeamSignIn()
    } catch {
      const leave = await confirm({
        title: t('settings.teamAccount.logOut.unreachable', "The server didn't answer"),
        description: t(
          'settings.teamAccount.logOut.unreachableDetail',
          'You can still log out here, but the server keeps this sign-in until it is ended there.'
        ),
        confirmLabel: t('settings.teamAccount.logOut.anyway', 'Log out here')
      })
      if (!leave) {
        setLoggingOut(false)
        return
      }
    }
    await leaveToTeamSignIn()
  }

  return { logOut, loggingOut }
}
