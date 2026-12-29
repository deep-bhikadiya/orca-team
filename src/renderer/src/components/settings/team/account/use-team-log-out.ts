import { useState } from 'react'
import { toast } from 'sonner'
import { useConfirmationDialog } from '@/components/dismiss/confirmation/confirmation-dialog-context'
import { useMountedRef } from '@/hooks/useMountedRef'
import { useTranslate } from '@/i18n/use-translate'
import { readIpcErrorDetail } from '@/runtime/errors/ipc-error'
import { useAppStore } from '@/store/index'
import { endTeamSignIn, leaveToTeamSignIn } from '@/web/team/team-browser-sign-in'
import type { RuntimeClientTarget } from '../../../../../../shared/remote-runtime/host-catalog/runtime-client-target'
import {
  endTeamServerSignIn,
  forgetTeamServer,
  hasUnsavedFilesOn
} from '../app-sign-in/team-sign-in-session'

type Leaving = {
  hasUnsavedFiles: () => boolean
  endSignIn: () => Promise<unknown>
  leave: () => Promise<void>
}

/** A browser is signed in to the one server that serves it, and leaves its page. */
const FROM_BROWSER: Leaving = {
  hasUnsavedFiles: () => useAppStore.getState().openFiles.some((file) => file.isDirty),
  endSignIn: endTeamSignIn,
  leave: leaveToTeamSignIn
}

/** The app keeps this computer's own work and its other servers. */
const fromApp = (environmentId: string): Leaving => ({
  hasUnsavedFiles: () => hasUnsavedFilesOn(environmentId),
  endSignIn: () => endTeamServerSignIn(environmentId),
  leave: () => forgetTeamServer(environmentId)
})

/** Logs this browser or this computer out of a team server. */
export function useTeamLogOut(): {
  logOut: (target: RuntimeClientTarget) => Promise<void>
  loggingOut: boolean
} {
  const t = useTranslate()
  const confirm = useConfirmationDialog()
  const mounted = useMountedRef()
  const [loggingOut, setLoggingOut] = useState(false)

  const run = async (target: RuntimeClientTarget): Promise<void> => {
    const { hasUnsavedFiles, endSignIn, leave } =
      target.kind === 'environment' ? fromApp(target.environmentId) : FROM_BROWSER
    if (
      hasUnsavedFiles() &&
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
    try {
      await endSignIn()
    } catch {
      const anyway = await confirm({
        title: t('settings.teamAccount.logOut.unreachable', "The server didn't answer"),
        description: t(
          'settings.teamAccount.logOut.unreachableDetail',
          'You can still log out here, but the server keeps this sign-in until it is ended there.'
        ),
        confirmLabel: t('settings.teamAccount.logOut.anyway', 'Log out here')
      })
      if (!anyway) {
        return
      }
    }
    const server =
      target.kind === 'environment' &&
      useAppStore.getState().runtimeEnvironments.find(({ id }) => id === target.environmentId)?.name
    await leave()
    if (server) {
      toast.success(t('settings.teamAccount.logOut.done', 'Logged out of {{server}}', { server }), {
        description: t(
          'settings.teamAccount.logOut.doneDetail',
          'Your projects and running agents stay on the server.'
        )
      })
    }
  }

  const logOut = async (target: RuntimeClientTarget): Promise<void> => {
    setLoggingOut(true)
    try {
      await run(target)
    } catch (error) {
      toast.error(readIpcErrorDetail(error) ?? String(error))
    } finally {
      if (mounted.current) {
        setLoggingOut(false)
      }
    }
  }

  return { logOut, loggingOut }
}
