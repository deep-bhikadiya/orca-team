import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import type { RpcContext, RpcMethod } from '../../runtime/rpc/core'
import { setTeamRuntime, type TeamRuntime } from '../admin/team-runtime'
import { TeamDirectory, setActiveTeamDirectory } from './team-directory'
import { admitTeamProjectCall } from './team-project-scope'

const owner = { id: 'owner' }
const linkClone = vi.fn(async (_actor: unknown, _project: string, _address: string) => {})

beforeEach(() => {
  linkClone.mockReset()
  setActiveTeamDirectory(new TeamDirectory())
  // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: a clone reaches nothing else.
  setTeamRuntime({
    store: { getOwner: async () => owner },
    repositories: { linkClone }
  } as unknown as TeamRuntime)
})
afterEach(() => {
  setActiveTeamDirectory(null)
  setTeamRuntime(null)
})

/** As the owner, whose calls no project rule holds back. */
async function call(name: string, params: object): Promise<unknown> {
  // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: a minimal unary method.
  const method = { name, handler: async () => ({ repo: { id: 'new' } }) } as unknown as RpcMethod
  const admitted = admitTeamProjectCall({ kind: 'owner' }, method, params)
  if ('refusal' in admitted) {
    throw new Error('refused')
  }
  // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: the method above reads neither.
  return admitted.method.handler(params as never, {} as RpcContext)
}

it.each(['repo.clone', 'repo.cloneCancellable'])('links what %s brought', async (name) => {
  const url = 'https://github.com/example/app'
  await call(name, { url })
  expect(linkClone).toHaveBeenCalledWith(owner, 'new', url)
})

it('keeps the clone when it can not be linked, and links nothing for other calls', async () => {
  const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
  linkClone.mockRejectedValueOnce(new Error('no account'))
  expect(await call('repo.clone', { url: 'x' })).toEqual({ repo: { id: 'new' } })
  expect(warn).toHaveBeenCalled()
  linkClone.mockClear()
  await call('repo.add', { url: 'x', path: '/w' })
  expect(linkClone).not.toHaveBeenCalled()
  warn.mockRestore()
})
