// Orca Team: a bot's home folder is the bot's. Deleted, renamed or moved on its own, it would leave the bot without one.
import { activeTeamDirectory } from '../authz/team-directory'
import { botHomeProject } from './team-bot-people'

type Row = Record<string, unknown>
const row = (value: unknown): Row =>
  // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: an object, read as optional fields.
  typeof value === 'object' && value !== null ? (value as Row) : {}

const MOVES_OR_RENAMES = ['name', 'folderPath', 'isArchived'] as const

/** Why a member may not make this call on a workspace; undefined when they may. */
export function botHomeRefusal(method: string, params: unknown): string | undefined {
  const { folderWorkspaceId, updates } = row(params)
  const changes =
    method === 'folderWorkspace.delete' ||
    (method === 'folderWorkspace.update' &&
      MOVES_OR_RENAMES.some((field) => row(updates)[field] !== undefined))
  return changes &&
    activeTeamDirectory()?.isBotHome(
      botHomeProject({ folderWorkspaceId: String(folderWorkspaceId) })
    )
    ? "This is a bot's home. Rename or delete the bot instead."
    : undefined
}
