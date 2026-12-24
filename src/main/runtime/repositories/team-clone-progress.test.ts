import { mkdtemp, readdir, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import type * as GitExecFile from '../../git/command-runner/git-exec-file'
import { Store } from '../../persistence/loading-store/store'
import { closeTestStores, createSqliteTestStore } from '../../persistence/persistence-test-harness'
import { OrcaRuntimeService } from '../orca-runtime'
import { RpcDispatcher } from '../rpc/dispatcher'
import { REPO_METHODS } from '../rpc/methods/projects/repo'

// As Git does on a line that goes dead: it says how far it is only when asked to, and notices the dead
// line by itself only when it was told after how many seconds.
const { git } = vi.hoisted(() => ({ git: { endOfLine: () => {} } }))
vi.mock(import('../../git/command-runner/git-exec-file'), async (importOriginal) => {
  const original: typeof GitExecFile = await importOriginal()
  return {
    ...original,
    gitExecFileAsync: (args, options) => {
      if (args[0] !== 'clone') {
        return original.gitExecFileAsync(args, options)
      }
      if (args.includes('--progress')) {
        options.onStderr?.('Receiving objects:  42% (420/1000), 1.20 GiB | 2.00 MiB/s\r')
      }
      return new Promise((_resolve, reject) => {
        const watchesTheLine = Number(options.env?.GIT_HTTP_LOW_SPEED_TIME) <= 600
        git.endOfLine = () =>
          reject(
            new Error(
              watchesTheLine
                ? 'fatal: early EOF: Operation too slow. Less than 1 bytes/sec'
                : 'fatal: the remote end hung up unexpectedly'
            )
          )
      })
    }
  }
})

const OPERATION = '00000000-0000-4000-8000-000000000001'
let folder: string
let call: (deviceId: string, method: string, params: object) => Promise<unknown>

beforeEach(async () => {
  folder = await mkdtemp(join(tmpdir(), 'orca-team-clone-'))
  const store = createSqliteTestStore(Store, { dataFile: join(folder, 'profile', 'data.json') })
  const dispatcher = new RpcDispatcher({
    runtime: new OrcaRuntimeService(store),
    methods: REPO_METHODS
  })
  call = (pairedDeviceId, method, params) =>
    dispatcher.dispatch({ id: method, authToken: 'test', method, params }, { pairedDeviceId })
})
afterEach(async () => {
  await closeTestStores()
  await rm(folder, { recursive: true, force: true, maxRetries: 3 })
})

it('a clone on the server tells its own person how far it is, and ends when the line goes dead', async () => {
  const destination = join(folder, 'projects')
  const clone = call('mias-laptop', 'repo.cloneCancellable', {
    url: 'https://git.example.com/shop.git',
    destination,
    operationId: OPERATION
  })
  const progressFor = (deviceId: string) =>
    call(deviceId, 'repo.cloneProgress', { operationId: OPERATION })

  await vi.waitFor(
    async () =>
      expect(await progressFor('mias-laptop')).toMatchObject({
        result: { progress: { phase: 'Receiving objects', percent: 42 } }
      }),
    10_000
  )
  expect(await progressFor('sams-laptop')).toMatchObject({ result: { progress: null } })

  git.endOfLine()
  expect(await clone).toMatchObject({
    ok: false,
    error: { message: expect.stringContaining('No data arrived for several minutes') }
  })
  expect(await readdir(destination)).toEqual([])
})
