import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { migrateSqliteSchema } from '../../sqlite/sqlite-schema-write-floor'
import SyncDatabase from '../../sqlite/sync-database'
import { TEAM_STORE_MIGRATIONS } from './team-store-schema'
import { TEAM_STORE_SCHEMA_VERSION, TeamStore, teamStoreFile } from './team-store'
import { closeTeamStores, handleTeamStoreRequest } from './team-store-worker-entry'

const HASH_A = 'a'.repeat(64)
const HASH_B = 'b'.repeat(64)
const HASH_C = 'c'.repeat(64)

describe('TeamStore', () => {
  const dirs: string[] = []
  const stores: TeamStore[] = []
  let now = 1_000_000
  const open = (path = ':memory:'): TeamStore => {
    const store = TeamStore.open(path, () => now)
    stores.push(store)
    return store
  }
  const tempDir = (): string => {
    const dir = mkdtempSync(join(tmpdir(), 'orca-team-store-'))
    dirs.push(dir)
    return dir
  }
  afterEach(() => {
    closeTeamStores()
    for (const store of stores.splice(0)) {
      store.dispose()
    }
    for (const dir of dirs.splice(0)) {
      rmSync(dir, { recursive: true, force: true })
    }
    now = 1_000_000
  })

  it('gives each person one account number for good', () => {
    const store = open()
    const owner = store.createUser({ email: 'o@example.com', displayName: 'O', role: 'owner' })
    const first = store.ensureUserAccounts()
    expect(first).toEqual([{ userId: owner.id, uid: 20_001 }])
    now += 1
    const mia = store.createUser({ email: 'm@example.com', displayName: 'M', role: 'member' })
    expect(store.ensureUserAccounts()).toEqual([...first, { userId: mia.id, uid: 20_002 }])
    expect(store.ensureUserAccounts()).toHaveLength(2)
    // Projects are numbered apart from people.
    expect(['a', 'b', 'a'].map((id) => store.ensureProjectAccount(id))).toEqual([
      30_001, 30_002, 30_001
    ])
    expect(store.listProjectAccounts()).toEqual([
      { projectId: 'a', uid: 30_001 },
      { projectId: 'b', uid: 30_002 }
    ])
  })

  it('keeps previews, with who may see each one now', () => {
    const file = join(tempDir(), 'team.db')
    const store = open(file)
    const { id: createdBy } = store.createUser({
      email: 'o@example.com',
      displayName: 'O',
      role: 'owner'
    })
    const app = { ofChats: true, folder: '/work/shop', commandHash: null }
    const shop = { projectId: 'shop', port: 3000, createdBy, createdAt: 5, app }
    store.savePreview({ ...shop, id: 'p-a', audience: 'everyone' })
    store.savePreview({ ...shop, id: 'p-b', audience: 'project' })
    store.savePreview({ ...shop, id: 'p-a', audience: 'project' })
    store.removePreview('p-b')
    store.savePreview({ ...shop, id: 'p-old', createdAt: 6, audience: 'project', app: null })
    expect(open(file).listPreviews()).toEqual([
      { ...shop, id: 'p-a', audience: 'project' },
      { ...shop, id: 'p-old', createdAt: 6, audience: 'project', app: null }
    ])
  })

  it('never changes the code in the links of a project', () => {
    const file = join(tempDir(), 'team.db')
    expect(open(file).ensurePreviewCode('shop', 'aaa')).toBe('aaa')
    const later = open(file)
    expect(later.ensurePreviewCode('shop', 'bbb')).toBe('aaa')
    expect(later.ensurePreviewCode('bank', 'bbb')).toBe('bbb')
  })

  it("keeps each chat's last writer, also when that is nobody", () => {
    const store = open()
    const owner = store.createUser({ email: 'o@example.com', displayName: 'O', role: 'owner' })
    store.recordChatWriter({ sessionId: 'a', userId: owner.id })
    store.recordChatWriter({ sessionId: 'b', userId: owner.id })
    store.recordChatWriter({ sessionId: 'b', userId: null })
    expect(store.listChatWriters()).toEqual([
      { sessionId: 'a', userId: owner.id },
      { sessionId: 'b', userId: null }
    ])
  })

  it('opens beside an existing profile without touching its files, and reopens idempotently', () => {
    const userData = tempDir()
    writeFileSync(join(userData, 'orca-data.json'), '{"keep":true}')
    mkdirSync(join(userData, 'pairing'))
    writeFileSync(join(userData, 'pairing', 'devices.json'), '[1]')

    const path = teamStoreFile(userData)
    expect(path).toBe(join(userData, 'orca-team', 'team.db'))
    const first = TeamStore.open(path)
    const owner = first.createUser({ email: 'Owner@Example.com', displayName: 'O', role: 'owner' })
    first.dispose()

    const again = open(path)
    expect(again.schemaVersion()).toBe(TEAM_STORE_SCHEMA_VERSION)
    expect(again.getOwner()?.id).toBe(owner.id)
    expect(again.permissionsForRole('member')).toEqual([
      'agents.use',
      'projects.use',
      'terminals.use'
    ])
    expect(readFileSync(join(userData, 'orca-data.json'), 'utf8')).toBe('{"keep":true}')
    expect(readFileSync(join(userData, 'pairing', 'devices.json'), 'utf8')).toBe('[1]')
    expect(readdirSync(userData).sort()).toEqual(['orca-data.json', 'orca-team', 'pairing'])
  })

  it('keeps linked repositories in a file that v0.1.10 made and still writes after going back', () => {
    const path = join(tempDir(), 'team.db')
    const v0110 = <T>(work: (db: SyncDatabase, access: string) => T): T => {
      const db = new SyncDatabase(path)
      try {
        return work(db, migrateSqliteSchema(db, TEAM_STORE_MIGRATIONS.slice(0, 5)))
      } finally {
        db.close()
      }
    }
    const addUser = (id: string) => (db: SyncDatabase, access: string) => {
      db.prepare(
        `INSERT INTO users (id, email, display_name, role, status, created_at, updated_at)
         VALUES (?, ?, ?, 'member', 'active', 1, 1)`
      ).run(id, `${id}@x.io`, id)
      return access
    }
    expect(v0110(addUser('mia'))).toBe('current')

    const link = {
      projectId: 'app',
      repoId: 7,
      linkedAs: 'example/old',
      canPush: false,
      addressStart: null,
      addedBy: 'mia'
    }
    const store = TeamStore.open(path, () => now)
    store.linkProjectRepository({ ...link, fullName: 'example/old' })
    store.linkProjectRepository({ ...link, fullName: 'example/app', canPush: true })
    store.linkProjectRepository({ ...link, repoId: 8, fullName: 'example/docs' })
    store.dispose()
    expect(v0110(addUser('tom'))).toBe('newer')

    const again = open(path)
    again.unlinkProjectRepository('app', 8)
    expect(again.listProjectRepositories()).toEqual([
      { ...link, fullName: 'example/app', canPush: true, addedAt: now }
    ])
    expect(again.listUsers().map(({ id }) => id)).toEqual(['mia', 'tom'])
  })

  it('refuses a file a newer build wrote with a raised write floor', () => {
    const path = join(tempDir(), 'team.db')
    TeamStore.open(path).dispose()
    const db = new SyncDatabase(path)
    db.exec(`PRAGMA user_version = ${TEAM_STORE_SCHEMA_VERSION + 1}`)
    db.exec(
      `UPDATE schema_meta SET value = ${TEAM_STORE_SCHEMA_VERSION + 1} WHERE key = 'write_floor'`
    )
    db.close()
    expect(() => TeamStore.open(path)).toThrow(/newer Orca Team/)
  })

  it('keeps exactly one owner and allows many admins', () => {
    const store = open()
    const owner = store.createUser({ email: 'o@x.io', displayName: 'Owner', role: 'owner' })
    expect(() => store.createUser({ email: 'p@x.io', displayName: 'P', role: 'owner' })).toThrow(
      expect.objectContaining({ code: 'owner_exists' })
    )
    const a1 = store.createUser({ email: 'a1@x.io', displayName: 'A1', role: 'admin' })
    const a2 = store.createUser({ email: 'a2@x.io', displayName: 'A2', role: 'admin' })
    expect(store.listUsers().filter((user) => user.role === 'admin')).toHaveLength(2)

    for (const attempt of [
      () => store.setUserStatus(owner.id, 'suspended', a1.id),
      () => store.setUserStatus(owner.id, 'removed', a1.id),
      () => store.setUserRole(owner.id, 'admin'),
      // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: proves the runtime check for an untyped caller.
      () => store.setUserRole(a1.id, 'owner' as 'admin')
    ]) {
      expect(attempt).toThrow()
    }
    expect(store.getOwner()?.id).toBe(owner.id)

    const next = store.transferOwnership(owner.id, a2.id)
    expect(next.role).toBe('owner')
    expect(store.getUser(owner.id)?.role).toBe('admin')
    expect(store.listUsers().filter((user) => user.role === 'owner')).toHaveLength(1)
  })

  it('enforces the owner invariant in SQL as well', () => {
    const path = join(tempDir(), 'team.db')
    const store = open(path)
    const owner = store.createUser({ email: 'o@x.io', displayName: 'O', role: 'owner' })
    const member = store.createUser({ email: 'm@x.io', displayName: 'M', role: 'member' })
    const db = new SyncDatabase(path, { timeout: 1000 })
    try {
      expect(() =>
        db.prepare("UPDATE users SET role = 'owner' WHERE id = ?").run(member.id)
      ).toThrow()
      expect(() =>
        db.prepare("UPDATE users SET status = 'suspended' WHERE id = ?").run(owner.id)
      ).toThrow(/team_owner_must_stay_active/)
      expect(() => db.prepare('DELETE FROM users WHERE id = ?').run(owner.id)).toThrow(
        /team_owner_cannot_be_deleted/
      )
    } finally {
      db.close()
    }
  })

  it('redeems an invite once, before expiry, for its email and role', () => {
    const store = open()
    const owner = store.createUser({ email: 'o@x.io', displayName: 'O', role: 'owner' })
    store.createInvite({
      tokenHash: HASH_A,
      role: 'admin',
      createdBy: owner.id,
      expiresAt: now + 1000,
      email: 'new@x.io'
    })
    expect(() =>
      store.redeemInvite({ tokenHash: HASH_A, email: 'other@x.io', displayName: 'X' })
    ).toThrow(expect.objectContaining({ code: 'invite_unusable' }))
    const user = store.redeemInvite({ tokenHash: HASH_A, email: 'NEW@x.io', displayName: 'New' })
    expect(user).toMatchObject({ email: 'new@x.io', role: 'admin', status: 'active' })
    expect(() =>
      store.redeemInvite({ tokenHash: HASH_A, email: 'new@x.io', displayName: 'New' })
    ).toThrow(expect.objectContaining({ code: 'invite_unusable' }))

    store.createInvite({
      tokenHash: HASH_B,
      role: 'member',
      createdBy: owner.id,
      expiresAt: now + 10
    })
    now += 10
    expect(() =>
      store.redeemInvite({ tokenHash: HASH_B, email: 'late@x.io', displayName: 'Late' })
    ).toThrow(/expired/)
    expect(store.getUserByEmail('late@x.io')).toBeNull()
  })

  it('ends sessions and device links when a member is suspended, reset or removed', () => {
    const store = open()
    const owner = store.createUser({ email: 'o@x.io', displayName: 'O', role: 'owner' })
    const member = store.createUser({
      email: 'm@x.io',
      displayName: 'M',
      role: 'member',
      passwordHash: 'scrypt$hash'
    })
    store.createSession({
      tokenHash: HASH_A,
      userId: member.id,
      clientKind: 'web',
      expiresAt: now + 100
    })
    store.linkDevice({ deviceId: 'device-1', userId: member.id, linkedBy: owner.id })
    store.grantProjectAccess({ userId: member.id, projectId: 'proj-1', level: 'use' })
    expect(store.findActiveSession(HASH_A)?.userId).toBe(member.id)
    expect(store.userIdForDevice('device-1')).toBe(member.id)

    store.setUserStatus(member.id, 'suspended', owner.id)
    expect(store.findActiveSession(HASH_A)).toBeNull()
    expect(store.userIdForDevice('device-1')).toBeNull()
    expect(store.userHasPermission(member.id, 'agents.use')).toBe(false)

    store.setUserStatus(member.id, 'active', owner.id)
    store.createSession({
      tokenHash: HASH_B,
      userId: member.id,
      clientKind: 'desktop',
      expiresAt: now + 100
    })
    store.setUserPicture(member.id, { version: '1', jpeg: 'old' })
    store.setUserPicture(member.id, { version: '2', jpeg: 'new' })
    store.resetUserAccess(member.id, owner.id)
    expect(store.findActiveSession(HASH_B)).toBeNull()
    expect(store.getUser(member.id)?.hasPassword).toBe(false)
    expect(store.listUserPictures([owner.id, member.id])).toEqual([
      { userId: member.id, version: '2', jpeg: 'new' }
    ])

    store.setUserStatus(member.id, 'removed', owner.id)
    expect(store.listUserPictures([member.id])).toEqual([])
    expect(store.listProjectAccess({ userId: member.id })).toEqual([])
    expect(store.listUsers().map((user) => user.id)).toEqual([owner.id])
    expect(() =>
      store.createSession({
        tokenHash: HASH_C,
        userId: member.id,
        clientKind: 'web',
        expiresAt: now + 1
      })
    ).toThrow()
  })

  it('treats expired and revoked sessions as signed out', () => {
    const store = open()
    const owner = store.createUser({ email: 'o@x.io', displayName: 'O', role: 'owner' })
    const session = store.createSession({
      tokenHash: HASH_A,
      userId: owner.id,
      clientKind: 'web',
      expiresAt: now + 5
    })
    now += 5
    expect(store.findActiveSession(HASH_A)).toBeNull()
    store.createSession({
      tokenHash: HASH_B,
      userId: owner.id,
      clientKind: 'cli',
      expiresAt: now + 5
    })
    expect(store.listSessions(owner.id).map((entry) => entry.clientKind)).toEqual(['cli'])
    store.revokeSession(session.id, owner.id, 'admin')
    expect(store.listSessions(null, true)).toHaveLength(2)
  })

  it('keeps the audit log append-only and the owner with every permission', () => {
    const store = open()
    const owner = store.createUser({ email: 'o@x.io', displayName: 'O', role: 'owner' })
    const id = store.appendAudit({
      action: 'member.invite',
      actorUserId: owner.id,
      detail: { role: 'member' }
    })
    expect(store.listAudit()[0]).toMatchObject({
      id,
      action: 'member.invite',
      detail: { role: 'member' }
    })
    // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: proves the runtime check for an untyped caller.
    expect(() => store.setRolePermissions('owner' as 'admin', [])).toThrow(
      expect.objectContaining({ code: 'owner_protected' })
    )
    expect(() => store.setRolePermissions('member', ['root'])).toThrow(/Unknown permission/)
    store.setRolePermissions('admin', ['members.invite'])
    expect(store.userHasPermission(owner.id, 'team.settings.manage')).toBe(true)
  })

  it('answers through the worker request shape with the store refusal code', () => {
    const path = join(tempDir(), 'team.db')
    const call = (op: string, ...args: unknown[]) =>
      handleTeamStoreRequest({ id: 1, path, op, args })
    const created = call('createUser', { email: 'o@x.io', displayName: 'O', role: 'owner' })
    expect(created.ok).toBe(true)
    expect(call('createUser', { email: 'p@x.io', displayName: 'P', role: 'owner' })).toMatchObject({
      ok: false,
      code: 'owner_exists'
    })
    expect(call('dispose')).toMatchObject({ ok: false })
  })
})
