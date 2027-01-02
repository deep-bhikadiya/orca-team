// Orca Team: with separate accounts, a bot can't open project folders, so links to its projects' skills would lead it
// nowhere. It gets copies of just those skills, in a folder that only its account can read. They are read-only, and a
// skill that changes in its project gets a new copy before the bot's next turn.
import { createHash, randomUUID } from 'node:crypto'
import { chmod, mkdir, readdir, rename, rm, stat, writeFile } from 'node:fs/promises'
import { basename, dirname, join } from 'node:path'
import { folderAccountOf, readFolderAccounts } from '@orca/process-host/folder-accounts'
import { fingerprintSkillTree } from '../../bots/skills/bot-skill-copy-tree'
import { botHomeFolder } from '../../bots/workspaces/bot-home'
import { teamBots } from '../bots/team-bot-runtime'
import { SETFACL, runAccountCommand } from './account-commands'
import { BOT_HOMES, BOT_SKILLS, areTeamAccountsEnabled } from './account-launch'
import { openOwnFile, ownEntries } from './files-in-folders'
import { readyTeamFolder } from './ready-folder'

const NOT_MOVED =
  "This bot's folder could not be moved to where its own account can open it, so it can't work yet. The server's log says why."

type Skill = { folder: string; skillFile: string }

/** Where the folders with each bot's linked skills are. `usual` is where Orca itself keeps them. */
export const botSkillsRoot = (usual: string): string =>
  areTeamAccountsEnabled() ? BOT_SKILLS : usual

const copiesIn = (folder: string): string => join(folder, 'copies')

/** The same projects with the bot's copies instead of the projects' own folders. `folder` is the bot's. */
export async function withSkillCopies<S extends Skill, P extends { skills: S[] }>(
  folder: string | undefined,
  projects: P[]
): Promise<P[]> {
  if (!folder || !areTeamAccountsEnabled()) {
    return projects
  }
  await openToBot(folder)
  const copied: P[] = []
  for (const project of projects) {
    const skills: S[] = []
    for (const skill of project.skills) {
      const copy = await copyOf(skill.folder, copiesIn(folder)).catch((error: unknown) => {
        console.warn(`[team] a bot goes without the skill in ${skill.folder}:`, error)
        return null
      })
      if (copy) {
        skills.push({ ...skill, folder: copy, skillFile: join(copy, basename(skill.skillFile)) })
      }
    }
    if (skills.length > 0) {
      copied.push({ ...project, skills })
    }
  }
  return copied
}

/** Once the bot's links lead to these. */
export async function dropOtherCopies(
  folder: string,
  projects: readonly { skills: readonly Skill[] }[]
): Promise<void> {
  if (!areTeamAccountsEnabled()) {
    return
  }
  const used = new Set(
    projects.flatMap(({ skills }) => skills.map((skill) => dirname(skill.folder)))
  )
  for (const name of await readdir(copiesIn(folder))) {
    const copy = join(copiesIn(folder), name)
    if (!used.has(copy)) {
      await rm(copy, { recursive: true, force: true })
    }
  }
}

/** Of a bot that is deleted. */
export async function removeSkillCopies(botId: string): Promise<void> {
  if (areTeamAccountsEnabled()) {
    await rm(join(BOT_SKILLS, basename(botId)), { recursive: true, force: true })
  }
}

/** All that is made in it from then on is the bot's to read as well. */
async function openToBot(folder: string): Promise<void> {
  const bot = teamBots().find(({ id }) => id === basename(folder))
  const home = bot && botHomeFolder(bot)
  if (home && !home.startsWith(`${BOT_HOMES}/`)) {
    throw new Error(NOT_MOVED)
  }
  await readyTeamFolder(home)
  const accounts = readFolderAccounts()
  const account = home && accounts ? folderAccountOf(home, accounts)?.account : undefined
  if (account === undefined) {
    throw new Error("This bot's home is not open yet. Try again in a moment.")
  }
  await mkdir(folder, { recursive: true, mode: 0o700 })
  await chmod(dirname(folder), 0o711)
  const rules = `u::rwx,u:${account}:r-x,g::---,o::---,m::r-x`
  const both = `${rules},${rules.replaceAll(/(^|,)/g, '$1d:')}`
  await runAccountCommand(SETFACL, ['--set', both, '--', folder])
  await mkdir(copiesIn(folder), { recursive: true })
}

/** The name says what it is a copy of, so one that is there is complete and up to date. */
async function copyOf(source: string, copies: string): Promise<string> {
  const found = await fingerprintSkillTree(source, { allowSkippedLinks: true })
  if (found.status !== 'ok') {
    throw new Error(`it can't be copied (${found.status})`)
  }
  const name = createHash('sha256').update(`${source}\0${found.stat.fingerprint}`).digest('hex')
  const copy = join(copies, name.slice(0, 32))
  if (!(await stat(copy).catch(() => null))) {
    const fresh = join(copies, `.${randomUUID()}`)
    await mkdir(fresh)
    try {
      await copyFolder(source, join(fresh, basename(source)))
      await rename(fresh, copy)
    } catch (error) {
      await rm(fresh, { recursive: true, force: true })
      throw error
    }
  }
  return join(copy, basename(source))
}

async function copyFolder(from: string, to: string): Promise<void> {
  await mkdir(to)
  for (const { name, isFolder } of await ownEntries(from)) {
    if (isFolder) {
      await copyFolder(join(from, name), join(to, name))
      continue
    }
    // What can't be opened, such as a link that leads out of the project, is left out.
    const file = await openOwnFile(join(from, name)).catch(() => null)
    try {
      if (file) {
        const { mode } = await file.stat()
        const isProgram = (mode & 0o111) !== 0
        await writeFile(join(to, name), await file.readFile(), { mode: isProgram ? 0o755 : 0o644 })
      }
    } finally {
      await file?.close()
    }
  }
}
