import { afterEach, expect, it, vi } from 'vitest'
import { askGithub } from './github-repository'

afterEach(() => vi.unstubAllGlobals())

const answers = (status: number, headers: Record<string, string>) =>
  vi.stubGlobal('fetch', async () => new Response('{}', { status, headers }))

it("tells a person's missing rights from too many calls", async () => {
  answers(403, { 'x-ratelimit-remaining': '4000' })
  expect(await askGithub('token', 'example/app')).toBeNull()
  answers(403, { 'x-ratelimit-remaining': '0' })
  await expect(askGithub('token', 'example/app')).rejects.toThrow(/could not be asked/)
  answers(403, { 'retry-after': '60' })
  await expect(askGithub('token', 'example/app')).rejects.toThrow(/could not be asked/)
})
