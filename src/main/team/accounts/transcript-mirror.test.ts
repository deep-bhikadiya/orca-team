import type * as Fs from 'node:fs'
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { afterEach, expect, it, vi } from 'vitest'
import type * as AccountLaunch from './account-launch'
import { followNewestCodexFiles, mirrorTranscripts, stopFollowing } from './transcript-mirror'

const disk = vi.hoisted(() => ({
  home: `${process.env.TMPDIR ?? '/tmp'}/transcript-mirror-${process.pid}`,
  watched: Array.of<string>(),
  isFull: true
}))
vi.mock('node:fs', async (original) => ({
  ...(await original<typeof Fs>()),
  watch: (folder: string) => {
    if (disk.isFull && folder.endsWith('.codex/sessions')) {
      throw new Error('too many files are watched')
    }
    disk.watched.push(folder)
    return { on: () => undefined, close: () => undefined }
  }
}))
vi.mock('./account-commands', () => ({ SETFACL: 'setfacl', runAccountCommand: async () => '' }))
vi.mock('./account-launch', async (original) => ({
  ...(await original<typeof AccountLaunch>()),
  SERVER_HOME: disk.home,
  personHome: (uid: number) => `${disk.home}/people/${uid}`
}))

afterEach(() => rm(disk.home, { recursive: true, force: true }))

it('follows only what is not followed yet when it tries again', async () => {
  const folders = ['.claude/projects', '.codex/sessions'].map((folder) =>
    join(disk.home, 'people/30001', folder)
  )
  await Promise.all(folders.map((folder) => mkdir(folder, { recursive: true })))
  await expect(mirrorTranscripts(30_001)).rejects.toThrow('too many files')
  disk.isFull = false
  await mirrorTranscripts(30_001)
  await mirrorTranscripts(30_001)
  expect(disk.watched).toEqual(folders)
  // Its home is made anew, and a new folder can get an old one's number.
  stopFollowing(30_001)
  await mirrorTranscripts(30_001)
  expect(disk.watched).toEqual([...folders, ...folders])
})

it('sees a conversation that Codex saved just now, in a folder nothing watches yet', async () => {
  const uid = process.getuid?.() ?? 0
  const day = join('.codex/sessions', '2026/12/24')
  await mkdir(join(disk.home, 'people', String(uid), day), { recursive: true })
  await writeFile(join(disk.home, 'people', String(uid), day, 'copy.jsonl'), 'copy')
  await followNewestCodexFiles(uid)
  expect(await readFile(join(disk.home, day, 'copy.jsonl'), 'utf8')).toBe('copy')
})
