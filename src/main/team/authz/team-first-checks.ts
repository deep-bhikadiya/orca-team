// Orca Team: what a member may name is settled before Orca decides who answers a call. A page on somebody's own
// computer and a worker on a paired server answer for themselves, and the method's own code never runs then.
import type { RpcContext, RpcMethod, RpcStreamingMethod } from '../../runtime/rpc/core'

type Check = (params: unknown, context: RpcContext) => Promise<void>
const CHECK = Symbol('Orca Team: what a member may name')
type Checked = { readonly [CHECK]?: Check }

/** The call with a check that has to pass first, before those it already has. */
export function checkingFirst<M extends RpcMethod | RpcStreamingMethod>(
  method: M,
  check: Check
): M {
  const { [CHECK]: earlier }: Checked = method
  const settle: Check = async (params, context) => {
    await check(params, context)
    await earlier?.(params, context)
  }
  let settled: { params: unknown; result: Promise<void> } | undefined
  // A call is admitted anew each time, so asked twice about the same one it need not look twice.
  const checked: Check = (params, context) => {
    const known = settled?.params === params ? settled : undefined
    const { result } = known ?? (settled = { params, result: settle(params, context) })
    return result
  }
  const handler: RpcStreamingMethod['handler'] = async (params, context, emit) => {
    await checked(params, context)
    // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: a unary handler ignores the extra argument.
    return (method.handler as RpcStreamingMethod['handler'])(params, context, emit)
  }
  // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: only the handler is replaced, with one of the same signature.
  return { ...method, handler, [CHECK]: checked } as M
}

/** For the dispatcher, before anything can answer the call. */
export async function runTeamChecks(
  method: RpcMethod & Checked,
  params: unknown,
  context: RpcContext
): Promise<void> {
  await method[CHECK]?.(params, context)
}
