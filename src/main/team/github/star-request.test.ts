import { expect, it, vi } from 'vitest'
import { ghExecFileAsync } from '../../git/command-runner/hosted-cli/gh-exec-file'
import { checkOrcaStarred, starOrca } from '../../github/client/fetch/orca-star'

vi.mock('../../git/command-runner/hosted-cli/gh-exec-file', async (original) => ({
  ...(await original<Record<string, unknown>>()),
  ghExecFileAsync: vi.fn(async () => ({ stdout: 'HTTP/2.0 204 No Content', stderr: '' }))
}))

it('looks for a star on this repository and gives it one, also after an upstream sync', async () => {
  expect(await checkOrcaStarred()).toBe(true)
  expect(await starOrca()).toBe(true)
  const asked = vi.mocked(ghExecFileAsync).mock.calls.map(([args]) => args.at(-1))
  expect(asked).toEqual(Array(2).fill('user/starred/deep-bhikadiya/orca-team'))
})
