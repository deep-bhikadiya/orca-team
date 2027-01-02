// Orca Team: who did what and when, for people who may read it. Ids are turned into names here, so a
// reader needs no other permission to understand an entry.
import { formatAgentTypeLabel } from '#shared/agent-status/presentation/agent-type-label'
import type { TeamActivityEntry, TeamActivityPage } from '../../../shared/team/team-records'
import type { TeamStoreRemote } from '../store/team-store-ops'
import type { TeamAuditEntry, TeamUser } from '../store/team-store-types'
import { TeamAdminError } from './team-admin-service'

export const TEAM_ACTIVITY_PAGE = 50

type Named = { id: string | null; name: string }

export async function listTeamActivity(
  store: TeamStoreRemote,
  actor: TeamUser,
  options: { beforeId?: number; userId?: string }
): Promise<TeamActivityPage> {
  if (actor.status !== 'active' || !(await store.userHasPermission(actor.id, 'team.audit.read'))) {
    throw new TeamAdminError('forbidden', 'You do not have permission to do that.')
  }
  const [entries, users, devices, sessions, invites] = await Promise.all([
    store.listAudit({
      limit: TEAM_ACTIVITY_PAGE + 1,
      beforeId: options.beforeId,
      personId: options.userId
    }),
    store.listUsers(true),
    store.listDevices(),
    store.listSessions(null, true),
    store.listInvites(true)
  ])
  const names = new Map(users.map((user) => [user.id, user.displayName]))
  const person = (id: string | null | undefined): Named | null => {
    const name = id ? names.get(id) : undefined
    return id && name !== undefined ? { id, name } : null
  }
  const targets: Record<string, (id: string) => Named | null> = {
    user: person,
    device: (id) => person(devices.find((device) => device.deviceId === id)?.userId),
    session: (id) => person(sessions.find((session) => session.id === id)?.userId),
    invite: (id) => {
      const email = invites.find((invite) => invite.id === id)?.email
      return email ? { id: null, name: email } : null
    },
    agent: (id) => ({ id: null, name: formatAgentTypeLabel(id) })
  }
  const view = (entry: TeamAuditEntry): TeamActivityEntry => ({
    id: entry.id,
    at: entry.at,
    action: entry.action,
    actor: person(entry.actorUserId),
    target:
      entry.targetType && entry.targetId
        ? (targets[entry.targetType]?.(entry.targetId) ?? null)
        : null,
    detail: detailOf(entry.detail)
  })
  return {
    entries: entries.slice(0, TEAM_ACTIVITY_PAGE).map(view),
    more: entries.length > TEAM_ACTIVITY_PAGE,
    people: users.map((user) => ({ id: user.id, name: user.displayName }))
  }
}

// Only what the sentences need: entries also hold terminal handles, and may hold more later.
const SHOWN_DETAIL = new Set([
  'role',
  'to',
  'level',
  'projectId',
  'login',
  'repository',
  'permission',
  'allowed',
  'port',
  'audience',
  'agent',
  'models',
  'efforts',
  'speeds'
])

function detailOf(detail: unknown): Record<string, unknown> {
  return typeof detail === 'object' && detail !== null
    ? Object.fromEntries(Object.entries(detail).filter(([key]) => SHOWN_DETAIL.has(key)))
    : {}
}
