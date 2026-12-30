import { useState } from 'react'
import { toast } from 'sonner'
import { useConfirmationDialog } from '@/lib/confirmation/confirmation-dialog-context'
import type { RuntimeHostAccessFailure } from '@/components/runtime-access/RuntimeHostAccessFailureAlert'
import { useMountedRef } from '@/hooks/useMountedRef'
import { useTranslate } from '@/i18n/use-translate'
import { readIpcErrorDetail } from '@/runtime/errors/ipc-error'
import type { TeamAppSignInRequest } from '#shared/team/app-sign-in/team-app-sign-in'
import { unsavedWorkOn } from './team-server-leftovers'
import type { TeamSignInServer } from './team-sign-in-request'
import { teamSignInProblem, type TeamSignInProblem } from './team-sign-in-problem'
import { adoptTeamServer, forgetTeamServer, knownPeopleByServer } from './team-sign-in-session'

export type TeamSignInOutcome =
  | ({ kind: 'problem' } & TeamSignInProblem)
  | { kind: 'edge-access'; endpoint: string; message: string }
  | { kind: 'connection'; failure: RuntimeHostAccessFailure }

type Entered = Pick<TeamAppSignInRequest, 'address' | 'email' | 'password' | 'displayName'>

export function useTeamAppSignIn({
  server,
  onSignedIn,
  onAccountCreated,
  onBusyChange
}: {
  server: TeamSignInServer | undefined
  onSignedIn: () => void
  /** The invite is used up, but the app isn't connected yet: the next try is a plain sign-in. */
  onAccountCreated: () => void
  /** While it is true, closing the form would hide how the sign-in ends. */
  onBusyChange: ((busy: boolean) => void) | undefined
}): {
  busy: boolean
  outcome: TeamSignInOutcome | null
  clearOutcome: () => void
  signIn: (entered: Entered) => Promise<void>
} {
  const t = useTranslate()
  const confirm = useConfirmationDialog()
  const mounted = useMountedRef()
  const [busy, setBusy] = useState(false)
  const [outcome, setOutcome] = useState<TeamSignInOutcome | null>(null)

  const attempt = async (
    entered: Entered,
    environmentId: string | undefined
  ): Promise<TeamSignInOutcome | null> => {
    const result = await window.api.runtimeEnvironments.teamSignIn?.({
      ...entered,
      environmentId,
      knownPeople: knownPeopleByServer()
    })
    if (!result) {
      return null
    }
    if (result.ok) {
      const opensThere = await adoptTeamServer(result, environmentId === undefined)
      toast.success(
        t('settings.teamAccount.signIn.done', 'Signed in to {{server}} as {{name}}', {
          server: result.environment.name,
          name: result.displayName
        }),
        opensThere
          ? {
              description: t(
                'settings.teamAccount.signIn.newProjectsThere',
                'New projects open there now. You can change that under Settings → Remote hosts.'
              )
            }
          : undefined
      )
      onSignedIn()
      return null
    }
    if ('accountCreated' in result && result.accountCreated) {
      onAccountCreated()
    }
    if (result.problem === 'edge-access') {
      return { kind: 'edge-access', endpoint: result.endpoint, message: result.message }
    }
    if (result.problem === 'connection') {
      return { kind: 'connection', failure: result.failure }
    }
    if (result.problem !== 'other-person') {
      return { kind: 'problem', ...teamSignInProblem(result, t) }
    }
    const discards = await unsavedWorkOn(result.environmentId)
    const replace = await confirm({
      title: t('settings.teamAccount.signIn.otherPerson', 'Sign in as someone else?'),
      description: discards
        ? t(
            'settings.teamAccount.signIn.otherPersonUnsaved',
            'Another person used {{server}} on this computer. Orca first removes what they had open here. Some of it is not saved or not sent yet, and is lost.',
            { server: result.name }
          )
        : t(
            'settings.teamAccount.signIn.otherPersonDetail',
            'Another person used {{server}} on this computer. Orca first removes what they had open here. Nothing changes on the server.',
            { server: result.name }
          ),
      confirmLabel: t('settings.teamAccount.signIn.replacePerson', 'Remove and sign in')
    })
    if (!replace) {
      return null
    }
    await forgetTeamServer(result.environmentId, discards)
    const { displayName, ...again } = entered
    return attempt(result.accountCreated ? again : { ...again, displayName }, undefined)
  }

  const signIn = async (entered: Entered): Promise<void> => {
    const show = (now: boolean): void => {
      setBusy(now)
      onBusyChange?.(now)
    }
    show(true)
    setOutcome(null)
    let next: TeamSignInOutcome | null
    try {
      next = await attempt(entered, server?.id)
    } catch (error) {
      next = { kind: 'problem', field: null, text: readIpcErrorDetail(error) ?? String(error) }
    }
    if (mounted.current) {
      setOutcome(next)
      show(false)
    }
  }

  return { busy, outcome, clearOutcome: () => setOutcome(null), signIn }
}
