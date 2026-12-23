// @vitest-environment happy-dom
import { act, renderHook } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { CLONE_TARGET_ALREADY_EXISTS_ERROR } from '../../../../../../shared/git/clone/clone-target-check'
import type { RuntimeClientTarget } from '../../../../../../shared/remote-runtime/host-catalog/runtime-client-target'
import { useServerClone } from './use-server-clone'

const { call } = vi.hoisted(() => ({ call: vi.fn() }))
vi.mock('@/runtime/rpc/calls/runtime-rpc-call', () => ({ callRuntimeRpc: call }))

const target: RuntimeClientTarget = { kind: 'environment', environmentId: 'server' }
const args = { url: 'https://example.com/big.git', destination: '/projects' }

describe('useServerClone', () => {
  beforeEach(() => vi.useFakeTimers())
  afterEach(() => {
    vi.useRealTimers()
    call.mockReset()
  })

  it('stops following a clone the dialog has left, so the next one is not mixed up with it', async () => {
    call.mockImplementation((_target, method: string) =>
      method === 'repo.cloneProgress'
        ? Promise.resolve({ progress: { phase: 'Receiving objects', percent: 5 } })
        : new Promise(() => {})
    )
    const onProgress = vi.fn()
    const { result } = renderHook(() => useServerClone(onProgress))
    act(() => void result.current.cloneOnServer(target, args))
    await act(() => vi.advanceTimersByTimeAsync(1_000))
    expect(onProgress).toHaveBeenCalledTimes(1)
    expect(result.current.cancelClone).not.toBeNull()

    act(() => result.current.forgetClone())
    await act(() => vi.advanceTimersByTimeAsync(5_000))
    expect(onProgress).toHaveBeenCalledTimes(1)
    expect(result.current.cancelClone).toBeNull()
  })

  it('clones plainly into an empty folder that was there, and never downloads a second time', async () => {
    const { result } = renderHook(() => useServerClone(vi.fn()))
    call.mockRejectedValueOnce(new Error(CLONE_TARGET_ALREADY_EXISTS_ERROR))
    call.mockResolvedValueOnce({ repo: { id: 'r1' } })
    await act(async () => {
      expect(await result.current.cloneOnServer(target, args)).toEqual({ id: 'r1' })
    })
    expect(call.mock.calls.map(([, method]) => method)).toEqual([
      'repo.cloneCancellable',
      'repo.clone'
    ])

    call.mockReset()
    call.mockRejectedValueOnce(new Error(`Clone failed: ${CLONE_TARGET_ALREADY_EXISTS_ERROR}`))
    await act(async () => {
      await expect(result.current.cloneOnServer(target, args)).rejects.toThrow('Clone failed')
    })
    expect(call).toHaveBeenCalledTimes(1)
  })
})
