// Orca Team: anyone can make a link that signs in to their own account on a server that others use too. So
// before Orca saves a link that was opened outside it, it says whose account that is and asks.
import { useState } from 'react'
import {
  ConfirmationDialogSurface,
  type ConfirmationDialogRequest
} from '@/components/dismiss/confirmation/ConfirmationDialogSurface'
import { useTranslate } from '@/i18n/use-translate'
import type { RuntimeHostAccessFailure } from '../../../runtime-access/RuntimeHostAccessFailureAlert'

export function useLinkAccountQuestion(
  showFailure: (failure: RuntimeHostAccessFailure | null) => void
): {
  /** True until the link was added or turned down. */
  asking: boolean
  addOpenedLink: (link: string, add: () => Promise<void>) => void
  question: React.JSX.Element
} {
  const t = useTranslate()
  const [asking, setAsking] = useState(false)
  const [request, setRequest] = useState<ConfirmationDialogRequest | null>(null)

  const isTheirs = (email: string): Promise<boolean> =>
    new Promise((resolve) =>
      setRequest({
        id: 0,
        resolve,
        options: {
          surface: 'security',
          // Only the email: people choose the name on their account themselves.
          title: t('settings.team.pairingLink.accountTitle', 'Sign in as {{email}}?', { email }),
          description: t(
            'settings.team.pairingLink.accountDescription',
            "The link you opened is for this account. Cancel if it isn't yours. The person it belongs to could see what you do on this server."
          ),
          confirmLabel: t('settings.team.pairingLink.signIn', 'Sign in')
        }
      })
    )

  const ask = async (link: string, add: () => Promise<void>): Promise<void> => {
    const account = await window.api.runtimeEnvironments.linkAccount?.(link)
    if (account?.ok === false) {
      showFailure(account)
    } else if (account && (account.email === null || (await isTheirs(account.email)))) {
      await add()
    }
  }

  return {
    asking,
    addOpenedLink: (link, add) => {
      setAsking(true)
      showFailure(null)
      void ask(link, add).finally(() => setAsking(false))
    },
    question: (
      <ConfirmationDialogSurface
        activeRequest={request}
        onSettle={(settled, confirmed) => {
          setRequest(null)
          settled.resolve(confirmed)
        }}
      />
    )
  }
}
