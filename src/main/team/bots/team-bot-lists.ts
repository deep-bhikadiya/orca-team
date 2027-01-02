// Orca Team: the lists of bots and groups of bots. Members get their own, the owner and admins all of them, and every
// bot says whose it is.
import type { TeamBotOwner } from '#shared/team/team-bots'
import { activeTeamDirectory, type TeamDirectory } from '../authz/team-directory'

type Row = Record<string, unknown>
const isRow = (value: unknown): value is Row =>
  typeof value === 'object' && value !== null && !Array.isArray(value)
const rows = (value: unknown): Row[] => (Array.isArray(value) ? value.filter(isRow) : [])

const homeOf = (row: Row): string | undefined =>
  typeof row.folderWorkspaceId === 'string' ? `folder:${row.folderWorkspaceId}` : undefined

function ownerOf(row: Row, directory: TeamDirectory, viewer: string | undefined): Row {
  const person = directory.botPerson(homeOf(row))
  return person
    ? {
        ...row,
        teamOwner: {
          id: person.id,
          displayName: person.displayName,
          isYou: person.id === viewer,
          status: person.status
        } satisfies TeamBotOwner
      }
    : row
}

/** Says whose each bot or group in an answer is. */
export function withBotOwners(result: unknown, viewer: string | undefined): unknown {
  const directory = activeTeamDirectory()
  if (!directory || !isRow(result)) {
    return result
  }
  const named = (row: unknown): unknown => (isRow(row) ? ownerOf(row, directory, viewer) : row)
  return Object.fromEntries(
    Object.entries(result).map(([field, value]) => {
      if (field === 'bot' || field === 'group') {
        return [field, named(value)]
      }
      return field === 'bots' || field === 'groups'
        ? [field, Array.isArray(value) ? value.map(named) : value]
        : [field, value]
    })
  )
}

const MAPS = ['needsYou', 'needsYouOthersLast', 'waits', 'unseen', 'chats', 'othersWork'] as const

/** The server's own folders of bots, which a phone shows: those with one of the member's in them. */
function folders(mirror: unknown, ids: readonly string[]): unknown {
  return isRow(mirror)
    ? {
        ...mirror,
        folders: rows(mirror.folders).flatMap((folder) => {
          const keys = (Array.isArray(folder.keys) ? folder.keys : []).filter((key) =>
            ids.some((id) => String(key).includes(id))
          )
          return keys.length > 0 ? [{ ...folder, keys }] : []
        })
      }
    : mirror
}

/** An answer about many bots without other people's: `own` are the ids of the member's bots and groups. */
export function onlyOwnBots(result: unknown, own: ReadonlySet<string>): unknown {
  if (!isRow(result)) {
    return result
  }
  const kept: Row = { ...result }
  for (const field of ['bots', 'groups'] as const) {
    if (Array.isArray(result[field])) {
      kept[field] = rows(result[field]).filter(({ id }) => own.has(String(id)))
    }
  }
  for (const field of MAPS) {
    const map = result[field]
    if (isRow(map)) {
      kept[field] = Object.fromEntries(Object.entries(map).filter(([id]) => own.has(id)))
    }
  }
  if (Array.isArray(result.cards)) {
    kept.cards = rows(result.cards).filter(({ botId }) => own.has(String(botId)))
  }
  if (Array.isArray(result.pairedServerAskBotIds)) {
    kept.pairedServerAskBotIds = result.pairedServerAskBotIds.filter((id) => own.has(String(id)))
  }
  if ('botSidebarFolders' in result) {
    kept.botSidebarFolders = folders(result.botSidebarFolders, [...own])
  }
  return kept
}
