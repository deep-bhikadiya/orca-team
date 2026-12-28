// Says what is in a stopped server's volumes, so that move.sh can compare both ends of a move. It runs in
// the image, as the server's own account, with the volumes under the folder it is given.
import { createDecipheriv, createHash, createHmac, hkdfSync } from 'node:crypto'
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'

const root = process.argv[2]
const profile = join(root, 'data/profile')

function rows(file, sql) {
  const path = join(profile, file)
  if (!existsSync(path)) {
    return []
  }
  const database = new DatabaseSync(path)
  try {
    return database.prepare(sql).all()
  } finally {
    database.close()
  }
}

/** The key that seals saved sign-ins, or null when it doesn't belong to the machine ID beside it. The
 *  server would then make a new key without a word, and open none of them. Same steps as
 *  src/main/orcad/credentials/orcad-secret-key-resolution.ts. */
function sealingKey() {
  try {
    const folder = join(root, 'home/.orca')
    const machineId = readFileSync(join(folder, 'machine-id'), 'utf8').trim()
    const tag = createHash('sha256').update(machineId).digest('hex').slice(0, 16)
    const record = JSON.parse(readFileSync(join(folder, `orcad-secret-store-${tag}.json`), 'utf8'))
    const key = Buffer.from(
      hkdfSync(
        'sha256',
        Buffer.from(record.key, 'base64'),
        record.hostBound ? machineId : '',
        'orca-headless-secret-store/v1',
        32
      )
    )
    const check = createHmac('sha256', key).update('orca-headless-secret-store/check').digest('hex')
    return check === record.check ? key : null
  } catch {
    return null
  }
}

/** Whether a saved sign-in opens: 4 bytes that mark it, 12 of nonce, 16 of tag, then the text. */
function opens(key, sealed) {
  try {
    const bytes = Buffer.from(sealed, 'base64')
    const decipher = createDecipheriv('aes-256-gcm', key, bytes.subarray(4, 16))
    decipher.setAAD(bytes.subarray(0, 4))
    decipher.setAuthTag(bytes.subarray(16, 32))
    decipher.update(bytes.subarray(32))
    decipher.final()
    return true
  } catch {
    return false
  }
}

/** Where a path that the server uses is while its volumes are here. */
function placeOf(path) {
  return join(root, path.replace(/^\/home\/orca(?=\/|$)/, '/home'))
}

const key = sealingKey()
const [repos] = rows(
  'profiles/local-default/profile-state.db',
  "SELECT payload FROM profile_state_documents WHERE domain = 'repos'"
)
const projects = repos ? JSON.parse(repos.payload) : []
const found = {
  people: rows('orca-team/team.db', "SELECT id FROM users WHERE status <> 'removed'").length,
  projects: projects.length,
  folders: projects.filter((project) => existsSync(placeOf(project.path))).length,
  chats: rows('agent-session-domain.db', 'SELECT session_id FROM agent_session_records').length,
  github: rows('orca-team/team.db', 'SELECT sealed_token FROM user_github').filter(
    (row) => key && opens(key, row.sealed_token)
  ).length,
  key: key ? 'fits' : 'does-not-fit'
}
for (const [name, value] of Object.entries(found)) {
  console.log(`${name}=${value}`)
}
