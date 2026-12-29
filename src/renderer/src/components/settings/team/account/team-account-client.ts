// Orca Team: a person's own account on a team server, over its RPC.
import { callRuntimeRpc } from '@/runtime/rpc/calls/runtime-rpc-call'
import type { RuntimeClientTarget } from '../../../../../../shared/remote-runtime/host-catalog/runtime-client-target'

const TIMEOUT = { timeoutMs: 20_000 }

export const changeTeamPassword = (
  target: RuntimeClientTarget,
  input: { currentPassword: string; newPassword: string }
): Promise<unknown> => callRuntimeRpc(target, 'team.account.changePassword', input, TIMEOUT)

export type TeamGithubStatus = { connected: boolean; login: string | null }

export const readTeamGithub = (target: RuntimeClientTarget): Promise<TeamGithubStatus> =>
  callRuntimeRpc<TeamGithubStatus>(target, 'team.github.status', undefined, {
    ...TIMEOUT,
    background: true
  })

export const connectTeamGithub = (
  target: RuntimeClientTarget,
  token: string
): Promise<TeamGithubStatus> =>
  callRuntimeRpc<TeamGithubStatus>(target, 'team.github.connect', { token }, TIMEOUT)

export const disconnectTeamGithub = (target: RuntimeClientTarget): Promise<unknown> =>
  callRuntimeRpc(target, 'team.github.disconnect', undefined, TIMEOUT)
