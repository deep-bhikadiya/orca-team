import { spawnSync } from 'node:child_process'
import { chmod, mkdir, mkdtemp, realpath, rm, stat, symlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, it, vi } from 'vitest'
import { openToReaders, openToReadersSoon } from './shared-file-rights'

it.skipIf(process.platform === 'win32')(
  'lets everyone change what they can read, and leaves private files and what links lead to alone',
  async () => {
    const root = await realpath(await mkdtemp(join(tmpdir(), 'orca-file-rights-')))
    const app = join(root, 'app')
    await mkdir(join(app, 'packages'), { recursive: true })
    const modes = { readable: 0o644, run: 0o755, private: 0o600, object: 0o444 }
    for (const [name, mode] of Object.entries(modes)) {
      await writeFile(join(app, 'packages', name), '')
      await chmod(join(app, 'packages', name), mode)
    }
    await writeFile(join(root, 'elsewhere'), '')
    await chmod(join(root, 'elsewhere'), 0o644)
    await symlink(join(root, 'elsewhere'), join(app, 'link'))
    await chmod(join(app, 'packages'), 0o755)

    const me = process.getuid?.() ?? 0
    const asked: string[] = []
    // The search is only named here: other systems' `find` can't print owners.
    await openToReaders(app, 30_001, [20_001], async (file, args) => {
      if (args[0] === '30001') {
        return `${me}\n20001\n20002\n`
      }
      asked.push(args[0] ?? '')
      return args[0] === '20001' ? '' : spawnSync(file, args, { encoding: 'utf8' }).stdout
    })
    // Whoever lost the project can't enter it any more.
    expect(asked).toEqual(['-I', '20001'])
    const mode = async (path: string) => (await stat(path)).mode & 0o777
    expect(await mode(join(app, 'packages'))).toBe(0o777)
    expect(await mode(join(app, 'packages/readable'))).toBe(0o666)
    expect(await mode(join(app, 'packages/run'))).toBe(0o777)
    expect(await mode(join(app, 'packages/private'))).toBe(0o600)
    expect(await mode(join(app, 'packages/object'))).toBe(0o444)
    expect(await mode(join(root, 'elsewhere'))).toBe(0o644)
    await rm(root, { recursive: true, force: true })
  }
)

it('does not look through a large project again for each terminal that starts', async () => {
  vi.useFakeTimers()
  try {
    const look = vi.fn(async () => {
      vi.advanceTimersByTime(2_000)
      return ''
    })
    const start = () => openToReadersSoon('/workspaces/app', 30_001, [], look)
    await Promise.all([start(), start()])
    vi.advanceTimersByTime(30_000)
    await start()
    expect(look).toHaveBeenCalledTimes(1)
    vi.advanceTimersByTime(30_000)
    await start()
    expect(look).toHaveBeenCalledTimes(2)
  } finally {
    vi.useRealTimers()
  }
})
