import type {
  RemotePairingFailure,
  RemotePairingFailureKind
} from '../../../../shared/remote-runtime/pairing/remote-pairing-verification'
import { edgeAccessRefusalIn } from '../../../../shared/team/edge-access-refusal'
import { translate } from '@/i18n/i18n'
import { useTranslate, type Translate } from '@/i18n/use-translate'
import { translateRemotePairingFailureDescription } from '@/lib/remote-pairing/remote-pairing-copy'
import { remoteServerPairingFailureMessage } from '@/lib/remote-pairing/remote-server-pairing-error-copy'
import { EdgeAccessRefusalNotice } from '../settings/team/edge-access/EdgeAccessRefusalNotice'

export type RuntimeHostAccessFailure = Omit<RemotePairingFailure, 'ok'>

function failureTitle(kind: RemotePairingFailureKind, t: Translate = translate): string {
  switch (kind) {
    case 'host-identity-mismatch':
      return t(
        'auto.components.settings.RuntimeHostAccessForm.identityMismatch',
        'The reached Orca host does not match this access link'
      )
    case 'access-link-invalid':
      return t(
        'auto.components.settings.RuntimeHostAccessForm.invalidLink',
        'This access link is no longer valid'
      )
    case 'protocol-incompatible':
      return t(
        'auto.components.settings.RuntimeHostAccessForm.incompatible',
        'Orca versions are not compatible'
      )
    case 'connection-interrupted':
      return t(
        'auto.components.settings.RuntimeHostAccessForm.interrupted',
        'Connection interrupted'
      )
    case 'environment-save-failed':
      return t(
        'auto.components.settings.RuntimeHostAccessForm.saveFailed',
        'Could not save the host'
      )
    case 'different-server':
      return t(
        'auto.components.settings.RuntimeHostAccessForm.differentServer',
        'This link is for a different server'
      )
    case 'host-unreachable':
      return t('auto.components.settings.RuntimeHostAccessForm.unavailable', 'Host unavailable')
  }
}

export function RuntimeHostAccessFailureAlert({
  id,
  failure,
  endpoint,
  dialed = null,
  onEdgeAccessChanged
}: {
  id: string
  failure: RuntimeHostAccessFailure
  endpoint: string | null
  /** The link's full address, which a Cloudflare Access token is saved for. */
  dialed?: string | null
  onEdgeAccessChanged?: () => void
}): React.JSX.Element {
  const t = useTranslate()
  if (edgeAccessRefusalIn(failure.message)) {
    return (
      <div
        id={id}
        role="alert"
        className="rounded-md border border-destructive/50 p-3 wrap-anywhere"
      >
        <EdgeAccessRefusalNotice
          message={failure.message}
          endpoint={onEdgeAccessChanged ? dialed : null}
          onChanged={() => onEdgeAccessChanged?.()}
        />
      </div>
    )
  }
  return (
    <div
      id={id}
      role="alert"
      className="space-y-1 rounded-md border border-destructive/50 p-3 wrap-anywhere"
    >
      <div className="text-sm font-medium text-destructive">{failureTitle(failure.kind, t)}</div>
      <p className="text-xs text-muted-foreground">
        {failure.kind === 'environment-save-failed'
          ? remoteServerPairingFailureMessage(failure)
          : translateRemotePairingFailureDescription(failure.kind, endpoint, t)}
      </p>
    </div>
  )
}
