// Orca Team: what every team page shares: who is asking, saving a change, and asking first.
import { useCallback, useState, type ReactNode } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { TransientToast, useTransientToast } from '../components/feedback/TransientToast'
import { ConfirmModal } from '../components/sheets/ConfirmModal'
import { useMobileTranslation } from '../i18n/use-mobile-translation'
import { triggerError } from '../platform/haptics/haptics'
import { hostScopeKey } from '../query/host-query-key'
import type { RpcClient } from '../transport/rpc/rpc-client-contract'
import { hostRpcErrorText } from '../transport/rpc/rpc-refusal-message'
import type { PhoneTeamMe } from './team-operations'
import type { TeamServer } from './use-team'

export type TeamConfirm = {
  title: string
  message: string
  confirmLabel: string
  destructive?: boolean
  onConfirm: () => void
}

type Save = (work: (client: RpcClient) => Promise<unknown>) => Promise<string | null>

export type TeamPage = {
  server: TeamServer
  me: PhoneTeamMe
  /** Off while the server can't be reached or another change is being saved. */
  canSave: boolean
  /** Makes a change on the server; answers null when it is done, else what went wrong. */
  save: Save
  /** The same, telling what went wrong in a toast. True when it is done. */
  change: (work: (client: RpcClient) => Promise<unknown>) => Promise<boolean>
  ask: (confirm: TeamConfirm) => void
  toast: (message: string) => void
}

/** Never sent again after a lost connection: an invite or a password must not change twice. */
export const TEAM_WRITE = { failWhenDisconnected: true } as const

export function useTeamPage(
  server: TeamServer,
  online: boolean
): { page: Omit<TeamPage, 'me'>; overlays: ReactNode } {
  const t = useMobileTranslation()
  const insets = useSafeAreaInsets()
  const queryClient = useQueryClient()
  const { message, showToast } = useTransientToast()
  const [confirm, setConfirm] = useState<TeamConfirm | null>(null)
  const [saving, setSaving] = useState(false)
  const { client, hostId } = server

  const save = useCallback<Save>(
    async (work) => {
      if (!client) {
        return t('common.waitingForHost', 'Waiting for host…')
      }
      setSaving(true)
      try {
        await work(client)
        return null
      } catch (error) {
        triggerError()
        return hostRpcErrorText(error, t)
      } finally {
        setSaving(false)
        // Read back rather than assumed: another admin may have changed the same thing.
        void queryClient.invalidateQueries({
          queryKey: hostScopeKey(hostId),
          predicate: ({ queryKey }) => String(queryKey[2]).startsWith('team.')
        })
      }
    },
    [client, hostId, queryClient, t]
  )
  const change = useCallback<TeamPage['change']>(
    async (work) => {
      const failure = await save(work)
      if (failure !== null) {
        showToast(failure)
      }
      return failure === null
    },
    [save, showToast]
  )
  return {
    page: {
      server,
      canSave: online && !saving,
      save,
      change,
      ask: setConfirm,
      toast: showToast
    },
    overlays: (
      <>
        <TransientToast message={message} bottomInset={insets.bottom} />
        <ConfirmModal
          visible={confirm !== null}
          title={confirm?.title ?? ''}
          message={confirm?.message}
          confirmLabel={confirm?.confirmLabel}
          destructive={confirm?.destructive}
          onCancel={() => setConfirm(null)}
          onConfirm={() => {
            setConfirm(null)
            confirm?.onConfirm()
          }}
        />
      </>
    )
  }
}
