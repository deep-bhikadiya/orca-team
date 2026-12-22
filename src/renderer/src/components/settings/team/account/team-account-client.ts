// Orca Team: a person's own account on a team server, over its RPC.
import { callRuntimeRpc } from '@/runtime/rpc/calls/runtime-rpc-call'
import type { RuntimeClientTarget } from '../../../../../../shared/remote-runtime/host-catalog/runtime-client-target'

const TIMEOUT = { timeoutMs: 20_000 }

export const changeTeamPassword = (
  target: RuntimeClientTarget,
  input: { currentPassword: string; newPassword: string }
): Promise<unknown> => callRuntimeRpc(target, 'team.account.changePassword', input, TIMEOUT)
