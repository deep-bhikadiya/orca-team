// Orca Team: a member's live terminals. `terminal.multiplex` names its terminals inside stream frames and
// tab commands name panes, so neither is covered by the check on a call's own `terminal` param.
import type { RpcContext, RpcStreamingMethod } from '../../runtime/rpc/core'
import type { OrcaRuntimeService } from '../../runtime/orca-runtime'
import {
  TerminalStreamOpcode,
  decodeTerminalStreamJson,
  encodeTerminalStreamFrame,
  encodeTerminalStreamJson,
  encodeTerminalStreamText,
  type TerminalStreamFrame
} from '../../../shared/terminal/stream/terminal-stream-protocol'
import { TEAM_OTHERS_SESSION } from '../../../shared/team/team-records'
import { projectOfWorktree } from './team-project-ids'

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

export function scopedStreamRegistration(
  register: RegisterStream,
  reach: TerminalReach,
  send: (bytes: Uint8Array<ArrayBufferLike>) => unknown,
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
      // Read on every frame: an admin can lower the access while the stream is open.
      const access = reach.terminal(handles.get(streamId))
      if (access === 'owner' || access === 'control' || WATCHING.has(frame.opcode)) {
        handler(frame)
      } else if (frame.opcode === TerminalStreamOpcode.Input && frame.seq > 0) {
        // Counted as handled, or the app would keep the keystrokes and send them again.
        send(
          encodeTerminalStreamFrame({
            opcode: TerminalStreamOpcode.InputAck,
            streamId,
            seq: frame.seq,
            payload: new Uint8Array()
          })
        )
      }
    })
}

/** `terminal.multiplex` as a restricted member runs it; any other stream as it is. */
export function withTeamTerminalStreams(
  method: RpcStreamingMethod,
  reach: TerminalReach
): RpcStreamingMethod {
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

type NamedTerminals = {
  tabs: string[]
  panes: string[]
  /** Everything in these workspaces, or in this whole project. */
  worktrees?: string[]
  project?: string
}

const CLOSES_WORKSPACE: ReadonlySet<string> = new Set([
  'terminal.stop',
  'terminal.stopExact',
  'terminal.closeAll',
  'terminal.sleep',
  'worktree.sleep'
])
const CLOSES_TAB: ReadonlySet<string> = new Set([
  'session.tabs.close',
  'session.tabs.closeLifecycle'
])
const ENDS_PANE: ReadonlySet<string> = new Set(['closeTabs', 'closePane', 'restartPane', 'sleep'])

/** The sessions a call would end without naming a terminal; null when it ends none that way. */
export function terminalsEndedBy(method: string, params: unknown): NamedTerminals | null {
  if (!isRow(params)) {
    return null
  }
  const worktree = text(params.worktree)
  if (CLOSES_WORKSPACE.has(method)) {
    return { tabs: [], panes: [], worktrees: worktree ? [worktree] : [] }
  }
  if (method === 'worktree.rm') {
    // The worktrees inside this one, named by their folder, go with it.
    const inside = Array.isArray(params.approvedNestedWorktrees)
      ? params.approvedNestedWorktrees.flatMap((nested) => (isRow(nested) ? nested.path : []))
      : []
    const project = projectOfWorktree(worktree)
    const nested = inside.map((path) => `id:${project}::${String(path)}`)
    return { tabs: [], panes: [], worktrees: worktree ? [worktree, ...nested] : [] }
  }
  if (method === 'folderWorkspace.delete') {
    return { tabs: [], panes: [], project: `folder:${text(params.folderWorkspaceId)}` }
  }
  if (method === 'repo.rm') {
    return { tabs: [], panes: [], project: text(params.repo)?.replace(/^id:/, '') }
  }
  if (CLOSES_TAB.has(method)) {
    return { tabs: [text(params.tabId) ?? ''], panes: [] }
  }
  const command = method === 'layout.apply' && isRow(params.command) ? params.command : null
  // Also when it only records how a pane resumes: that says what runs there, as whoever has the pane.
  if (!command || !ENDS_PANE.has(String(command.type))) {
    return null
  }
  const list = (value: unknown): string[] => (Array.isArray(value) ? value.map(String) : [])
  const [tabId, leafId, paneKey] = [
    text(command.tabId),
    text(command.leafId),
    text(command.paneKey)
  ]
  const panes = [
    ...list(command.paneKeys),
    ...(paneKey ? [paneKey] : []),
    ...(tabId && leafId ? [`${tabId}:${leafId}`] : [])
  ]
  return {
    panes,
    tabs: panes.length > 0 ? [] : [...list(command.tabIds), ...(tabId ? [tabId] : [])]
  }
}

const MAX_TERMINALS = 10_000

export async function endsAnothersSession(
  named: NamedTerminals,
  runtime: OrcaRuntimeService,
  reach: Pick<TerminalReach, 'isAnothers'>
): Promise<boolean> {
  const lists = await Promise.all(
    (named.worktrees ?? [undefined]).map((worktree) =>
      runtime.listTerminals(worktree, MAX_TERMINALS, { includeVisualLayouts: false })
    )
  )
  return lists
    .flatMap(({ terminals }) => terminals)
    .some(
      ({ handle, tabId, leafId, worktreeId }) =>
        (named.worktrees !== undefined ||
          (named.project !== undefined && projectOfWorktree(worktreeId) === named.project) ||
          named.tabs.includes(tabId) ||
          named.panes.includes(`${tabId}:${leafId}`)) &&
        reach.isAnothers(handle)
    )
}
