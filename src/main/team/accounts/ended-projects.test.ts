import { spawnSync } from 'node:child_process'
import {
  link,
  lstat,
  mkdir,
  mkdtemp,
  readFile,
  readdir,
  realpath,
  rm,
  symlink,
  writeFile
} from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type * as AccountLaunch from './account-launch'
import { EndedProjects } from './ended-projects'
import { FolderPeople, ProjectPeople } from './project-people'

const disk = vi.hoisted(() => ({ root: '' }))
vi.mock('./account-launch', async (original) => ({
  ...(await original<typeof AccountLaunch>()),
  personFolder: () => join(disk.root, 'person'),
  personHome: () => join(disk.root, 'person/home'),
  personTmp: () => join(disk.root, 'person/tmp')
}))
vi.mock('./team-homes', () => ({
  preparePersonHome: () => mkdir(join(disk.root, 'person/home/.claude'), { recursive: true })
}))
vi.mock('./transcript-mirror', () => ({
  mirrorTranscripts: async () => {},
  stopFollowing: () => {}
}))

const at = (path: string): string => join(disk.root, path)
const home = (path: string): string => at(`person/home/${path}`)
async function put(path: string, text = path): Promise<void> {
  await mkdir(dirname(at(path)), { recursive: true })
  await writeFile(at(path), text)
}

let people: string[]
let calls: string[]
let fails: string
let open: string[]
let bots: string[]

/** The server, started again: only what is on disk is left. The scripts really run, as this account. */
function started(): { known: ProjectPeople; folderPeople: FolderPeople; ended: EndedProjects } {
  const known = new ProjectPeople(at('data/project-people.json'), () => people)
  const folderPeople = new FolderPeople(at('data/folder-people.json'), () => people)
  const ended = new EndedProjects({
    people: known,
    folderPeople,
    accountOf: () => 30_001,
    isBot: (project) => bots.includes(project),
    openFolders: () => open.map(at),
    codexAccounts: () => [],
    run: async (_as, [, dashes, file = '', ...args]) => {
      const what = dashes === '--stop' ? 'stop' : file.includes('python') ? 'links' : 'home'
      calls.push(what)
      if (fails === what) {
        throw new Error('the server went away')
      }
      return what === 'stop' ? '' : spawnSync(file, args, { encoding: 'utf8' }).stdout
    }
  })
  return { known, folderPeople, ended }
}
const folder = (path: string) => ({ path: at(path), account: 30_001 })
const app = { listed: new Set(['app']), unsettled: new Set<string>() }

beforeEach(async () => {
  disk.root = await realpath(await mkdtemp(join(tmpdir(), 'orca-ended-projects-')))
  people = ['mia', 'ben']
  calls = []
  fails = ''
  open = ['app']
  bots = []
  await put('app/readme')
  await put('person/home/.claude/projects/-app/chat.jsonl')
  await put('person/home/.claude/projects/-app/chat/subagents/one.jsonl')
  await put('person/home/.claude/projects/-app/chat/tool-results/long.txt')
  await put('person/home/.claude/projects/-app/memory/notes.md')
  await put('person/home/.codex/sessions/2026/12/24/rollout.jsonl.zst')
  await put('person/home/.claude/settings.json', '{"hooks":{}}')
  await put('person/home/.local/bin/git')
  await put('person/tmp/left')
})
afterEach(async () => {
  vi.restoreAllMocks()
  await rm(disk.root, { recursive: true, force: true })
})

describe.skipIf(process.platform === 'win32')('when somebody loses a project', () => {
  it("stops its account and leaves nothing in its home but the chats' conversations", async () => {
    const { known, folderPeople, ended } = started()
    await known.note('app')
    await folderPeople.noteFolders([folder('app')])
    await ended.finish(app)
    expect(calls).toEqual([])
    const before = await lstat(home('.claude/projects/-app/chat.jsonl'))
    // A link in place of a folder of the home must not have anything taken from where it leads.
    await put('app/2026/kept.jsonl')
    await rm(home('.codex'), { recursive: true })
    await mkdir(home('.codex'))
    await symlink(at('app'), home('.codex/sessions'))

    people = ['ben']
    expect(await ended.isEnding('app')).toBe(true)
    await ended.finish(app)
    expect(calls).toEqual(['stop', 'home', 'stop', 'links'])
    expect(await ended.isEnding('app')).toBe(false)
    const files = (await readdir(at('person'), { recursive: true, withFileTypes: true }))
      .filter((entry) => !entry.isDirectory())
      .map((entry) => join(entry.parentPath, entry.name).slice(home('').length))
    expect(files.toSorted()).toEqual([
      '.claude/projects/-app/chat.jsonl',
      '.claude/projects/-app/chat/subagents/one.jsonl',
      '.claude/projects/-app/chat/tool-results/long.txt'
    ])
    // The server's own name for the conversation still leads to it.
    expect((await lstat(home('.claude/projects/-app/chat.jsonl'))).ino).toBe(before.ino)
    expect(await readdir(at('app/2026'))).toEqual(['kept.jsonl'])

    await ended.finish(app)
    expect(calls).toHaveLength(4)
  })

  it('goes on where it was when the server stopped in the middle', async () => {
    await started().known.note('app')
    people = ['ben']
    fails = 'home'
    await expect(started().ended.finish(app)).rejects.toThrow('could not be cleared')
    const { ended } = started()
    expect(await ended.isEnding('app')).toBe(true)
    // Its folder is still open to whoever lost it: too early.
    await ended.finish({ ...app, unsettled: new Set(['app']) })
    expect(await ended.isEnding('app')).toBe(true)
    fails = ''
    await ended.finish(app)
    expect(await started().ended.isEnding('app')).toBe(false)
    expect(await readFile(home('.codex/sessions/2026/12/24/rollout.jsonl.zst'), 'utf8')).toContain(
      'rollout'
    )
    expect(await readdir(at('person'))).toEqual(['home'])
  })

  it('stops the account of a project that is gone, once', async () => {
    const { known, ended } = started()
    await known.note('app')
    await ended.finish({ listed: new Set(), unsettled: new Set() })
    await ended.finish({ listed: new Set(), unsettled: new Set() })
    expect(calls).toEqual(['stop'])
  })

  it('leaves nothing of a deleted bot working, and does that only once', async () => {
    bots = ['pip']
    const { known, ended } = started()
    await known.note('pip')
    const gone = { listed: new Set<string>(), unsettled: new Set<string>() }
    await ended.finish(gone)
    expect(calls).toEqual(['stop', 'home', 'stop'])
    expect(await readdir(home('.claude'))).toEqual(['projects'])
    await started().ended.finish(gone)
    expect(calls).toHaveLength(3)
  })

  it('clears every project when it no longer knows who had it', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    await put('data/project-people.json', '{"app":["mi')
    const { known, ended } = started()
    await known.note('app')
    expect(await ended.isEnding('app')).toBe(true)
    await ended.finish(app)
    expect(await started().ended.isEnding('app')).toBe(false)
  })

  it("gives the project its own copy of a file with a name elsewhere, and keeps a store's links", async () => {
    await put('app/.git/store/package', 'v1')
    await mkdir(at('app/node_modules'))
    await link(at('app/.git/store/package'), at('app/node_modules/package'))
    await link(at('app/readme'), at('app/readme-too'))
    await link(at('app/readme'), at('mine'))
    const store = await lstat(at('app/.git/store/package'))
    const { known, folderPeople, ended } = started()
    await known.note('app')
    await folderPeople.noteFolders([folder('app')])
    people = ['ben']
    await ended.finish(app)

    await writeFile(at('mine'), 'changed from outside')
    expect(await readFile(at('app/readme'), 'utf8')).toBe('app/readme')
    const [one, other] = [await lstat(at('app/readme')), await lstat(at('app/readme-too'))]
    expect([one.ino, one.nlink]).toEqual([other.ino, 2])
    expect((await lstat(at('app/node_modules/package'))).ino).toBe(store.ino)
    expect(await readdir(at('app'))).toHaveLength(4)
  })

  it('does the same for a folder that was closed at the time, once it opens again', async () => {
    await put('tree/notes')
    await link(at('tree/notes'), at('mine'))
    const before = started()
    await before.known.note('app')
    await before.folderPeople.noteFolders([folder('app'), folder('tree')])
    people = ['ben']
    await before.ended.finish(app)
    expect(await before.ended.isEnding('app')).toBe(false)

    const { folderPeople, ended } = started()
    await folderPeople.noteFolders([folder('app'), folder('tree')])
    open = ['app', 'tree']
    expect(await ended.isEnding('app')).toBe(true)
    calls = []
    await ended.finish(app)
    expect(calls).toEqual(['links'])
    expect(await ended.isEnding('app')).toBe(false)
    await writeFile(at('mine'), 'changed from outside')
    expect(await readFile(at('tree/notes'), 'utf8')).toBe('tree/notes')
  })
})
