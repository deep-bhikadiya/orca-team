// Orca Team: with separate accounts, the homes of bots and of groups of bots lie beside everyone's projects. In the
// server's own data folder no other account could reach them. Once homes are there, they stay when accounts are
// turned off.
import { readdir } from 'node:fs/promises'
import { isAbsolute, join, relative } from 'node:path'
import { isDefinitiveAbsence } from '#shared/errors/definitive-filesystem-absence'
import { isTeamModeEnabled } from '../is-team-mode'
import { BOT_HOMES, areTeamAccountsEnabled } from './given-files'

type Homes = {
  /** Where Orca itself keeps them. */
  usual: string
  /** What stands in the new place is the bot's home, whatever is in the usual one: an older version of the server, run
   *  in between, makes a folder there again. */
  moved: Set<string>
  /** Still in the usual place, until they move or as they could not be. */
  waiting: Set<string>
}

/** Null where every home is in the usual place. */
let homes: Homes | null = null

/** Once at the start of the server, before anything asks for a home. */
export async function findBotHomes(usual: string): Promise<void> {
  homes = null
  if (!areTeamAccountsEnabled() && (process.platform !== 'linux' || !isTeamModeEnabled())) {
    return
  }
  const [moved, before] = await Promise.all([namesIn(BOT_HOMES), namesIn(usual)])
  if (moved || areTeamAccountsEnabled()) {
    homes = {
      usual,
      moved: new Set(moved),
      waiting: new Set(before?.filter((name) => !moved?.includes(name)))
    }
  }
}

/** Undefined when there is no such folder. */
const namesIn = (folder: string): Promise<string[] | undefined> =>
  readdir(folder).catch((error: unknown) => {
    if (isDefinitiveAbsence(error)) {
      return undefined
    }
    console.warn("[team] could not look for the bots' homes:", error)
    return []
  })

export const hasMoved = (folder: string): boolean => homes?.moved.has(folder) ?? false

export function noteMoved(folder: string): void {
  homes?.moved.add(folder)
  homes?.waiting.delete(folder)
}

/** Where new homes are made. */
export const teamBotsRoot = (usual: string): string => (homes ? BOT_HOMES : usual)

export const teamBotHome = (botsRoot: string, folder: string): string =>
  join(botsRoot === BOT_HOMES && homes?.waiting.has(folder) ? homes.usual : botsRoot, folder)

/** The places whose project group is the one of the bots: an older server's group still names the usual one. */
export const teamBotsRoots = (botsRoot: string): string[] =>
  botsRoot === BOT_HOMES && homes ? [botsRoot, homes.usual] : [botsRoot]

/** Where something in a bot's home is now, if the home it names has been moved; else undefined. */
export function movedBotPath(path: string): string | undefined {
  if (!homes) {
    return undefined
  }
  const within = relative(homes.usual, path)
  const [folder] = within.split('/')
  return folder && !isAbsolute(within) && hasMoved(folder) ? join(BOT_HOMES, within) : undefined
}

/** A conversation keeps the folder it began in, unless that was a bot's home that has moved since. */
export const hasMovedWithBot = (from: string, to: string): boolean => movedBotPath(from) === to
