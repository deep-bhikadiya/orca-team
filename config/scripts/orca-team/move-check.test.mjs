import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { orcadSecretStateFileName } from '../../../src/main/orcad/credentials/orcad-secret-key-record'
import {
  deriveOrcadSealingKey,
  orcadSealingKeyCheck,
  sealOrcadSecret
} from '../../../src/main/orcad/credentials/orcad-secret-sealing'

const SCRIPT = resolve(import.meta.dirname, '../../docker/orca-team/move-check.mjs')
const MACHINE_ID = '0123456789abcdef0123456789abcdef'

// Only ever runs in the Linux image.
describe.skipIf(process.platform === 'win32')('what move.sh compares on both computers', () => {
  let root

  const database = (file, sql) => {
    const path = join(root, 'data/profile', file)
    mkdirSync(join(path, '..'), { recursive: true })
    const opened = new DatabaseSync(path)
    opened.exec(sql)
    opened.close()
  }

  const look = () =>
    Object.fromEntries(
      execFileSync(process.execPath, ['--no-warnings', '-', root], { input: readFileSync(SCRIPT) })
        .toString()
        .trim()
        .split('\n')
        .map((line) => line.split('='))
    )

  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), 'orca-team-move-'))
    // Sealed with the server's own code, so that a change to it there fails here.
    const master = Buffer.alloc(32, 7)
    const key = deriveOrcadSealingKey(master, MACHINE_ID)
    mkdirSync(join(root, 'home/.orca'), { recursive: true })
    writeFileSync(join(root, 'home/.orca/machine-id'), `${MACHINE_ID}\n`)
    writeFileSync(
      join(root, 'home/.orca', orcadSecretStateFileName(MACHINE_ID)),
      JSON.stringify({
        version: 1,
        backend: 'host-file',
        key: master.toString('base64'),
        hostBound: true,
        check: orcadSealingKeyCheck(key)
      })
    )
    const token = sealOrcadSecret(key, 'made-up-token').toString('base64')
    database(
      'orca-team/team.db',
      `CREATE TABLE users (id TEXT, status TEXT);
       INSERT INTO users VALUES ('u1', 'active'), ('u2', 'suspended'), ('u3', 'removed');
       CREATE TABLE user_github (user_id TEXT, sealed_token TEXT);
       INSERT INTO user_github VALUES ('u1', '${token}')`
    )
    const projects = [
      { path: '/home/orca/orca/projects/one' },
      { path: '/workspaces/two' },
      { path: '/workspaces/lost' }
    ]
    mkdirSync(join(root, 'home/orca/projects/one'), { recursive: true })
    mkdirSync(join(root, 'workspaces/two'), { recursive: true })
    database(
      'profiles/local-default/profile-state.db',
      `CREATE TABLE profile_state_documents (domain TEXT, payload TEXT);
       INSERT INTO profile_state_documents VALUES ('repos', '${JSON.stringify(projects)}')`
    )
    database(
      'agent-session-domain.db',
      `CREATE TABLE agent_session_records (session_id TEXT);
       INSERT INTO agent_session_records VALUES ('a'), ('b')`
    )
  })

  afterEach(() => rmSync(root, { recursive: true, force: true }))

  it('counts people, projects, chats and the sign-ins that open', () => {
    expect(look()).toEqual({
      people: '2',
      projects: '3',
      folders: '2',
      chats: '2',
      github: '1',
      key: 'fits'
    })
  })

  it('notices a machine ID that is not the one the sign-ins were sealed for', () => {
    writeFileSync(join(root, 'home/.orca/machine-id'), 'f'.repeat(32))
    expect(look()).toMatchObject({ people: '2', github: '0', key: 'does-not-fit' })
  })

  it('answers for a server that nobody has used yet', () => {
    rmSync(join(root, 'data'), { recursive: true })
    expect(look()).toMatchObject({ people: '0', projects: '0', folders: '0', chats: '0' })
  })
})
