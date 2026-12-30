import { useState } from 'react'
import { toast } from 'sonner'
import { useMountedRef } from '@/hooks/useMountedRef'
import { useConfirmationDialog } from '@/lib/confirmation/confirmation-dialog-context'
import { useTranslate } from '@/i18n/use-translate'
import { readIpcErrorDetail } from '@/runtime/errors/ipc-error'
import { useAppStore } from '@/store/index'
import { endTeamSignIn, leaveToTeamSignIn } from '@/web/team/team-browser-sign-in'
import type { ConfirmedUnsavedDiscards } from '@/store/slices/worktrees/teardown/removed-workspace-unsaved-files'
import type { RuntimeClientTarget } from '#shared/remote-runtime/host-catalog/runtime-client-target'
import { unsavedWorkOn } from '../app-sign-in/team-server-leftovers'
import {
  assertTeamServerCanGo,
  endTeamServerSignIn,
  forgetTeamServer
} from '../app-sign-in/team-sign-in-session'

type Leaving = {
  /** Null when nothing is unsaved. */
  unsaved: () => Promise<ConfirmedUnsavedDiscards | null>
  endSignIn: () => Promise<unknown>
  leave: (discards: ConfirmedUnsavedDiscards | null) => Promise<void>
}

/** A browser is signed in to the one server that serves it, and leaves its page. */
const FROM_BROWSER: Leaving = {
  unsaved: async () =>
    useAppStore.getState().openFiles.some((file) => file.isDirty) ? new Map() : null,
  endSignIn: endTeamSignIn,
  leave: leaveToTeamSignIn
}

/** The app keeps this computer's own work and its other servers. */
const fromApp = (environmentId: string): Leaving => ({
  unsaved: async () => {
    assertTeamServerCanGo(environmentId)
    return unsavedWorkOn(environmentId)
  },
  endSignIn: () => endTeamServerSignIn(environmentId),
  leave: (discards) => forgetTeamServer(environmentId, discards)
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
    const { unsaved, endSignIn, leave } =
      target.kind === 'environment' ? fromApp(target.environmentId) : FROM_BROWSER
    const discards = await unsaved()
    if (
      discards &&
      !(await confirm({
        title: t('settings.teamAccount.logOut.unsaved', 'Log out without saving?'),
        description: t(
          'settings.teamAccount.logOut.unsavedDetail',
          'Some of your work here is not saved or not sent yet. Logging out discards it.'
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
    await leave(discards)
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
    }
    if (mounted.current) {
      setLoggingOut(false)
    }
  }

  return { logOut, loggingOut }
}
