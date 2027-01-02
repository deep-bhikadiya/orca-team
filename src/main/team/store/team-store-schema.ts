// Orca Team: the team file's forward-only migrations by `user_version`, each one transaction. Append
// steps; never edit a shipped one.
import type SyncDatabase from '../../sqlite/sync-database'
import type { SqliteMigration } from '../../sqlite/sqlite-schema-write-floor'
import { DEFAULT_ROLE_PERMISSIONS } from './team-permissions'

const TEAM_STORE_V1 = `
  CREATE TABLE roles (
    name TEXT PRIMARY KEY,
    rank INTEGER NOT NULL,
    built_in INTEGER NOT NULL DEFAULT 1
  );
  INSERT INTO roles (name, rank, built_in) VALUES ('owner', 300, 1), ('admin', 200, 1), ('member', 100, 1);

  CREATE TABLE role_permissions (
    role TEXT NOT NULL REFERENCES roles(name) ON DELETE CASCADE,
    permission TEXT NOT NULL,
    PRIMARY KEY (role, permission)
  ) WITHOUT ROWID;

  CREATE TABLE users (
    id TEXT PRIMARY KEY,
    email TEXT NOT NULL COLLATE NOCASE UNIQUE,
    display_name TEXT NOT NULL,
    git_name TEXT,
    git_email TEXT,
    role TEXT NOT NULL REFERENCES roles(name),
    status TEXT NOT NULL CHECK (status IN ('active','suspended','removed')),
    password_hash TEXT,
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL,
    last_sign_in_at INTEGER
  );
  -- At most one owner row; the store keeps it at exactly one once bootstrapped.
  CREATE UNIQUE INDEX users_single_owner ON users(role) WHERE role = 'owner';
  CREATE TRIGGER users_owner_stays_active BEFORE UPDATE OF status ON users
    WHEN NEW.role = 'owner' AND NEW.status <> 'active'
    BEGIN SELECT RAISE(ABORT, 'team_owner_must_stay_active'); END;
  CREATE TRIGGER users_owner_not_deleted BEFORE DELETE ON users
    WHEN OLD.role = 'owner'
    BEGIN SELECT RAISE(ABORT, 'team_owner_cannot_be_deleted'); END;

  CREATE TABLE invites (
    id TEXT PRIMARY KEY,
    token_hash TEXT NOT NULL UNIQUE,
    email TEXT COLLATE NOCASE,
    role TEXT NOT NULL CHECK (role IN ('admin','member')) REFERENCES roles(name),
    created_by TEXT NOT NULL REFERENCES users(id),
    created_at INTEGER NOT NULL,
    expires_at INTEGER NOT NULL,
    redeemed_by TEXT REFERENCES users(id),
    redeemed_at INTEGER,
    revoked_at INTEGER
  );

  CREATE TABLE auth_sessions (
    id TEXT PRIMARY KEY,
    token_hash TEXT NOT NULL UNIQUE,
    user_id TEXT NOT NULL REFERENCES users(id),
    device_id TEXT,
    client_kind TEXT NOT NULL CHECK (client_kind IN ('web','desktop','cli','pairing')),
    label TEXT,
    created_at INTEGER NOT NULL,
    last_seen_at INTEGER NOT NULL,
    expires_at INTEGER NOT NULL,
    revoked_at INTEGER,
    revoked_by TEXT REFERENCES users(id),
    revoke_reason TEXT
  );
  CREATE INDEX auth_sessions_user ON auth_sessions(user_id, revoked_at);

  CREATE TABLE device_links (
    device_id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL REFERENCES users(id),
    label TEXT,
    linked_at INTEGER NOT NULL,
    linked_by TEXT REFERENCES users(id),
    revoked_at INTEGER
  );
  CREATE INDEX device_links_user ON device_links(user_id);

  CREATE TABLE project_access (
    user_id TEXT NOT NULL REFERENCES users(id),
    project_id TEXT NOT NULL,
    level TEXT NOT NULL CHECK (level IN ('view','use','manage')),
    granted_by TEXT REFERENCES users(id),
    granted_at INTEGER NOT NULL,
    PRIMARY KEY (user_id, project_id)
  ) WITHOUT ROWID;

  CREATE TABLE session_access (
    user_id TEXT NOT NULL REFERENCES users(id),
    agent_session_id TEXT NOT NULL,
    level TEXT NOT NULL CHECK (level IN ('view','control')),
    granted_by TEXT REFERENCES users(id),
    granted_at INTEGER NOT NULL,
    PRIMARY KEY (user_id, agent_session_id)
  ) WITHOUT ROWID;

  CREATE TABLE team_settings (
    key TEXT PRIMARY KEY,
    value TEXT NOT NULL,
    updated_at INTEGER NOT NULL,
    updated_by TEXT REFERENCES users(id)
  ) WITHOUT ROWID;

  CREATE TABLE audit_log (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    at INTEGER NOT NULL,
    actor_user_id TEXT,
    actor_device_id TEXT,
    action TEXT NOT NULL,
    target_type TEXT,
    target_id TEXT,
    detail TEXT
  );
  CREATE INDEX audit_log_actor ON audit_log(actor_user_id, id);
  -- Append-only: retention may delete old rows, nothing rewrites them.
  CREATE TRIGGER audit_log_append_only BEFORE UPDATE ON audit_log
    BEGIN SELECT RAISE(ABORT, 'team_audit_log_is_append_only'); END;
`

function applyTeamStoreV1(db: SyncDatabase): void {
  db.exec(TEAM_STORE_V1)
  const insert = db.prepare('INSERT INTO role_permissions (role, permission) VALUES (?, ?)')
  for (const [role, permissions] of Object.entries(DEFAULT_ROLE_PERMISSIONS)) {
    for (const permission of permissions) {
      insert.run(role, permission)
    }
  }
}

/** Who started each terminal, so a member's terminals stay theirs across restarts. A new table: older
 *  builds ignore it, so it does not raise the write floor. */
const TEAM_STORE_V2 = `
  CREATE TABLE terminal_owners (
    handle TEXT PRIMARY KEY,
    user_id TEXT NOT NULL REFERENCES users(id),
    created_at INTEGER NOT NULL
  );
  CREATE INDEX terminal_owners_user ON terminal_owners(user_id);
`

/** Each person's own GitHub connection. The token is sealed by the host's secret store before it is
 *  written; this file never holds it in the clear. */
const TEAM_STORE_V3 = `
  CREATE TABLE user_github (
    user_id TEXT PRIMARY KEY REFERENCES users(id),
    login TEXT NOT NULL,
    sealed_token TEXT NOT NULL,
    scopes TEXT,
    connected_at INTEGER NOT NULL
  );
`

/** Each person's own account number on the server. Numbers are never given to someone else, because
 *  files on disk keep them. */
const TEAM_STORE_V4 = `
  CREATE TABLE user_accounts (
    user_id TEXT PRIMARY KEY REFERENCES users(id),
    uid INTEGER NOT NULL UNIQUE,
    created_at INTEGER NOT NULL
  );
`

/** The account Orca's own work in a project runs under, numbered apart from people. */
const TEAM_STORE_V5 = `
  CREATE TABLE project_accounts (
    project_id TEXT PRIMARY KEY,
    uid INTEGER NOT NULL UNIQUE,
    created_at INTEGER NOT NULL
  );
`

/** Who wrote the last message each chat's agent got; no person when it was an agent's or Orca's own. */
const TEAM_STORE_V6 = `
  CREATE TABLE chat_writers (
    session_id TEXT PRIMARY KEY,
    user_id TEXT REFERENCES users(id),
    written_at INTEGER NOT NULL
  );
`

/** The GitHub repositories people linked to each project. */
const TEAM_STORE_V7 = `
  CREATE TABLE project_github (
    project_id TEXT NOT NULL,
    repo_id INTEGER NOT NULL,
    full_name TEXT NOT NULL,
    linked_as TEXT NOT NULL,
    can_push INTEGER NOT NULL,
    address_start TEXT,
    added_by TEXT NOT NULL REFERENCES users(id),
    added_at INTEGER NOT NULL,
    PRIMARY KEY (project_id, repo_id)
  );
`

/** The pane and project each terminal ran in, so that one which has to start again there stays its person's. */
const TEAM_STORE_V8 = `
  ALTER TABLE terminal_owners ADD COLUMN leaf_id TEXT;
  ALTER TABLE terminal_owners ADD COLUMN project_id TEXT;
  ALTER TABLE terminal_owners ADD COLUMN was_anothers INTEGER NOT NULL DEFAULT 0;
  CREATE INDEX terminal_owners_leaf ON terminal_owners(leaf_id) WHERE leaf_id IS NOT NULL;
`

/** The previews of running apps. `audience`: 'project', or 'everyone' with the link. */
const TEAM_STORE_V9 = `
  CREATE TABLE previews (
    id TEXT PRIMARY KEY,
    project_id TEXT NOT NULL,
    port INTEGER NOT NULL,
    audience TEXT NOT NULL,
    created_by TEXT NOT NULL REFERENCES users(id),
    created_at INTEGER NOT NULL
  );
`

/** A code in every link of a project's previews, for good. A preview also says whose app it shows and where that
 *  ran; the ones from before don't. */
const TEAM_STORE_V10 = `
  CREATE TABLE preview_codes (
    project_id TEXT PRIMARY KEY,
    code TEXT NOT NULL UNIQUE,
    created_at INTEGER NOT NULL
  );
  ALTER TABLE previews ADD COLUMN of_chats INTEGER;
  ALTER TABLE previews ADD COLUMN folder TEXT;
  ALTER TABLE previews ADD COLUMN command_hash TEXT;
`

/** Profile pictures: small square JPEGs, as base64 like they travel. */
const TEAM_STORE_V11 = `
  CREATE TABLE user_pictures (
    user_id TEXT PRIMARY KEY REFERENCES users(id),
    version TEXT NOT NULL,
    jpeg TEXT NOT NULL,
    updated_at INTEGER NOT NULL
  );
  -- Here, so that it also holds while an older server, which knows no pictures, has the file.
  CREATE TRIGGER user_pictures_of_removed AFTER UPDATE OF status ON users WHEN NEW.status = 'removed'
  BEGIN
    DELETE FROM user_pictures WHERE user_id = NEW.id;
  END;
`

/** Whose each bot is, by the project of its home folder: `folder:<id>`. A group of bots has such a home too. Without a
 *  person it was made before anyone noted who made it. */
const TEAM_STORE_V12 = `
  CREATE TABLE bot_homes (
    project_id TEXT PRIMARY KEY,
    user_id TEXT REFERENCES users(id),
    created_at INTEGER NOT NULL
  );
`

export const TEAM_STORE_MIGRATIONS: readonly SqliteMigration[] = [
  { raisesWriteFloor: true, sql: TEAM_STORE_V1, apply: applyTeamStoreV1 },
  { raisesWriteFloor: false, sql: TEAM_STORE_V2, apply: (db) => db.exec(TEAM_STORE_V2) },
  { raisesWriteFloor: false, sql: TEAM_STORE_V3, apply: (db) => db.exec(TEAM_STORE_V3) },
  { raisesWriteFloor: false, sql: TEAM_STORE_V4, apply: (db) => db.exec(TEAM_STORE_V4) },
  { raisesWriteFloor: false, sql: TEAM_STORE_V5, apply: (db) => db.exec(TEAM_STORE_V5) },
  { raisesWriteFloor: false, sql: TEAM_STORE_V6, apply: (db) => db.exec(TEAM_STORE_V6) },
  { raisesWriteFloor: false, sql: TEAM_STORE_V7, apply: (db) => db.exec(TEAM_STORE_V7) },
  { raisesWriteFloor: false, sql: TEAM_STORE_V8, apply: (db) => db.exec(TEAM_STORE_V8) },
  { raisesWriteFloor: false, sql: TEAM_STORE_V9, apply: (db) => db.exec(TEAM_STORE_V9) },
  { raisesWriteFloor: false, sql: TEAM_STORE_V10, apply: (db) => db.exec(TEAM_STORE_V10) },
  { raisesWriteFloor: false, sql: TEAM_STORE_V11, apply: (db) => db.exec(TEAM_STORE_V11) },
  { raisesWriteFloor: false, sql: TEAM_STORE_V12, apply: (db) => db.exec(TEAM_STORE_V12) }
]
