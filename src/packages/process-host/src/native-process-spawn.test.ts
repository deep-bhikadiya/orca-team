import { spawn, spawnSync } from 'node:child_process'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { readFolderAccounts } from './folder-accounts'
import { spawnInShell, spawnNativeProcess, spawnNativeProcessSync } from './native-process-spawn'

vi.mock('node:child_process', () => ({
  spawn: vi.fn(() => ({ pid: 1, on: () => undefined })),
  spawnSync: vi.fn(() => ({ pid: 1 })),
  execFileSync: vi.fn()
}))
vi.mock('./folder-accounts', () => ({
  readFolderAccounts: vi.fn(() => null),
  underFolderAccount: (spec: { program: string; args: string[]; cwd?: string }) =>
    spec.cwd === '/project'
      ? { ...spec, program: '/orca-as', args: ['30001', '--', spec.program, ...spec.args] }
      : spec
}))

describe('starting a program without a process spec', () => {
  const platform = process.platform
  beforeEach(() => Object.defineProperty(process, 'platform', { value: 'linux' }))
  afterEach(() => {
    Object.defineProperty(process, 'platform', { value: platform })
    vi.clearAllMocks()
  })

  it("uses the account of the project's folder", () => {
    const under = ['30001', '--', 'git', 'status']
    spawnNativeProcess('git', ['status'], { cwd: '/project' })
    expect(spawn).toHaveBeenLastCalledWith('/orca-as', under, expect.anything())
    spawnNativeProcessSync('git', ['status'], { cwd: '/project' })
    expect(spawnSync).toHaveBeenLastCalledWith('/orca-as', under, expect.anything())
  })

  it("runs a project's script in the same shell under that account, and any other only without a list of accounts", () => {
    const options = { cwd: '/project', shell: '/bin/bash' }
    spawnInShell('echo a && echo b', options)
    expect(spawn).toHaveBeenLastCalledWith(
      '/orca-as',
      ['30001', '--', '/bin/bash', '-c', 'echo a && echo b'],
      expect.objectContaining({ cwd: '/project', shell: false })
    )
    const elsewhere = { cwd: '/elsewhere', shell: true }
    spawnInShell('echo a', elsewhere)
    expect(spawn).toHaveBeenLastCalledWith('echo a', elsewhere)
    vi.mocked(spawn).mockClear()
    vi.mocked(readFolderAccounts).mockReturnValueOnce({ helper: '/orca-as', folders: [] })
    expect(() => spawnInShell('echo a', elsewhere)).toThrow('belongs to no project')
    expect(spawn).not.toHaveBeenCalled()
  })
})
