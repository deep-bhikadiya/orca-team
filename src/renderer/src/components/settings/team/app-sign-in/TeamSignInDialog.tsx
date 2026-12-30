import React, { useState } from 'react'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle
} from '@/components/ui/dialog'
import { useTranslate } from '@/i18n/use-translate'
import { RuntimeRepairDialog } from '../../../runtime-access/RuntimeRepairDialog'
import { closeTeamSignIn, type TeamSignInServer } from './team-sign-in-request'
import { TeamSignInForm } from './TeamSignInForm'

/** Signs in to a team server, or to `server` again. */
export function TeamSignInDialog({ server }: { server?: TeamSignInServer }): React.JSX.Element {
  return server ? (
    <RuntimeRepairDialog
      open
      onOpenChange={(open) => !open && closeTeamSignIn()}
      environmentId={server.id}
      name={server.name}
    />
  ) : (
    <NewSignInDialog />
  )
}

function NewSignInDialog(): React.JSX.Element {
  const t = useTranslate()
  const [busy, setBusy] = useState(false)
  return (
    <Dialog open onOpenChange={(open) => !open && !busy && closeTeamSignIn()}>
      <DialogContent className="sm:max-w-[440px]">
        <DialogHeader>
          <DialogTitle>
            {t('settings.teamAccount.signIn.title', 'Sign in to your team server')}
          </DialogTitle>
          <DialogDescription>
            {t(
              'settings.teamAccount.signIn.description',
              'Your projects, terminals and agents run on the server, so they are the same on every computer you use.'
            )}
          </DialogDescription>
        </DialogHeader>
        <TeamSignInForm
          onBusyChange={setBusy}
          onSignedIn={closeTeamSignIn}
          actions={(submit, sending) => (
            <DialogFooter>
              <Button
                type="button"
                variant="ghost"
                size="sm"
                disabled={sending}
                onClick={closeTeamSignIn}
              >
                {t('settings.team.cancel', 'Cancel')}
              </Button>
              {submit}
            </DialogFooter>
          )}
        />
      </DialogContent>
    </Dialog>
  )
}
