import { mkdtemp, realpath, rm, stat } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import type { RuntimeStore } from '../../runtime/construction/runtime-store-contract'
import { createLocalFilesystemProvider } from '../../providers/filesystem/local-provider'

const platform = process.platform
const mask = process.umask()
/** In a project the folder's access list decides, not the umask. Without a mask a file comes out just as open. */
const IN_A_PROJECT = 0
/** The server's own, from config/docker/orca-team/entrypoint.sh. */
const ELSEWHERE = 0o077
let folder: string

beforeEach(async () => {
  folder = await realpath(await mkdtemp(join(tmpdir(), 'orca-imported-files-')))
  vi.stubEnv('ORCA_TEAM_ACCOUNTS', '1')
  Object.defineProperty(process, 'platform', { value: 'linux' })
})
afterEach(async () => {
  process.umask(mask)
  Object.defineProperty(process, 'platform', { value: platform })
  vi.unstubAllEnvs()
  await rm(folder, { recursive: true, force: true })
})

/** The mode on the server of a file that has `ownMode` on the computer it is imported from. */
async function modeOnServer(ownMode: number | undefined, umask: number): Promise<string> {
  const files = createLocalFilesystemProvider({
    // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: writing a file only hands the store on to the check of its path.
    requireStore: () => ({}) as RuntimeStore,
    resolveAuthorizedPath: async (path) => path
  })
  const file = join(folder, `file-${ownMode}-${umask}`)
  process.umask(umask)
  await files.writeFileBase64Chunk(file, Buffer.from('A=1').toString('base64'), false, ownMode)
  return ((await stat(file)).mode & 0o777).toString(8)
}

it.skipIf(platform === 'win32')(
  'opens an imported file to its project, however private it was, and keeps whether it can be run',
  async () => {
    expect(await modeOnServer(0o600, IN_A_PROJECT)).toBe('666')
    expect(await modeOnServer(0o400, IN_A_PROJECT)).toBe('666')
    expect(await modeOnServer(0o644, IN_A_PROJECT)).toBe('666')
    expect(await modeOnServer(0o700, IN_A_PROJECT)).toBe('777')
    expect(await modeOnServer(undefined, IN_A_PROJECT)).toBe('666')
  }
)

it.skipIf(platform === 'win32')('keeps an imported file private outside of a project', async () => {
  expect(await modeOnServer(0o644, ELSEWHERE)).toBe('600')
  expect(await modeOnServer(0o755, ELSEWHERE)).toBe('700')
})

it.skipIf(platform === 'win32')(
  'keeps the mode of the file without separate accounts',
  async () => {
    vi.stubEnv('ORCA_TEAM_ACCOUNTS', '')
    expect(await modeOnServer(0o600, IN_A_PROJECT)).toBe('600')
    expect(await modeOnServer(0o755, IN_A_PROJECT)).toBe('755')
  }
)
