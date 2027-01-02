// Orca Team: the team store calls its worker answers, and their async shape on the calling side.
import type { TeamStore } from './team-store'

export const TEAM_STORE_OPS = [
  'schemaVersion',
  'createUser',
  'getUser',
  'getUserByEmail',
  'getOwner',
  'listUsers',
  'getPasswordHash',
  'updateUserProfile',
  'setPasswordHash',
  'changePassword',
  'recordSignIn',
  'setUserRole',
  'setUserStatus',
  'resetUserAccess',
  'transferOwnership',
  'createInvite',
  'findInviteByTokenHash',
  'listInvites',
  'revokeInvite',
  'redeemInvite',
  'createSession',
  'findActiveSession',
  'touchSession',
  'revokeSession',
  'listSessions',
  'linkDevice',
  'userIdForDevice',
  'revokeDevice',
  'listDevices',
  'permissionsForRole',
  'setRolePermissions',
  'changeRolePermissions',
  'userHasPermission',
  'grantProjectAccess',
  'revokeProjectAccess',
  'listProjectAccess',
  'grantSessionAccess',
  'revokeSessionAccess',
  'listSessionAccess',
  'recordTerminalOwner',
  'listTerminalOwners',
  'recordBotHome',
  'listBotHomes',
  'recordChatWriter',
  'listChatWriters',
  'setUserPicture',
  'removeUserPicture',
  'listUserPictures',
  'linkProjectRepository',
  'unlinkProjectRepository',
  'listProjectRepositories',
  'savePreview',
  'removePreview',
  'listPreviews',
  'ensurePreviewCode',
  'ensureUserAccounts',
  'ensureProjectAccount',
  'listProjectAccounts',
  'setGithubConnection',
  'removeGithubConnection',
  'listGithubConnections',
  'getSetting',
  'listSettings',
  'setSetting',
  'appendAudit',
  'listAudit',
  'pruneAudit'
] as const satisfies readonly (keyof TeamStore)[]

export type TeamStoreOp = (typeof TEAM_STORE_OPS)[number]

/** The store as the main side reaches it: every call answered by the worker. */
export type TeamStoreRemote = {
  [K in TeamStoreOp]: TeamStore[K] extends (...args: infer A) => infer R
    ? (...args: A) => Promise<R>
    : never
}

export function isTeamStoreOp(op: string): op is TeamStoreOp {
  return TEAM_STORE_OPS.some((entry) => entry === op)
}

/** Runs one call the client sent; `TeamStoreRemote` gives each op its own method's arguments. */
export function callTeamStoreOp(
  store: TeamStore,
  op: TeamStoreOp,
  args: readonly unknown[]
): unknown {
  const method: (...args: never[]) => unknown = store[op]
  // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: the args crossed the worker boundary from a TeamStoreRemote call of this same op.
  return method.apply(store, args as never[])
}
