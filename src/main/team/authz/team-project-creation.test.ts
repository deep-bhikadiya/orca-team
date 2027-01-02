import { mkdir, mkdtemp, realpath, rm, symlink } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { basename, join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { RpcContext, RpcMethod } from '../../runtime/rpc/core'
import { setTeamRuntime, type TeamRuntime } from '../admin/team-runtime'
import {
  EVERY_METHOD,
  alwaysChecked,
  isAdminOnly,
  miasOwnCall,
  signMiaIn,
  signOut,
  textFields,
  uncheckedFields
} from './team-method-census.test-support'
import { opensFolders, withTeamProjectCreation } from './team-project-creation'

describe('projects a member creates', () => {
  let root: string
  let repos: { id: string; path: string }[]
  let mine: Set<string>
  let granted: string[]
  let usual: string
  let kept: { path: string; hadAccess: string[] }[] | undefined

  beforeEach(async () => {
    root = await realpath(await mkdtemp(join(tmpdir(), 'team-create-')))
    for (const folder of ['mine/sub', 'secret/sub', 'secret-worktree', 'free']) {
      await mkdir(join(root, folder), { recursive: true })
    }
    await symlink(join(root, 'secret'), join(root, 'alias'))
    repos = [
      { id: 'mine', path: join(root, 'mine') },
      { id: 'secret', path: join(root, 'secret') }
    ]
    mine = new Set(['mine'])
    granted = []
    usual = root
    kept = undefined
    // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: only the grant is reached.
    setTeamRuntime({
      access: {
        grantCreatedProjects: async (_user: string, ids: readonly string[]) => {
          granted.push(...ids)
        }
      },
      get serverAccounts() {
        return kept && { keptFolders: async () => kept, sync: async () => {} }
      }
    } as unknown as TeamRuntime)
  })
  afterEach(async () => {
    setTeamRuntime(null)
    await rm(root, { recursive: true, force: true })
  })

  /** Runs a call the way Orca would: a path already registered answers with that project. */
  function call(
    name: string,
    params: {
      path: string
      parentPath?: string
      folderPath?: string
      name?: string
      url?: string
      destination?: string
      folderName?: string
      target?: object
    }
  ): Promise<unknown> {
    const method = {
      name,
      handler: async ({ path, folderName = 'secret' }: { path: string; folderName?: string }) => {
        if (name === 'repo.checkCloneTarget') {
          return { target: { status: 'free', folderName } }
        }
        const known = repos.find((repo) => repo.path === path)
        const repo = known ?? { id: `new:${basename(path)}`, path }
        if (!known) {
          repos.push(repo)
        }
        return { repo, worktreeId: `${repo.id}::${path}` }
      }
    }
    const runtime = {
      listFolderWorkspaces: () => [],
      listProjectGroups: () => [],
      getDefaultCreateProjectParent: () => usual,
      parts: {
        catalog: {
          listRepos: () => repos,
          listManagedWorktrees: async () => ({
            worktrees: [{ repoId: 'secret', path: join(root, 'secret-worktree') }]
          })
        }
      }
    }
    // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: a minimal unary method and the runtime reads it is given.
    const wrapped = withTeamProjectCreation(method as unknown as RpcMethod, 'user', (project) =>
      mine.has(project ?? '')
    )
    // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: see above.
    return Promise.resolve(wrapped.handler(params as never, { runtime } as unknown as RpcContext))
  }

  it('gives them the folder of a chat without a project, also when accounts are separate', async () => {
    const made = async () => ({ folderWorkspace: { id: 'thread' } })
    const start = () => {
      // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: a minimal unary method and the runtime reads it is given.
      const method = { name: 'folderWorkspace.create', handler: made } as unknown as RpcMethod
      // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: see above.
      const context = {
        runtime: {
          listFolderWorkspaces: () => [],
          listProjectGroups: () => [],
          getDefaultCreateProjectParent: () => usual,
          parts: {
            catalog: { listRepos: () => [], listManagedWorktrees: async () => ({ worktrees: [] }) }
          }
        }
      } as unknown as RpcContext
      const params = { projectGroupId: 'orca:thread-home', agentLaunchMode: 'structured' }
      const wrapped = withTeamProjectCreation(method, 'user', () => false)
      return Promise.resolve(wrapped.handler(params, context))
    }
    await start()
    const platform = Object.getOwnPropertyDescriptor(process, 'platform')!
    vi.stubEnv('ORCA_TEAM_ACCOUNTS', '1')
    Object.defineProperty(process, 'platform', { ...platform, value: 'linux' })
    try {
      await start()
    } finally {
      Object.defineProperty(process, 'platform', platform)
      vi.unstubAllEnvs()
    }
    expect(granted).toEqual(['folder:thread', 'folder:thread'])
  })

  it("keeps projects out of the place for people's chats without one", async () => {
    kept = []
    usual = '/home/orca/orca'
    const place = '/home/orca/orca/no-project/someone/threads'
    for (const [name, params] of [
      ['repo.add', { path: place }],
      ['folderWorkspace.create', { path: '', folderPath: place }],
      ['repo.create', { path: '', parentPath: place, name: 'new' }]
    ] as const) {
      await expect(call(name, params)).rejects.toThrow('in or around another project')
    }
    expect(granted).toEqual([])
  })

  it('gives them the new project', async () => {
    await call('repo.add', { path: join(root, 'free') })
    await call('repo.create', { path: join(root, 'fresh') })
    expect(granted).toEqual(['new:free', 'new:fresh'])
  })

  it.each(['secret', 'secret/sub', 'secret-worktree', 'alias', 'alias/sub'])(
    "refuses to add %s, which reaches a project they don't have",
    async (folder) => {
      await expect(call('repo.add', { path: join(root, folder) })).rejects.toThrow(
        /do not have access/
      )
      expect(repos).toHaveLength(2)
      expect(granted).toEqual([])
    }
  )

  it('lets them add a folder inside their own project', async () => {
    await call('repo.add', { path: join(root, 'mine/sub') })
    expect(granted).toEqual(['new:sub'])
  })

  it("says which repository a folder is in, but not for a project they can't see", async () => {
    await call('repo.enclosingGitRepo', { path: '', parentPath: join(root, 'mine/sub') })
    for (const folder of ['secret/sub', 'secret-worktree', 'alias/sub']) {
      await expect(
        call('repo.enclosingGitRepo', { path: '', parentPath: ` ${join(root, folder)}` })
      ).rejects.toThrow(/do not have access/)
    }
    expect(granted).toEqual([])
  })

  it('refuses a folder where projects are not kept', async () => {
    await expect(call('repo.add', { path: tmpdir() })).rejects.toThrow('Choose a folder there')
    await expect(call('repo.add', { path: root })).rejects.toThrow('Choose a folder there')
  })

  it('never hands over a project that was already there', async () => {
    await expect(call('repo.create', { path: join(root, 'secret') })).rejects.toThrow(
      /do not have access/
    )
    await call('repo.add', { path: join(root, 'mine') })
    expect(granted).toEqual([])
  })

  it("with people's own accounts, keeps a second project out of any project's folder", async () => {
    kept = []
    await mkdir(join(root, 'group/theirs'), { recursive: true })
    repos.push({ id: 'theirs', path: join(root, 'group/theirs') })
    mine.add('theirs')
    for (const [name, params] of [
      ['repo.add', { path: join(root, 'mine/sub') }],
      ['repo.add', { path: join(root, 'group') }],
      ['folderWorkspace.create', { path: '', folderPath: join(root, 'mine') }],
      ['repo.create', { path: '', parentPath: join(root, 'mine/sub') }],
      ['repo.create', { path: '', parentPath: ` ${join(root, 'mine')}` }]
    ] as const) {
      await expect(call(name, params)).rejects.toThrow('in or around another project')
    }
    expect(repos).toHaveLength(3)
    await call('repo.add', { path: join(root, 'mine') })
    await call('repo.create', { path: join(root, 'fresh'), parentPath: root })
    expect(granted).toEqual(['new:fresh'])
  })

  it("still makes projects in the place for them when that is someone's project too", async () => {
    kept = []
    for (const [id, path] of [
      ['places', '/home/orca/orca/projects'],
      ['home', '/home/orca'],
      ['theirs', '/home/orca/orca/projects/theirs']
    ] as const) {
      repos.push({ id, path })
    }
    usual = '/home/orca/orca/projects'
    await call('repo.create', { path: `${usual}/new`, parentPath: usual, name: 'new' })
    expect(granted).toEqual(['new:new'])
    await expect(
      call('repo.create', { path: '', parentPath: `${usual}/theirs`, name: 'new' })
    ).rejects.toThrow('in or around another project')
  })

  it("treats the name of a project they can't see as taken, and offers another", async () => {
    const url = 'https://git.example.com/team/secret.git'
    const clone = { path: '', url, destination: root }
    for (const [name, params] of [
      ['repo.clone', clone],
      // Orca clones the repository a pasted web page is about.
      ['repo.clone', { ...clone, url: 'https://github.com/team/secret/tree/main' }],
      ['repo.create', { path: '', parentPath: root, name: 'secret' }]
    ] as const) {
      await expect(call(name, params)).rejects.toThrow('A folder with that name is already there')
    }
    expect(granted).toEqual([])
    expect(await call('repo.checkCloneTarget', clone)).toEqual({
      target: {
        status: 'taken',
        folderName: 'secret',
        reason: 'not-empty',
        suggestedFolderName: 'secret-2'
      }
    })
    await call('repo.clone', { ...clone, path: join(root, 'secret-2'), folderName: 'secret-2' })
    expect(granted).toEqual(['new:secret-2'])
  })

  it("gives a removed project's folder only to people who had it", async () => {
    kept = [
      { path: join(root, 'free'), hadAccess: ['someone'] },
      { path: join(root, 'secret-worktree'), hadAccess: [] }
    ]
    await expect(call('repo.add', { path: join(root, 'free') })).rejects.toThrow(
      'in or around another project'
    )
    kept[0]!.hadAccess.push('user')
    await call('repo.add', { path: join(root, 'free') })
    expect(granted).toEqual(['new:free'])
  })

  it('gives them the folder an agent was started in, also when the launch is sent again', async () => {
    const target = { kind: 'create-folder-workspace', create: { folderPath: join(root, 'free') } }
    for (const name of ['agent.launch', 'agent.launchReplay']) {
      await call(name, { path: join(root, name), target })
      await expect(
        call(name, {
          path: join(root, 'secret'),
          target: { ...target, create: { folderPath: join(root, 'secret/sub') } }
        })
      ).rejects.toThrow(/do not have access/)
    }
    expect(granted).toEqual(['new:agent.launch', 'new:agent.launchReplay'])
  })
})

describe('calls that make or open a project', () => {
  beforeEach(signMiaIn)
  afterEach(signOut)

  // Written by hand on purpose: a call that Orca adds must fail here until it is in CREATIONS, which checks the
  // folder and gives the member what they made, or somebody has seen that it opens none.
  const OPENS_NO_PROJECT: Record<string, string> = {
    'agentSessionAttachment.read': 'A file sent with a prompt.',
    'agentSessionAttachment.readTextChunk': 'A file sent with a prompt.',
    'browser.cookie.set': 'Which pages of a site get the cookie.',
    'browser.download': 'Where a download goes.',
    'browser.extensionReload': 'A browser extension.',
    'desktopBrowserBridge.fileRead': "A file on the member's own computer.",
    'emulator.addFile': 'The photo, video or certificate to put on the simulator.',
    'emulator.install': 'The app to install.',
    'environment.doctor': 'Looks at how a project that is there is set up.',
    'files.browseServerDir': 'Shows only where projects can be: team-project-places.ts.',
    'folderWorkspace.getPathStatus': 'Only says whether the folder is there.',
    'mobileWeb.bundle.brotliRange': 'A file of the web page.',
    'mobileWeb.bundle.chunk': 'A file of the web page.',
    'mobileWeb.bundle.range': 'A file of the web page.',
    'projectGroup.create': 'A heading that projects are listed under.'
  }
  const isFolder = (field: string): boolean =>
    /^(path|parentPath|folderPath|destination|projectPaths)(\.\[\])?$/.test(field)
  // Calls to clone are counted in team-clone-link.test.ts.
  const makesProject =
    /^(repo|project|projectGroup|projectHostSetup|folderWorkspace)\.(add|create|import|setup|open|adopt|new)/

  it("are all known, so that a member can't open a colleague's folder with a new one", async () => {
    const unknown: string[] = []
    for (const method of EVERY_METHOD) {
      const { name, params } = method
      const fields = textFields(params)
      if (
        (fields.some(isFolder) || makesProject.test(name)) &&
        !opensFolders(name) &&
        !isAdminOnly(method)
      ) {
        const unchecked = await uncheckedFields(method, (await miasOwnCall(method)) ?? {})
        const checked = fields.filter((field) => !unchecked.includes(field) && !isFolder(field))
        // One that has to name its project or session is about that one.
        unknown.push(...(alwaysChecked(params, new Set(checked)) ? [] : [name]))
      }
    }
    expect(
      unknown.toSorted(),
      'Does the new call make or open a project? Then add it to CREATIONS in team-project-creation.ts.'
    ).toEqual(Object.keys(OPENS_NO_PROJECT))
  })
})
