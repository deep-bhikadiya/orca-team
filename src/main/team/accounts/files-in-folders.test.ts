// A bot can put links in its home, and the server opens files there with its own rights.
import {
  existsSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  readlinkSync,
  rmSync,
  symlinkSync,
  writeFileSync
} from 'node:fs'
import { join } from 'node:path'
import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { localBotHomeFilesystem as files } from '../../bots/workspaces/bot-home'
import { readBotToolsSnapshot } from '../../bots/tools/bot-tools-file'
import { scanSkillsFolder } from '../../bots/skills/bot-skill-projects'
import { linkBotOwnSkills } from '../../bots/skills/bot-own-skills'
import { openOwnFile } from './files-in-folders'
import type * as GivenFiles from './given-files'
import { mkdir, readdir, rmdir, symlink, unlink } from './skill-link-files'

const disk = await vi.hoisted(async () => {
  const { mkdtempSync, realpathSync } = await import('node:fs')
  const { tmpdir } = await import('node:os')
  return { root: realpathSync(mkdtempSync(`${tmpdir()}/orca-bot-links-`)) }
})
vi.mock('./given-files', async (original) => ({
  ...(await original<typeof GivenFiles>()),
  BOT_HOMES: `${disk.root}/bots`
}))

const pip = join(disk.root, 'bots', 'pip')
const secrets = join(disk.root, 'profile')
const secret = (name: string): string => readFileSync(join(secrets, name), 'utf8')
const SKILL = '---\nname: deploy\ndescription: Ships it\n---\n'

beforeEach(() => {
  rmSync(disk.root, { recursive: true, force: true })
  mkdirSync(join(pip, 'memory'), { recursive: true })
  mkdirSync(join(secrets, 'deploy'), { recursive: true })
  mkdirSync(join(secrets, 'empty'))
  writeFileSync(join(secrets, 'team.md'), 'secret')
  writeFileSync(join(secrets, 'bot-tools.json'), '{"servers":[]}')
  writeFileSync(join(secrets, 'deploy', 'SKILL.md'), SKILL)
  vi.stubEnv('ORCA_TEAM_ACCOUNTS', '1')
  vi.stubEnv('ORCA_USER_DATA_PATH', secrets)
})
afterAll(() => {
  vi.unstubAllEnvs()
  rmSync(disk.root, { recursive: true, force: true })
})

describe.skipIf(process.platform !== 'linux')("links in a bot's home", () => {
  it("never lead the server to a file outside it, also in a folder's place", async () => {
    symlinkSync(join(secrets, 'team.md'), join(pip, 'MEMORY.md'))
    symlinkSync(join(secrets, 'new.md'), join(pip, 'SOUL.md'))
    symlinkSync(secrets, join(pip, 'notes'))
    symlinkSync(secrets, join(pip, '.orca'))
    symlinkSync(secrets, join(pip, 'skills'))
    for (const path of ['MEMORY.md', 'notes/team.md']) {
      const file = join(pip, path)
      expect(await files.readText(file)).toBeNull()
      expect(await files.readBytes(file)).toBeNull()
      expect(await files.statFile(file)).toBeNull()
      expect(await files.fileMissing(file)).toBe(false)
      await expect(openOwnFile(file)).rejects.toThrow('leads out')
      await expect(files.writeText(file, 'mine')).rejects.toThrow('leads out')
      await expect(files.writeBytes(file, Buffer.from('mine'))).rejects.toThrow('leads out')
      await expect(files.replaceBytes(file, Buffer.from('mine'))).rejects.toThrow('leads out')
      await expect(files.replaceText(file, 'secret', 'mine')).rejects.toThrow('leads out')
      expect(await files.writeText(file, 'mine', { exclusive: true })).toBe(false)
    }
    expect(await files.writeText(join(pip, 'SOUL.md'), 'mine', { exclusive: true })).toBe(false)
    await expect(files.makeDirectory(join(pip, 'notes/made'))).rejects.toThrow('leads out')
    await expect(files.removeTree(join(pip, 'notes/deploy'))).rejects.toThrow('leads out')
    await expect(readBotToolsSnapshot(pip)).rejects.toThrow('leads out')
    expect(await files.listNames(join(pip, 'notes'))).toEqual([])
    expect(await scanSkillsFolder(join(pip, 'skills'))).toEqual([])
    await expect(unlink(join(pip, 'notes/team.md'))).rejects.toThrow('leads out')
    await expect(rmdir(join(pip, 'notes/empty'))).rejects.toThrow('leads out')
    await expect(readdir(join(pip, 'notes'), { withFileTypes: true })).rejects.toThrow('leads out')
    await expect(mkdir(join(pip, 'notes/made/skills'), { recursive: true })).rejects.toThrow(
      'leads out'
    )
    await expect(symlink(pip, join(pip, 'notes/made'), 'dir')).rejects.toThrow('leads out')
    expect([secret('team.md'), secret('bot-tools.json')]).toEqual(['secret', '{"servers":[]}'])
    expect(readdirSync(secrets).toSorted()).toEqual([
      'bot-tools.json',
      'deploy',
      'empty',
      'team.md'
    ])
  })

  it("count nowhere else either, as what was checked may be another bot's file by now", async () => {
    const chat = join(disk.root, 'chats', 'one')
    mkdirSync(chat, { recursive: true })
    writeFileSync(join(pip, 'MEMORY.md'), 'private')
    writeFileSync(join(chat, 'own.txt'), 'mine')
    symlinkSync(join(pip, 'MEMORY.md'), join(chat, 'x.txt'))
    symlinkSync(pip, join(chat, 'folder'))
    for (const path of ['x.txt', 'folder/MEMORY.md']) {
      await expect(openOwnFile(join(chat, path))).rejects.toThrow('leads out')
    }
    const file = await openOwnFile(join(chat, 'own.txt'))
    expect(await file.readFile('utf8')).toBe('mine')
    await file.close()
  })

  it('and a list of skill copies that the bot wrote itself make a launch remove nothing', async () => {
    const backup = '.deploy.orca-old-1-a'
    const entry = { digest: '0'.repeat(64), cleanupBackups: [{ name: backup, status: 'retiring' }] }
    mkdirSync(join(pip, '.orca'))
    writeFileSync(
      join(pip, '.orca', 'bot-skill-copies.json'),
      JSON.stringify({ version: 1, entries: { deploy: entry } })
    )
    mkdirSync(join(pip, 'skills', 'deploy'), { recursive: true })
    writeFileSync(join(pip, 'skills', 'deploy', 'SKILL.md'), SKILL)
    mkdirSync(join(pip, '.agents', 'skills', backup), { recursive: true })
    await linkBotOwnSkills(pip)
    expect(readdirSync(join(pip, '.agents', 'skills')).toSorted()).toEqual([backup, 'deploy'])
    expect(readlinkSync(join(pip, '.claude', 'skills'))).toBe(join(pip, 'skills'))
  })

  it('work as ever while they stay in it, and a removed one takes nothing along', async () => {
    writeFileSync(join(pip, 'memory', 'facts.md'), 'one')
    symlinkSync('memory/facts.md', join(pip, 'MEMORY.md'))
    symlinkSync(secrets, join(pip, 'notes'))
    expect(await files.readText(join(pip, 'MEMORY.md'))).toBe('one')
    expect(await files.replaceText(join(pip, 'MEMORY.md'), 'other', 'two')).toBe(false)
    expect(await files.replaceText(join(pip, 'MEMORY.md'), 'one', 'two')).toBe(true)
    expect(readFileSync(join(pip, 'memory', 'facts.md'), 'utf8')).toBe('two')
    await files.makeDirectory(join(pip, 'memory', 'journal', '2027'))
    expect(await files.writeText(join(pip, 'memory', 'new.md'), 'x', { exclusive: true })).toBe(
      true
    )
    expect((await files.listNames(join(pip, 'memory'))).toSorted()).toEqual([
      'facts.md',
      'journal',
      'new.md'
    ])
    expect(await files.reserveDirectory(pip)).toBe(false)
    expect(await files.fileMissing(join(pip, 'gone', 'SOUL.md'))).toBe(true)
    await files.removeTree(join(pip, 'notes'))
    await files.removeTree(pip)
    expect([existsSync(pip), secret('team.md')]).toEqual([false, 'secret'])
  })
})
