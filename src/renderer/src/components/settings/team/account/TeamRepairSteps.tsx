import React, { useState } from 'react'
import { ExternalLink } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { useTranslate } from '@/i18n/use-translate'
import { readRuntimeHostStatusEntry } from '@/store/slices/runtime-status/views/runtime-status-owner'
import { useAppStore } from '@/store/index'
import { teamRefusal, teamSignInPage } from './team-server-sign-in'

/** What Re-pair says for a team server: a member can't share that computer or run `orca pair` on it.
 *  Null for any other server. */
export function useTeamRepairSteps(
  environmentId: string,
  name: string
): { description: string; signInPage: React.ReactNode; codeHelp: string } | null {
  const t = useTranslate()
  // Read once: a server that lets the person in again would change the text while the dialog closes.
  const [server] = useState(() => {
    const given = readRuntimeHostStatusEntry(environmentId)?.snapshot?.teamAccessEnded
    const saved = useAppStore
      .getState()
      .runtimeEnvironments.find((environment) => environment.id === environmentId)
    return teamRefusal(environmentId, given) && { page: saved ? teamSignInPage(saved) : null }
  })
  if (!server) {
    return null
  }
  const { page } = server
  return {
    description: t(
      'settings.teamAccount.repair.steps',
      "{{name}} no longer accepts this computer. Open its sign-in page, sign in and copy the code, then paste it here. If you can't sign in, ask a team admin.",
      { name }
    ),
    signInPage: page ? (
      <Button
        type="button"
        variant="outline"
        size="sm"
        onClick={() => void window.api.shell.openUrl(page)}
      >
        <ExternalLink />
        {t('settings.teamAccount.repair.openPage', 'Open sign-in page')}
      </Button>
    ) : null,
    codeHelp: t('settings.teamAccount.repair.codeHelp', 'The code works once, for 10 minutes.')
  }
}
