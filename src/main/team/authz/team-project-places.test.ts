import { mkdirSync, mkdtempSync, readdirSync, realpathSync, rmSync, symlinkSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, expect, it } from 'vitest'
import type { RpcContext, RpcMethod } from '../../runtime/rpc/core'
import { withProjectFolderPicker } from './team-project-places'

const server = realpathSync(mkdtempSync(join(tmpdir(), 'orca-team-places-')))
const place = join(server, 'orca/projects')
for (const folder of ['mine/src', 'secret/src', 'free', 'worktrees/secret-branch']) {
  mkdirSync(join(place, folder), { recursive: true })
}
mkdirSync(join(server, '.codex'))
symlinkSync(join(server, '.codex'), join(place, 'link-out'))
symlinkSync(join(place, 'secret'), join(place, 'link-to-secret'))
afterAll(() => rmSync(server, { recursive: true, force: true }))

const runtime = {
  getDefaultCreateProjectParent: () => place,
  listFolderWorkspaces: () => [],
  parts: {
    catalog: {
      listRepos: () => [
        { id: 'mine', path: join(place, 'mine') },
        { id: 'secret', path: join(place, 'secret') }
      ],
      listManagedWorktrees: async () => ({
        worktrees: [{ repoId: 'secret', path: join(place, 'worktrees/secret-branch') }]
      })
    }
  }
}

async function names(path: string): Promise<string[]> {
  const method = {
    name: 'files.browseServerDir',
    handler: async ({ path: at }: { path: string }) => ({
      resolvedPath: at,
      entries: readdirSync(at).map((name) => ({ name, isDirectory: true, isSymlink: false })),
      pathFlavor: 'posix'
    })
  }
  // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: a minimal unary method.
  const picker = withProjectFolderPicker(method as unknown as RpcMethod, (id) => id === 'mine')
  // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: the picker reads only these fields.
  const listing = (await picker.handler({ path }, { runtime } as unknown as RpcContext)) as {
    entries: { name: string }[]
  }
  return listing.entries.map((entry) => entry.name).sort()
}

it('starts where projects are kept, without the projects of others', async () => {
  expect(await names('~')).toEqual(['free', 'mine'])
  expect(await names(join(place, 'mine'))).toEqual(['src'])
})

it('shows only the way to the projects above them, and refuses the rest', async () => {
  expect(await names(server)).toEqual(['orca'])
  for (const path of ['.codex', 'orca/projects/secret/src', 'orca/projects/link-out']) {
    await expect(names(join(server, path)), path).rejects.toMatchObject({ code: 'forbidden' })
  }
})
