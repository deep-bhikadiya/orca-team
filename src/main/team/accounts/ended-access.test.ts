import { describe, expect, it, vi } from 'vitest'
import { EndedAccess } from './ended-access'

function setUp(options: { active?: string[]; fail?: (args: string[]) => boolean } = {}) {
  const active = new Set(options.active ?? ['mia', 'ben'])
  const calls: string[] = []
  const onStopped = vi.fn()
  const ended = new EndedAccess({
    people: new Map([
      ['mia', 20002],
      ['ben', 20003]
    ]),
    projectAccounts: new Map([['alpha', 30001]]),
    isActive: (userId) => active.has(userId),
    onStopped,
    run: async (_file, args) => {
      const [account, mode] = args
      const what = mode === '--stop' ? 'everything' : args.slice(7).join(',') || 'left behind'
      calls.push(`${account} ${what}`)
      if (options.fail?.(args)) {
        throw new Error('failed')
      }
      return what === '/workspaces/alpha' ? 'pane-1\t/workspaces/alpha\nodd\t/\n' : '\n'
    }
  })
  return { ended, calls, onStopped, active }
}

const alpha = { path: '/workspaces/alpha', project: 'alpha' }

describe('stopping programs when access ends', () => {
  it('stops only what the person had in the project they lost', async () => {
    const { ended, calls, onStopped } = setUp()
    await ended.end([{ ...alpha, kept: [20003], lost: [20002] }])
    expect(calls).toEqual(['20002 /workspaces/alpha', '30001 left behind'])
    expect(onStopped).toHaveBeenCalledExactlyOnceWith('mia', [{ key: 'pane-1', project: 'alpha' }])
  })

  it('checks everyone without the project after a server start', async () => {
    const { ended, calls } = setUp()
    await ended.end([{ ...alpha, kept: [20003], lost: null }])
    expect(calls).toEqual(['20002 /workspaces/alpha'])
  })

  it('stops everything when a program keeps ahead of the search', async () => {
    const { ended, calls } = setUp({ fail: (args) => args.includes('/workspaces/alpha') })
    await ended.end([{ ...alpha, kept: [], lost: [20002] }])
    expect(calls).toContain('20002 everything')
  })

  it('stops everything of a suspended person once, and again if they come back and leave', async () => {
    const { ended, calls, active } = setUp({ active: ['ben'] })
    await ended.finish()
    await ended.finish()
    expect(calls).toEqual(['20002 everything'])
    active.add('mia')
    await ended.finish()
    active.delete('mia')
    await ended.finish()
    expect(calls).toHaveLength(2)
  })

  it('tries again after a failure', async () => {
    let broken = true
    const { ended, calls } = setUp({ fail: () => broken })
    await expect(ended.end([{ ...alpha, kept: [], lost: [20002] }])).rejects.toThrow()
    broken = false
    calls.length = 0
    await ended.finish()
    expect(calls).toEqual(['20002 /workspaces/alpha', '30001 left behind'])
  })
})
