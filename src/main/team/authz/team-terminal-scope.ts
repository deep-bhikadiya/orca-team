// Orca Team: a member's live terminals. `terminal.multiplex` names its terminals inside stream frames, so the
// check on a call's own `terminal` param doesn't cover them, and a phone types into the stream it watches.
import type { RpcContext, RpcStreamingMethod } from '../../runtime/rpc/core'
import {
  TerminalStreamOpcode,
  decodeTerminalStreamJson,
  encodeTerminalStreamFrame,
  encodeTerminalStreamJson,
  encodeTerminalStreamText,
  type TerminalStreamFrame
} from '../../../shared/terminal/stream/terminal-stream-protocol'
import { TEAM_OTHERS_SESSION } from '../../../shared/team/team-records'

type Row = Record<string, unknown>
const isRow = (value: unknown): value is Row => typeof value === 'object' && value !== null
const text = (value: unknown): string | undefined => (typeof value === 'string' ? value : undefined)

export type TerminalReach = {
  /** Theirs, granted view or control, or null. */
  terminal: (handle: string | undefined) => 'owner' | 'view' | 'control' | null
  /** Someone else is known to have started it, and this person may not control it. */
  isAnothers: (handle: string) => boolean
}

type RegisterStream = NonNullable<RpcContext['registerBinaryStreamHandler']>

/** What someone who only watches may send: how output reaches them, never input or the terminal's size. */
const WATCHING: ReadonlySet<TerminalStreamOpcode> = new Set([
  TerminalStreamOpcode.Unsubscribe,
  TerminalStreamOpcode.Ack,
  TerminalStreamOpcode.SnapshotRequest,
  TerminalStreamOpcode.SetOutputPaused,
  TerminalStreamOpcode.SetOutputCadence
])

/** Subscribing with a viewport, or as a phone, resizes the terminal for whoever is working in it. */
function watchOnly(request: Row): Row {
  const { viewport: _viewport, client, ...rest } = request
  return { ...rest, ...(isRow(client) ? { client: { ...client, type: 'desktop' } } : {}) }
}

type SendBytes = (bytes: Uint8Array<ArrayBufferLike>) => unknown

/** Hands on what the person may send. Read on every frame: an admin can lower the access of an open stream. */
function handOn(
  frame: TerminalStreamFrame,
  access: ReturnType<TerminalReach['terminal']>,
  handler: (frame: TerminalStreamFrame) => void,
  send: SendBytes
): void {
  if (access === 'owner' || access === 'control' || WATCHING.has(frame.opcode)) {
    handler(frame)
  } else if (frame.opcode === TerminalStreamOpcode.Input && frame.seq > 0) {
    // Counted as handled, or the app would keep the keystrokes and send them again.
    send(
      encodeTerminalStreamFrame({
        opcode: TerminalStreamOpcode.InputAck,
        streamId: frame.streamId,
        seq: frame.seq,
        payload: new Uint8Array()
      })
    )
  }
}

export function scopedStreamRegistration(
  register: RegisterStream,
  reach: TerminalReach,
  send: SendBytes,
  emit: (event: unknown) => void
): RegisterStream {
  const handles = new Map<number, string>()
  const subscribe = (frame: TerminalStreamFrame): TerminalStreamFrame | null => {
    const request = decodeTerminalStreamJson<unknown>(frame.payload)
    if (!isRow(request) || typeof request.streamId !== 'number') {
      return null
    }
    const { streamId } = request
    const handle = text(request.terminal)
    const access = reach.terminal(handle)
    if (!handle || access === null) {
      const payload = encodeTerminalStreamText(TEAM_OTHERS_SESSION)
      send(
        encodeTerminalStreamFrame({ opcode: TerminalStreamOpcode.Error, streamId, seq: 0, payload })
      )
      // No `end`: the app would subscribe again at once, for ever. It does when new access reconnects it.
      emit({ type: 'error', streamId, message: TEAM_OTHERS_SESSION })
      return null
    }
    handles.set(streamId, handle)
    return access === 'view'
      ? { ...frame, payload: encodeTerminalStreamJson(watchOnly(request)) }
      : frame
  }
  return (streamId, handler) =>
    register(streamId, (frame) => {
      if (frame.opcode === TerminalStreamOpcode.Subscribe) {
        const admitted = subscribe(frame)
        if (admitted) {
          handler(admitted)
        }
        return
      }
      handOn(frame, reach.terminal(handles.get(streamId)), handler, send)
    })
}

/** One terminal's stream, which phones use. The call itself was checked: this is about watching it only. */
function withOneTerminal(method: RpcStreamingMethod, reach: TerminalReach): RpcStreamingMethod {
  return {
    ...method,
    handler: (params, context, emit) => {
      const handle = isRow(params) ? text(params.terminal) : undefined
      const { registerBinaryStreamHandler: register, sendBinary } = context
      return method.handler(
        isRow(params) && reach.terminal(handle) === 'view' ? watchOnly(params) : params,
        register && sendBinary
          ? {
              ...context,
              registerBinaryStreamHandler: (streamId, handler) =>
                register(streamId, (frame) =>
                  handOn(frame, reach.terminal(handle), handler, sendBinary)
                )
            }
          : context,
        emit
      )
    }
  }
}

/** A stream of terminals as a restricted member runs it; any other stream as it is. */
export function withTeamTerminalStreams(
  method: RpcStreamingMethod,
  reach: TerminalReach
): RpcStreamingMethod {
  if (method.name === 'terminal.subscribe') {
    return withOneTerminal(method, reach)
  }
  if (method.name !== 'terminal.multiplex') {
    return method
  }
  return {
    ...method,
    handler: (params, context, emit) => {
      const { registerBinaryStreamHandler: register, sendBinary } = context
      return method.handler(
        params,
        register && sendBinary
          ? {
              ...context,
              registerBinaryStreamHandler: scopedStreamRegistration(
                register,
                reach,
                sendBinary,
                emit
              )
            }
          : context,
        emit
      )
    }
  }
}
