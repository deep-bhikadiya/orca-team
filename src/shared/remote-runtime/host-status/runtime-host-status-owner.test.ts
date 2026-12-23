import { expect, it, vi } from 'vitest'
import { teamAccessEndedMessage } from '../../team/team-access'
import { runtimeHostStatusFailure, type RuntimeHostStatusResponse } from './runtime-host-status'
import { RuntimeHostStatusOwner } from './runtime-host-status-owner'

it('shares one fresh answer when a WSL reconnect joins a failing status check', async () => {
  const pending = Promise.withResolvers<RuntimeHostStatusResponse>()
  const ready: RuntimeHostStatusResponse = {
    id: 'status.get',
    ok: true,
    result: {
      runtimeId: 'ubuntu',
      graphStatus: 'ready',
      rendererGraphEpoch: 0,
      authoritativeWindowId: null,
      liveTabCount: 0,
      liveLeafCount: 0
    },
    _meta: { runtimeId: 'ubuntu' }
  }
  let first = true
  const owner = new RuntimeHostStatusOwner({
    environmentId: 'wsl:ubuntu',
    pairingRevision: 1,
    persistent: true,
    request: () => {
      if (!first) {
        return Promise.resolve(ready)
      }
      first = false
      return pending.promise
    },
    verified: () => true,
    publish: () => {}
  })
  owner.connectionChanged('disconnected')
  const existing = owner.refresh()
  const reconnect = owner.refresh({ reconnect: 'wsl' })
  const sequence = owner.read().sequence
  pending.resolve(runtimeHostStatusFailure('remote_runtime_unavailable', 'Bridge closed'))
  expect(await Promise.all([existing, reconnect])).toEqual([ready, ready])
  expect(owner.read().sequence).toBe(sequence + 1)
  owner.dispose()
})

it('asks a team server again after a suspension, but not after a removal', async () => {
  vi.useFakeTimers()
  try {
    for (const [reason, asked] of [
      ['suspended', 4],
      ['removed', 1]
    ] as const) {
      const request = vi.fn(async () =>
        runtimeHostStatusFailure('forbidden', teamAccessEndedMessage(reason))
      )
      const owner = new RuntimeHostStatusOwner({
        environmentId: 'team',
        pairingRevision: 1,
        request,
        verified: () => true,
        publish: () => {}
      })
      owner.activate()
      await vi.advanceTimersByTimeAsync(45_000)
      expect(request).toHaveBeenCalledTimes(asked)
      expect(owner.read()).toMatchObject({ verification: 'blocked', teamAccessEnded: reason })
      owner.dispose()
    }
  } finally {
    vi.useRealTimers()
  }
})
