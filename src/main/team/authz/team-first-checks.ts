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
  // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: it only adds a field that may be missing.
  const { [CHECK]: earlier } = method as M & Checked
  const checkAll: Check = async (params, context) => {
    await check(params, context)
    await earlier?.(params, context)
  }
  // Checked here as well, because not every call comes through the dispatcher and access can end at any moment.
  const handler: RpcStreamingMethod['handler'] = async (params, context, emit) => {
    await check(params, context)
    // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: a unary handler ignores the extra argument.
    return (method.handler as RpcStreamingMethod['handler'])(params, context, emit)
  }
  // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: only the handler is replaced, with one of the same signature.
  return { ...method, handler, [CHECK]: checkAll } as M
}

/** For the dispatcher, before anything can answer the call. */
export async function runTeamChecks(
  method: RpcMethod & Checked,
  params: unknown,
  context: RpcContext
): Promise<void> {
  await method[CHECK]?.(params, context)
}

type Run = (params: unknown) => Promise<unknown>

/** The call with another answer, which `run` can still get from the call itself. None of these stream. */
export function withAnswer<M extends RpcMethod | RpcStreamingMethod>(
  method: M,
  answer: (run: Run, params: unknown, context: RpcContext) => Promise<unknown>
): M {
  const handler: RpcMethod['handler'] = (params, context) =>
    answer(
      // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: callers pass methods that answer once.
      async (asked) => (method as RpcMethod).handler(asked, context),
      params,
      context
    )
  // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: only the handler is replaced, with one of the same signature.
  return { ...method, handler } as M
}
