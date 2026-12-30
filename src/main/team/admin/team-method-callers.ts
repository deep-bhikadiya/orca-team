// Orca Team: who besides the owner and paired computers may call the team's own methods. Its phone pages reach
// theirs, and nobody an agent is shared with reaches any: they are not on the team. The team's own rules on who
// may do what still apply.
import type { ZodType } from 'zod'
import type { RpcMethodCallers } from '../../runtime/rpc/callers/rpc-method-callers'
import type { RpcTypedMethod, RpcTypedStreamingMethod } from '../../runtime/rpc/core'
import { MOBILE_TEAM_RPC_METHODS } from '../../runtime/rpc/server/runtime-rpc-mobile-team-methods'

const PHONE_METHODS: ReadonlySet<string> = new Set(MOBILE_TEAM_RPC_METHODS)

const callersOf = (method: string): RpcMethodCallers => ({
  phone: PHONE_METHODS.has(method) ? 'execution-host' : 'refused',
  teammate: 'refused'
})

export function defineTeamMethod<TName extends string, TSchema extends ZodType | null, TResult>(
  spec: Omit<RpcTypedMethod<TName, TSchema, TResult>, 'callers'>
): RpcTypedMethod<TName, TSchema, TResult> {
  return { ...spec, callers: callersOf(spec.name) }
}

export function defineTeamStreamingMethod<TName extends string, TSchema extends ZodType | null>(
  spec: Omit<RpcTypedStreamingMethod<TName, TSchema>, 'stream' | 'callers'>
): RpcTypedStreamingMethod<TName, TSchema> {
  return { ...spec, callers: callersOf(spec.name), stream: true }
}
