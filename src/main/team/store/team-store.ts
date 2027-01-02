// Orca Team: the team store. One SQLite file under userData (orca-team/team.db) that only this module
// writes; opening it never touches any other profile data. Its SQL runs in the team store worker.
import { mkdirSync } from 'node:fs'
import { dirname, join } from 'node:path'
import SyncDatabase from '../../sqlite/sync-database'
import { hardenSqliteDatabaseFiles } from '../../sqlite/harden-database-files'
import { migrateSqliteSchema, sqliteSchemaAccess } from '../../sqlite/sqlite-schema-write-floor'
import type { TeamPermission } from './team-permissions'
import * as auth from './team-store-auth'
import { type TeamBotHome, listBotHomes, recordBotHome } from './team-store-bot-homes'
import { type TeamChatWriter, listChatWriters, recordChatWriter } from './team-store-chat-writers'
import { TeamStoreError } from './team-store-error'
import {
  ensureProjectAccount,
  ensureUserAccounts,
  listProjectAccounts
} from './team-store-accounts'
import * as grants from './team-store-grants'
import * as terminals from './team-store-terminals'
import * as pictures from './team-store-pictures'
import * as previews from './team-store-previews'
import * as projectGithub from './team-store-project-github'
import { TEAM_STORE_MIGRATIONS } from './team-store-schema'
import type {
  TeamProjectAccessLevel,
  TeamRole,
  TeamSessionAccessLevel,
  TeamUserStatus
} from './team-store-types'
import * as users from './team-store-users'

export const TEAM_STORE_SCHEMA_VERSION = TEAM_STORE_MIGRATIONS.length

export function teamStoreFile(userDataPath: string): string {
  return join(userDataPath, 'orca-team', 'team.db')
}

export class TeamStore {
  private constructor(
    private readonly db: SyncDatabase,
    private readonly clock: () => number
  ) {}

  static open(path: string, clock: () => number = Date.now): TeamStore {
    if (path !== ':memory:') {
      mkdirSync(dirname(path), { recursive: true, mode: 0o700 })
    }
    const db = new SyncDatabase(path, { timeout: 5000 })
    try {
      // A newer build's file that this one may not write: refuse before WAL or migrations touch it.
      if (sqliteSchemaAccess(db, TEAM_STORE_SCHEMA_VERSION) === 'read-only') {
        throw new TeamStoreError(
          'schema_too_new',
          'The team store was written by a newer Orca Team; update this build.'
        )
      }
      db.exec(`
        PRAGMA journal_mode = WAL;
        PRAGMA synchronous = NORMAL;
        PRAGMA foreign_keys = ON;
      `)
      migrateSqliteSchema(db, TEAM_STORE_MIGRATIONS)
      hardenSqliteDatabaseFiles(path)
    } catch (error) {
      db.close()
      throw error
    }
    return new TeamStore(db, clock)
  }

  dispose(): void {
    this.db.close()
  }

  shrinkMemory(): void {
    this.db.pragma('shrink_memory')
  }

  schemaVersion(): number {
    return Number(this.db.pragma('user_version', { simple: true }) ?? 0)
  }

  // Users and roles
  createUser(input: users.TeamUserInput) {
    return users.createUser(this.db, input, this.clock())
  }
  getUser(id: string) {
    return users.getUser(this.db, id)
  }
  getUserByEmail(email: string) {
    return users.getUserByEmail(this.db, email)
  }
  getOwner() {
    return users.getOwner(this.db)
  }
  listUsers(includeRemoved = false) {
    return users.listUsers(this.db, includeRemoved)
  }
  getPasswordHash(id: string) {
    return users.getPasswordHash(this.db, id)
  }
  updateUserProfile(id: string, patch: users.TeamUserProfilePatch) {
    return users.updateUserProfile(this.db, id, patch, this.clock())
  }
  setPasswordHash(id: string, passwordHash: string | null) {
    users.setPasswordHash(this.db, id, passwordHash, this.clock())
  }
  changePassword(id: string, fromHash: string, toHash: string, keepDeviceId: string | null) {
    return users.changePassword(this.db, id, { fromHash, toHash, keepDeviceId }, this.clock())
  }
  recordSignIn(id: string) {
    users.recordSignIn(this.db, id, this.clock())
  }
  setUserRole(id: string, role: Exclude<TeamRole, 'owner'>) {
    return users.setUserRole(this.db, id, role, this.clock())
  }
  setUserStatus(id: string, status: TeamUserStatus, actorId: string | null) {
    return users.setUserStatus(this.db, id, status, actorId, this.clock())
  }
  resetUserAccess(id: string, actorId: string | null, passwordHash?: string) {
    return users.resetUserAccess(this.db, id, actorId, this.clock(), passwordHash)
  }
  transferOwnership(fromId: string, toId: string) {
    return users.transferOwnership(this.db, fromId, toId, this.clock())
  }

  // Invites, sessions and devices
  createInvite(input: auth.TeamInviteInput) {
    return auth.createInvite(this.db, input, this.clock())
  }
  findInviteByTokenHash(tokenHash: string) {
    return auth.findInviteByTokenHash(this.db, tokenHash)
  }
  listInvites(includeClosed = false) {
    return auth.listInvites(this.db, includeClosed)
  }
  revokeInvite(id: string) {
    auth.revokeInvite(this.db, id, this.clock())
  }
  redeemInvite(redemption: auth.TeamInviteRedemption) {
    return auth.redeemInvite(this.db, redemption, this.clock())
  }
  createSession(input: auth.TeamSessionInput) {
    return auth.createSession(this.db, input, this.clock())
  }
  findActiveSession(tokenHash: string) {
    return auth.findActiveSession(this.db, tokenHash, this.clock())
  }
  touchSession(id: string) {
    auth.touchSession(this.db, id, this.clock())
  }
  revokeSession(id: string, actorId: string | null, reason: string) {
    auth.revokeSession(this.db, id, actorId, reason, this.clock())
  }
  listSessions(userId: string | null = null, includeEnded = false) {
    return auth.listSessions(this.db, userId, this.clock(), includeEnded)
  }
  linkDevice(input: Parameters<typeof auth.linkDevice>[1]) {
    return auth.linkDevice(this.db, input, this.clock())
  }
  userIdForDevice(deviceId: string) {
    return auth.userIdForDevice(this.db, deviceId)
  }
  revokeDevice(deviceId: string) {
    auth.revokeDevice(this.db, deviceId, this.clock())
  }
  listDevices(userId: string | null = null) {
    return auth.listDevices(this.db, userId)
  }

  // Permissions, grants, settings and audit
  permissionsForRole(role: TeamRole) {
    return grants.permissionsForRole(this.db, role)
  }
  setRolePermissions(role: Exclude<TeamRole, 'owner'>, permissions: readonly string[]) {
    return grants.setRolePermissions(this.db, role, permissions)
  }
  changeRolePermissions(
    role: Exclude<TeamRole, 'owner'>,
    permissions: readonly TeamPermission[],
    allowed: boolean
  ) {
    return grants.changeRolePermissions(this.db, role, permissions, allowed)
  }
  userHasPermission(userId: string, permission: TeamPermission) {
    return grants.userHasPermission(this.db, userId, permission)
  }
  grantProjectAccess(input: {
    userId: string
    projectId: string
    level: TeamProjectAccessLevel
    grantedBy?: string | null
  }) {
    return grants.grantProjectAccess(this.db, input, this.clock())
  }
  revokeProjectAccess(userId: string, projectId: string) {
    grants.revokeProjectAccess(this.db, userId, projectId)
  }
  listProjectAccess(filter: { userId?: string; projectId?: string } = {}) {
    return grants.listProjectAccess(this.db, filter)
  }
  grantSessionAccess(input: {
    userId: string
    agentSessionId: string
    level: TeamSessionAccessLevel
    grantedBy?: string | null
  }) {
    return grants.grantSessionAccess(this.db, input, this.clock())
  }
  revokeSessionAccess(userId: string, agentSessionId: string) {
    grants.revokeSessionAccess(this.db, userId, agentSessionId)
  }
  listSessionAccess(filter: { userId?: string; agentSessionId?: string } = {}) {
    return grants.listSessionAccess(this.db, filter)
  }
  recordTerminalOwner(input: terminals.TeamTerminalStart) {
    return terminals.recordTerminalOwner(this.db, input, this.clock())
  }
  listTerminalOwners() {
    return terminals.listTerminalOwners(this.db)
  }
  recordBotHome(input: TeamBotHome) {
    recordBotHome(this.db, input, this.clock())
  }
  listBotHomes() {
    return listBotHomes(this.db)
  }
  recordChatWriter(input: TeamChatWriter) {
    recordChatWriter(this.db, input, this.clock())
  }
  listChatWriters() {
    return listChatWriters(this.db)
  }
  setUserPicture(userId: string, picture: pictures.TeamPictureImage) {
    pictures.setUserPicture(this.db, userId, picture, this.clock())
  }
  removeUserPicture(userId: string) {
    pictures.removeUserPicture(this.db, userId)
  }
  listUserPictures(userIds: readonly string[]) {
    return pictures.listUserPictures(this.db, userIds)
  }
  linkProjectRepository(link: Omit<projectGithub.LinkedRepository, 'addedAt'>) {
    projectGithub.linkProjectRepository(this.db, link, this.clock())
  }
  unlinkProjectRepository(projectId: string, repoId: number) {
    projectGithub.unlinkProjectRepository(this.db, projectId, repoId)
  }
  listProjectRepositories() {
    return projectGithub.listProjectRepositories(this.db)
  }
  savePreview(preview: previews.StoredPreview) {
    previews.savePreview(this.db, preview)
  }
  removePreview(id: string) {
    previews.removePreview(this.db, id)
  }
  listPreviews() {
    return previews.listPreviews(this.db)
  }
  ensurePreviewCode(projectId: string, fresh: string) {
    return previews.ensurePreviewCode(this.db, projectId, fresh)
  }
  ensureUserAccounts() {
    return ensureUserAccounts(this.db, this.clock())
  }
  ensureProjectAccount(projectId: string) {
    return ensureProjectAccount(this.db, projectId, this.clock())
  }
  listProjectAccounts() {
    return listProjectAccounts(this.db)
  }
  setGithubConnection(input: Omit<grants.TeamGithubConnection, 'connectedAt'>) {
    return grants.setGithubConnection(this.db, input, this.clock())
  }
  removeGithubConnection(userId: string) {
    return grants.removeGithubConnection(this.db, userId)
  }
  listGithubConnections() {
    return grants.listGithubConnections(this.db)
  }
  getSetting(key: string) {
    return grants.getSetting(this.db, key)
  }
  listSettings() {
    return grants.listSettings(this.db)
  }
  setSetting(key: string, value: unknown, updatedBy: string | null) {
    return grants.setSetting(this.db, key, value, updatedBy, this.clock())
  }
  appendAudit(input: grants.TeamAuditInput) {
    return grants.appendAudit(this.db, input, this.clock())
  }
  listAudit(options: { limit?: number; beforeId?: number; personId?: string } = {}) {
    return grants.listAudit(this.db, options)
  }
  pruneAudit(before: number) {
    return grants.pruneAudit(this.db, before)
  }
}
