import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { RetryWait } from './retry-wait'

const MINUTE = 60_000
beforeEach(() => vi.useFakeTimers())
afterEach(() => {
  vi.useRealTimers()
  vi.restoreAllMocks()
})

it('waits longer and longer for what keeps failing the same way, and logs it once', async () => {
  const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
  let owner = 30_002
  const tries: number[] = []
  const retry = new RetryWait(() => {
    tries.push(Date.now())
    fail()
  })
  const fail = () => {
    retry.given('app')
    retry.failed('folders', new AggregateError([new Error(`owned by ${owner}`)], '1 failed'))
  }
  const start = Date.now()
  fail()
  // A terminal that starts meanwhile tries again too. That is not a reason to wait longer.
  fail()
  await vi.advanceTimersByTimeAsync(60 * MINUTE)
  const waits = tries.map((time, index) => (time - (tries[index - 1] ?? start)) / 1000)
  expect(waits).toEqual([15, 30, 60, 120, 240, 480, 600, 600, 600, 600])
  expect(warn).toHaveBeenCalledTimes(1)

  // It fails for another reason, or what it depends on changed.
  for (const change of [() => (owner = 30_003), () => retry.given('app and more')]) {
    tries.length = 0
    change()
    fail()
    await vi.advanceTimersByTimeAsync(15_000)
    expect(tries).toHaveLength(1)
  }
  expect(warn).toHaveBeenCalledTimes(2)

  tries.length = 0
  retry.worked('folders')
  await vi.advanceTimersByTimeAsync(60 * MINUTE)
  expect(tries).toEqual([])
})
