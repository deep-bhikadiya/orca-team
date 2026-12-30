import { useTranslate } from '@/i18n/use-translate'
import { preventOutsideDismissWhenDirty } from '@/lib/overlay-interaction/outside-dismiss-guard'
import { useAppStoreKey } from '@/store/use-app-store-keys'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle
} from '../../../ui/dialog'
import { RuntimeHostAccessForm } from '../../../runtime-access/RuntimeHostAccessForm'
import type { RuntimeHostAccessFailure } from '../../../runtime-access/RuntimeHostAccessFailureAlert'

type RuntimeAddServerDialogProps = {
  open: boolean
  /** orca-team: the last link that was opened outside Orca and filled in this form. */
  openedLink?: string | null
  name: string
  accessLink: string
  busy: boolean
  failure: RuntimeHostAccessFailure | null
  onNameChange: (value: string) => void
  onAccessLinkChange: (value: string) => void
  onClose: () => void
  onCloseAutoFocus: (event: Event) => void
  onSubmit: (allowLoopback: boolean) => void
}

export function RuntimeAddServerDialog({
  open,
  openedLink = null,
  name,
  accessLink,
  busy,
  failure,
  onNameChange,
  onAccessLinkChange,
  onClose,
  onCloseAutoFocus,
  onSubmit
}: RuntimeAddServerDialogProps): React.JSX.Element {
  const t = useTranslate()
  const takenNames = useAppStoreKey('runtimeEnvironments')
  const openedFromLink = openedLink !== null && accessLink === openedLink
  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!next) {
          onClose()
        }
      }}
    >
      <DialogContent
        scrollable
        onCloseAutoFocus={onCloseAutoFocus}
        onInteractOutside={preventOutsideDismissWhenDirty(
          () => name.trim() !== '' || accessLink.trim() !== ''
        )}
      >
        <DialogHeader>
          <DialogTitle>
            {t('auto.components.settings.serverList.addTitle', 'Add server')}
          </DialogTitle>
          <DialogDescription>
            {openedFromLink
              ? t(
                  'settings.team.pairingLink.description',
                  'A link opened this form. Add the server only if you know its address.'
                )
              : t(
                  'auto.components.settings.serverList.addDescriptionShort',
                  'Paste the access link from Share this computer on the other machine.'
                )}
          </DialogDescription>
        </DialogHeader>
        <RuntimeHostAccessForm
          // Another link starts a new form: the tunnel box ticked for the last server doesn't count for it.
          key={openedLink}
          openedFromLink={openedFromLink}
          name={name}
          takenNames={takenNames}
          accessLink={accessLink}
          busy={busy}
          failure={failure}
          onNameChange={onNameChange}
          onAccessLinkChange={onAccessLinkChange}
          onCancel={onClose}
          onSubmit={onSubmit}
        />
      </DialogContent>
    </Dialog>
  )
}
