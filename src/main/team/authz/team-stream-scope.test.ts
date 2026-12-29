import { afterEach, describe, expect, it, vi } from 'vitest'
import type { RuntimeClientEvent } from '../../../shared/remote-runtime/session-graph/runtime-client-events'
import { TEAMMATE_CLIENT_EVENT_DECISIONS } from '../../bots/team-share/teammate-client-events'
import { OrcaRuntimeService } from '../../runtime/orca-runtime'
import { eraseRpcMethods } from '../../runtime/rpc/core'
import { RpcDispatcher } from '../../runtime/rpc/dispatcher'
import { loadAllRpcMethods } from '../../runtime/rpc/methods/rpc-method-registry'
import { callFrom, signInTeam, type Person } from '../attribution/signed-in-team.test-support'
import { setActiveTeamDirectory } from './team-directory'
import { TEAM_CLIENT_EVENTS, narrowClientEvent, narrowLayoutFrame } from './team-stream-scope'

const ALL_RPC_METHODS = await loadAllRpcMethods()

const has = (project: string | undefined) => project === 'repo-a' || project === 'folder:f1'

describe('team stream scope', () => {
  it("keeps a member's layout snapshot and records to their projects without dropping the frame", () => {
    const snapshot = {
      type: 'snapshot',
      seq: 4,
      workspaces: [
        { key: 'worktree:repo-a::/w/a', layout: {} },
        { key: 'worktree:repo-b::/w/b', layout: {} },
        { key: 'folder:f1', layout: {} }
      ]
    }
    expect(narrowLayoutFrame(snapshot, has)).toEqual({
      ...snapshot,
      workspaces: [snapshot.workspaces[0], snapshot.workspaces[2]]
    })
    const records = {
      type: 'records',
      epoch: 'e',
      seq: 5,
      workspaces: [{ key: 'worktree:repo-b::/w/b' }]
    }
    expect(narrowLayoutFrame(records, has)).toEqual({ ...records, workspaces: [] })
    expect(narrowLayoutFrame({ type: 'workspace', key: 'worktree:repo-b::/x' }, has)).toBeNull()
  })

  it("withholds client events about another project's repo or worktree", () => {
    expect(narrowClientEvent({ type: 'worktreesChanged', repoId: 'repo-b' }, has)).toBeNull()
    expect(narrowClientEvent({ type: 'x', worktreeId: 'repo-b::/w' }, has)).toBeNull()
    const mine = { type: 'worktreesChanged', repoId: 'repo-a' }
    expect(narrowClientEvent(mine, has)).toBe(mine)
    const general = { type: 'reposChanged' }
    expect(narrowClientEvent(general, has)).toBe(general)
  })
})

describe("the live events a person's app gets", () => {
  afterEach(() => setActiveTeamDirectory(null))

  /** Subscribes the way the app does, and gives back the kinds of events that arrive. */
  async function heardBy(person: Person, events: readonly RuntimeClientEvent[]) {
    signInTeam({ projects: { mia: ['shop'] } })
    const runtime = new OrcaRuntimeService()
    const server: { tell?: (event: RuntimeClientEvent) => void } = {}
    vi.spyOn(runtime.parts.events.clientEvents, 'on').mockImplementation((listener) => {
      server.tell = listener
      return () => {}
    })
    const heard: unknown[] = []
    const stop = new AbortController()
    const stream = new RpcDispatcher({
      runtime,
      methods: eraseRpcMethods(ALL_RPC_METHODS).filter(
        ({ name }) => name === 'runtime.clientEvents.subscribe'
      )
    }).dispatchStreamingObjects(
      { id: '1', authToken: '', method: 'runtime.clientEvents.subscribe', params: {} },
      (reply) => heard.push(reply.ok ? reply.result : reply.error),
      { ...callFrom(person), signal: stop.signal }
    )
    await vi.waitFor(() => expect(server.tell).toBeDefined())
    const before = heard.length
    events.forEach((event) => server.tell?.(event))
    const arrived = heard.slice(before)
    stop.abort()
    runtime.parts.events.subscriptions.cleanupForConnection(`socket-${person}`)
    await stream
    return arrived
  }

  it('are about their own projects, and never about the inner life of the server', async () => {
    const [hers, general] = [
      { type: 'gitStatusChanged', repoId: 'shop' },
      { type: 'reposChanged' }
    ] as const
    const others: RuntimeClientEvent[] = [
      { type: 'gitStatusChanged', repoId: 'payroll' },
      { type: 'worktreesChanged', repoId: 'payroll' },
      { type: 'terminalAgentAttention', worktreeId: 'payroll::/work/payroll' },
      { type: 'sidebarInputsChanged', generation: 'g', revision: 1 }
    ]
    expect(await heardBy('mia', [...others, hers, general])).toEqual([hers, general])
    expect(await heardBy('olivia', [...others, hers, general])).toHaveLength(6)
  })

  // Upstream keeps a table of every event for the people an agent is shared with, and its types make it
  // complete, so it says here when there is a new one.
  it('are all decided, also the ones Orca adds', () => {
    expect(
      Object.keys(TEAM_CLIENT_EVENTS).toSorted(),
      'Decide in TEAM_CLIENT_EVENTS whether members hear of the new event, and of which projects.'
    ).toEqual(Object.keys(TEAMMATE_CLIENT_EVENT_DECISIONS).toSorted())
  })
})
