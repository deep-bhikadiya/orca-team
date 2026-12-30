import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { TeamUser } from '../store/team-store-types'
import type { LinkedRepository } from '../store/team-store-project-github'
import type { GithubRepository } from './github-repository'
import type { ProjectRemote } from './project-remotes'
import { remotesIn } from './project-remotes'
import { ProjectRepositories } from './project-repositories'

const person = (id: string): TeamUser => ({
  id,
  email: `${id}@example.com`,
  displayName: id,
  gitName: null,
  gitEmail: null,
  role: id === 'admin' ? 'admin' : 'member',
  status: 'active',
  hasPassword: true,
  createdAt: 0,
  updatedAt: 0,
  lastSignInAt: null
})
const mia = person('mia')
const admin = person('admin')
const remote = (name: string | null, fullName: string): ProjectRemote => ({
  remote: name,
  address: `git@github.com:${fullName}.git`,
  fullName
})

let saved: LinkedRepository[]
let remotes: ProjectRemote[]
/** What GitHub calls each repository now; an old name still leads to it. */
let onGithub: Record<string, GithubRepository>
let now: number
const ask = vi.fn(async (token: string, name: string) => {
  const found = onGithub[name.toLowerCase()]
  return found ? { ...found, canPush: found.canPush && token !== 'token-of-reader' } : null
})
const appendAudit = vi.fn(async (_entry: object) => {})
let repositories: ProjectRepositories

beforeEach(() => {
  saved = []
  remotes = [remote('origin', 'example/app'), remote('upstream', 'other/app')]
  onGithub = {
    'example/app': { id: 1, fullName: 'example/app', canPush: true },
    'other/app': { id: 2, fullName: 'other/app', canPush: false }
  }
  now = 1
  ask.mockClear()
  appendAudit.mockClear()
  // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: the calls it makes, with what they return.
  repositories = new ProjectRepositories({
    store: {
      listProjectRepositories: async () => saved,
      linkProjectRepository: async (link: LinkedRepository) => {
        saved = [...saved.filter((one) => one.repoId !== link.repoId), link]
      },
      unlinkProjectRepository: async (_project: string, repoId: number) => {
        saved = saved.filter((link) => link.repoId !== repoId)
      },
      userHasPermission: async (id: string) => id === 'admin',
      appendAudit
    },
    directory: {
      activeUserIdsFor: (project: string) =>
        project === 'app' ? ['mia', 'reader', 'admin'] : ['admin'],
      user: person
    },
    tokenOf: async (id: string) => (id === 'poor' ? undefined : `token-of-${id}`),
    foundRemotes: async () => remotes,
    ask,
    now: () => now
  } as unknown as ConstructorParameters<typeof ProjectRepositories>[0])
})

describe('who may link what', () => {
  it('lets anyone in the project link its origin first, and only that', async () => {
    await expect(repositories.link(mia, 'app', 'other/app')).rejects.toThrow(/manage projects/)
    expect((await repositories.view(mia, 'app')).found).toEqual([
      { remote: 'origin', fullName: 'example/app', canLink: true },
      { remote: 'upstream', fullName: 'other/app', canLink: false }
    ])
    await repositories.link(mia, 'app', 'Example/App')
    // An agent could make any repository the origin.
    remotes = [remote('origin', 'other/app')]
    await expect(repositories.link(mia, 'app', 'other/app')).rejects.toThrow(/manage projects/)
    expect(await repositories.view(mia, 'app')).toEqual({
      linked: [
        { repoId: 1, fullName: 'example/app', canPush: true, addedBy: 'mia', addedById: 'mia' }
      ],
      found: [{ remote: 'origin', fullName: 'other/app', canLink: false }],
      canUnlink: false
    })
    expect(appendAudit).toHaveBeenCalledWith(
      expect.objectContaining({
        action: 'project.github.linked',
        detail: { projectId: 'app', repository: 'example/app' }
      })
    )
  })

  it('lets people who manage projects link more and unlink', async () => {
    await repositories.link(mia, 'app', 'example/app')
    await repositories.link(admin, 'app', 'other/app')
    expect((await repositories.linkedTo('app')).map((link) => link.canPush)).toEqual([true, false])
    await expect(repositories.unlink(mia, 'app', 1)).rejects.toThrow(/permission/)
    await repositories.unlink(admin, 'app', 1)
    expect(await repositories.linkedTo('app')).toEqual(saved)
    expect(saved.map((link) => link.repoId)).toEqual([2])
  })

  it('refuses people without the project, an account or rights on GitHub', async () => {
    await expect(repositories.view(mia, 'secret')).rejects.toThrow(/access to that project/)
    await expect(repositories.link(mia, 'secret', 'example/app')).rejects.toThrow(
      /access to that project/
    )
    await expect(repositories.link(admin, 'app', 'example/hidden')).rejects.toThrow(/can't open/)
    await expect(repositories.link(admin, 'app', '../user')).rejects.toThrow(/owner\/name/)
    expect(saved).toEqual([])
  })

  it('lets a member link one of several origins, also when asked for all at once', async () => {
    remotes = [remote('origin', 'example/app'), remote('origin', 'other/app')]
    expect((await repositories.view(mia, 'app')).found.map((one) => one.canLink)).toEqual([
      true,
      false
    ])
    const refused = expect(
      Promise.all([
        repositories.link(mia, 'app', 'example/app'),
        repositories.link(mia, 'app', 'other/app')
      ])
    ).rejects.toThrow(/manage projects/)
    await refused
    remotes = [remote('origin', 'other/app')]
    await expect(repositories.link(mia, 'app', 'other/app')).rejects.toThrow(/manage projects/)
    expect(saved.map((link) => link.fullName)).toEqual(['example/app'])
  })

  it('lets anyone who can push allow it, where someone who can only read made the link', async () => {
    const reader = person('reader')
    await repositories.linkClone(reader, 'app', 'https://github.com/example/app.git')
    expect(saved.map((link) => link.canPush)).toEqual([false])
    await expect(repositories.link(reader, 'app', 'example/app')).rejects.toThrow(/can't push/)
    await repositories.link(mia, 'app', 'example/app')
    await repositories.link(reader, 'app', 'example/app')
    expect(saved).toMatchObject([{ repoId: 1, canPush: true, addedBy: 'mia' }])
  })

  it('counts a remote with an older name of the repository as linked', async () => {
    remotes = [remote('origin', 'example/old')]
    onGithub['example/old'] = { id: 1, fullName: 'example/app', canPush: true }
    await repositories.link(mia, 'app', 'example/old')
    expect(await repositories.view(mia, 'app')).toMatchObject({
      linked: [{ fullName: 'example/app' }],
      found: []
    })
    expect((await repositories.linkFor('app', 'example/old', undefined))?.repoId).toBe(1)
  })

  it('links what a person clones, unless the project already has a link', async () => {
    await repositories.linkClone(mia, 'app', 'https://github.com/other/app.git')
    await repositories.linkClone(mia, 'app', 'https://github.com/example/app.git')
    await repositories.linkClone(admin, 'secret', 'https://gitlab.com/example/app.git')
    expect(saved.map((link) => [link.projectId, link.fullName])).toEqual([['app', 'other/app']])
  })
})

describe('which link a name stands for', () => {
  const account = { userId: 'mia', token: 'token-of-mia' }

  it('finds a renamed repository by its number, not another one under its old name', async () => {
    await repositories.link(mia, 'app', 'example/app')
    onGithub = {
      'example/renamed': { id: 1, fullName: 'example/renamed', canPush: true },
      'example/app': { id: 9, fullName: 'example/app', canPush: true }
    }
    expect((await repositories.linkFor('app', 'example/renamed', account))?.repoId).toBe(1)
    expect(await repositories.linkFor('app', 'example/app', account)).toBeUndefined()
    expect(await repositories.linkFor('secret', 'example/renamed', account)).toBeUndefined()
  })

  it('goes by the name while GitHub does not say, and asks again soon', async () => {
    await repositories.link(mia, 'app', 'example/app')
    ask.mockClear()
    ask.mockRejectedValueOnce(new Error('offline'))
    expect(await repositories.linkFor('app', 'Example/app', account)).toMatchObject({
      repoId: 1,
      isUnsure: true
    })
    now += 31_000
    const sure = await repositories.linkFor('app', 'example/app', account)
    expect(sure?.isUnsure).toBeUndefined()
    await repositories.linkFor('app', 'example/app', account)
    expect(ask).toHaveBeenCalledTimes(2)
    now += 6 * 60_000
    ask.mockRejectedValueOnce(new Error('offline'))
    // GitHub said it before.
    expect(await repositories.linkFor('app', 'example/app', account)).toEqual(sure)
  })

  it("does not spend a person's calls on the many names a program may ask for", async () => {
    await repositories.link(mia, 'app', 'example/app')
    ask.mockClear()
    for (let at = 0; at < 50; at += 1) {
      expect(await repositories.linkFor('app', `x/n${at}`, account)).toBeUndefined()
    }
    expect(ask).toHaveBeenCalledTimes(10)
    expect((await repositories.linkFor('app', 'example/app', account))?.repoId).toBe(1)
    now += 61_000
    await repositories.linkFor('app', 'x/later', account)
    expect(ask).toHaveBeenCalledTimes(12)
  })
})

it("reads the github.com remotes and submodules in a project's Git settings, origin first", () => {
  const settings = [
    'submodule.origin.url\ngit@github.com:example/lib.git',
    'remote.my.fork.url\ngit@github.com:mia/app.git',
    'remote.work.url\nhttps://gitlab.com/example/app',
    'remote.origin.url\nhttps://github.com/example/app',
    ''
  ].join('\0')
  expect(remotesIn(settings).map((found) => [found.remote, found.fullName])).toEqual([
    ['origin', 'example/app'],
    ['my.fork', 'mia/app'],
    [null, 'example/lib']
  ])
})
