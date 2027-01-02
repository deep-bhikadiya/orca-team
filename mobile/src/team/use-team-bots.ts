// Orca Team: who this phone's owner is on the server that a list of bots is from.
import { useCallback, useMemo, useSyncExternalStore } from 'react'
import { subscribeToNothing } from '../../../src/shared/collections/subscribe-to-nothing'
import {
  LOCAL_EXECUTION_HOST_ID,
  normalizeExecutionHostId
} from '../../../src/shared/execution-host/execution-host'
import { executionHostOfBotsKey, pairedHostIdOfBotsKey } from '../bots/core/host-bots-read'
import { useMobileTranslation } from '../i18n/use-mobile-translation'
import { useRpcClientContext } from '../transport/connection/client-context'
import type { RpcClient } from '../transport/rpc/rpc-client-contract'
import { RpcRefusedError } from '../transport/rpc/rpc-refused-error'
import { scopeRpcClientToExecutionHost } from '../worktree/execution-hosts/execution-host-scoped-rpc-client'
import { useTeamMe, type TeamServer } from './use-team'

/** `hostKey` is a `hostBotsKey`; `client` is that server's own. */
const teamServerOfBots = (hostKey: string, client: RpcClient | null): TeamServer => ({
  hostId: pairedHostIdOfBotsKey(hostKey) ?? hostKey,
  client,
  exec: normalizeExecutionHostId(executionHostOfBotsKey(hostKey)) ?? LOCAL_EXECUTION_HOST_ID
})

/** The same for a row, which has no client: it uses the phone's open connection and never makes one. */
export function useTeamServerOfRow(hostKey: string): TeamServer {
  const clients = useRpcClientContext()
  const { hostId, exec = LOCAL_EXECUTION_HOST_ID } = useMemo(
    () => teamServerOfBots(hostKey, null),
    [hostKey]
  )
  const subscribe = useCallback(
    (notify: () => void) =>
      hostId ? clients.subscribeHostState(hostId, notify) : subscribeToNothing(),
    [clients, hostId]
  )
  const read = useCallback(() => clients.getExistingClient(hostId), [clients, hostId])
  const paired = useSyncExternalStore(subscribe, read, read)
  return useMemo(
    () => ({
      hostId,
      exec,
      client:
        paired && exec !== LOCAL_EXECUTION_HOST_ID
          ? scopeRpcClientToExecutionHost(paired, exec)
          : paired
    }),
    [hostId, exec, paired]
  )
}

/** Why a member can't change what every bot on the server shares; null for everyone else, and without a team. */
export function useTeamBotAdminsOnly(
  hostKey: string | null | undefined,
  client: RpcClient | null
): string | null {
  const t = useMobileTranslation()
  const me = useTeamMe(teamServerOfBots(hostKey ?? '', client), Boolean(hostKey && client)).data
  return me?.user.role === 'member'
    ? t('components.settings.team.adminsOnly', 'Only team admins can change this.')
    : null
}

/** The team server says in its own sentence what a member may not do. Other servers refuse with this code too. */
export const isTeamRefusal = (error: unknown): boolean =>
  error instanceof RpcRefusedError && error.code === 'forbidden'
