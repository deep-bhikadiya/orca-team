import React, { useState } from 'react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { useTranslate } from '@/i18n/use-translate'
import { extractIpcErrorMessage } from '@/runtime/errors/ipc-error'

/** Stops a clone on a server; the dialog leaves the cloning state once the server has. */
export function CancelCloneButton({
  onCancel
}: {
  onCancel: () => Promise<void>
}): React.JSX.Element {
  const t = useTranslate()
  const [stopping, setStopping] = useState(false)
  const cancel = async (): Promise<void> => {
    setStopping(true)
    try {
      await onCancel()
    } catch (error) {
      toast.error(extractIpcErrorMessage(error, String(error)))
    } finally {
      setStopping(false)
    }
  }
  return (
    <Button variant="outline" className="w-full" disabled={stopping} onClick={() => void cancel()}>
      {stopping
        ? t('components.sidebar.cloneStep.cancelling', 'Cancelling...')
        : t('components.sidebar.cloneStep.cancel', 'Cancel clone')}
    </Button>
  )
}
