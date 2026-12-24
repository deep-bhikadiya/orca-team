import { describe, expect, it } from 'vitest'
import type { OrcaRuntimeService } from '../../runtime/orca-runtime'
import {
  TerminalStreamOpcode,
  decodeTerminalStreamFrame,
  decodeTerminalStreamJson,
  encodeTerminalStreamJson,
  type TerminalStreamFrame
} from '../../../shared/terminal/stream/terminal-stream-protocol'
import {
  endsAnothersSession,
  scopedStreamRegistration,
  terminalsEndedBy
} from './team-terminal-scope'

const frame = (
  opcode: TerminalStreamOpcode,
  streamId: number,
  payload: Uint8Array = new Uint8Array(),
  seq = 0
): TerminalStreamFrame => ({ opcode, streamId, seq, payload })

function connection() {
  const access: Record<string, 'owner' | 'view' | 'control'> = {
    mine: 'owner',
    watched: 'view',
    driven: 'control'
  }
  const wire = new Map<number, (frame: TerminalStreamFrame) => void>()
  const received: TerminalStreamFrame[] = []
  const sent: (TerminalStreamFrame | null)[] = []
  const events: unknown[] = []
  const register = scopedStreamRegistration(
    (streamId, handler) => {
      wire.set(streamId, handler)
      return () => wire.delete(streamId)
    },
    { terminal: (handle) => access[handle ?? ''] ?? null, isAnothers: () => false },
    (bytes) => sent.push(decodeTerminalStreamFrame(bytes)),
    (event) => events.push(event)
  )
  for (const streamId of [0, 1, 2]) {
    register(streamId, (one) => received.push(one))
  }
  const subscribe = (terminal: string, streamId = 1) =>
    wire.get(0)?.(
      frame(
        TerminalStreamOpcode.Subscribe,
        0,
        encodeTerminalStreamJson({
          streamId,
          terminal,
          client: { id: 'c', type: 'mobile' },
          viewport: { cols: 80, rows: 24 }
        })
      )
    )
  const send = (opcode: TerminalStreamOpcode, seq = 0, streamId = 1) =>
    wire.get(streamId)?.(frame(opcode, streamId, new Uint8Array([120]), seq))
  return { access, received, sent, events, subscribe, send }
}

describe('team terminal scope', () => {
  it("never opens another person's terminal, and refuses input to it", () => {
    const { received, sent, events, subscribe, send } = connection()
    subscribe('private')
    send(TerminalStreamOpcode.Input)
    send(TerminalStreamOpcode.Resize)
    expect(received).toEqual([])
    expect(sent[0]?.opcode).toBe(TerminalStreamOpcode.Error)
    // An `end` would have the app reconnect in a loop.
    expect(events).toEqual([expect.objectContaining({ type: 'error', streamId: 1 })])
  })

  it('lets someone watch without typing or resizing, and settles what they typed', () => {
    const { received, sent, subscribe, send } = connection()
    subscribe('watched')
    expect(decodeTerminalStreamJson(received[0].payload)).toEqual({
      streamId: 1,
      terminal: 'watched',
      client: { id: 'c', type: 'desktop' }
    })
    send(TerminalStreamOpcode.Input, 7)
    send(TerminalStreamOpcode.Resize)
    send(TerminalStreamOpcode.ClaimViewport)
    send(TerminalStreamOpcode.Ack)
    expect(received.map(({ opcode }) => opcode)).toEqual([
      TerminalStreamOpcode.Subscribe,
      TerminalStreamOpcode.Ack
    ])
    expect(sent).toMatchObject([{ opcode: TerminalStreamOpcode.InputAck, streamId: 1, seq: 7 }])
  })

  it('stops input the moment control is taken away, on an open stream', () => {
    const { access, received, subscribe, send } = connection()
    subscribe('driven')
    send(TerminalStreamOpcode.Input, 1)
    delete access.driven
    send(TerminalStreamOpcode.Input, 2)
    expect(received.filter(({ opcode }) => opcode === TerminalStreamOpcode.Input)).toHaveLength(1)
  })

  it("finds the calls that would end another person's session", async () => {
    // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: only the terminal list is read.
    const runtime = {
      listTerminals: async () => ({
        terminals: [
          { handle: 'mine', tabId: 'a', leafId: '1', worktreeId: 'folder:my-notes' },
          { handle: 'theirs', tabId: 'b', leafId: '2', worktreeId: 'folder:our-notes' }
        ]
      })
    } as unknown as OrcaRuntimeService
    const ends = async (method: string, params: unknown): Promise<boolean> => {
      const named = terminalsEndedBy(method, params)
      return (
        named !== null &&
        endsAnothersSession(named, runtime, { isAnothers: (handle) => handle === 'theirs' })
      )
    }
    const layout = (command: object) => ends('layout.apply', { command })
    expect(await layout({ type: 'closeTabs', workspace: 'w', tabIds: ['b'] })).toBe(true)
    expect(await layout({ type: 'closeTabs', workspace: 'w', tabIds: ['a'] })).toBe(false)
    expect(await layout({ type: 'closePane', tabId: 'b', leafId: '2' })).toBe(true)
    expect(await layout({ type: 'restartPane', tabId: 'b', paneKey: 'b:2' })).toBe(true)
    expect(await layout({ type: 'renameTab', tabId: 'b' })).toBe(false)
    expect(await ends('session.tabs.close', { worktree: 'w', tabId: 'b' })).toBe(true)
    expect(await ends('terminal.closeAll', { worktree: 'w' })).toBe(true)
    const deleting = (id: string) => ends('folderWorkspace.delete', { folderWorkspaceId: id })
    expect(await deleting('our-notes')).toBe(true)
    expect(await deleting('my-notes')).toBe(false)
  })
})
