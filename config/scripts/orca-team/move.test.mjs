// Orca Team: move.sh against a stand-in for Docker, for what a real move in orca-team-e2e.yml doesn't reach.
import { spawnSync } from 'node:child_process'
import {
  chmodSync,
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'

const SOURCE = join(import.meta.dirname, '../../docker/orca-team')

// Volumes and containers are files. FAIL names a program that fails, MEANWHILE is run by `compose build`.
const DOCKER = `#!/usr/bin/env bash
echo "$*" >>"$STATE/calls"
case "$1 $2" in
  'info ') ;;
  'info --format') echo "\${PROCESSOR:-aarch64}" ;;
  'image inspect') if [ "$3" = --format ]; then echo arm64; else [ -e "$STATE/built" ]; fi ;;
  'volume inspect') [ -e "$STATE/volumes/$3" ] ;;
  'volume rm') shift 2; cd "$STATE/volumes" && rm "$@" ;;
  'container inspect') [ -e "$STATE/containers/$3" ] ;;
  'create --name') [ ! -e "$STATE/containers/$3" ] && touch "$STATE/containers/$3" ;;
  'rm '*) rm -f "$STATE/containers/\${!#}" ;;
  'compose config') cat "$STATE/config" ;;
  'compose build') touch "$STATE/built"; eval "\${MEANWHILE:-}" ;;
  'compose create') touch "$STATE/volumes/team_home" "$STATE/volumes/team_data" "$STATE/volumes/team_workspaces" ;;
  'compose ps') [ ! -e "$STATE/running" ] || echo id ;;
  'compose stop' | 'compose down') rm -f "$STATE/running" ;;
  'compose up') touch "$STATE/running" ;;
  'run '*)
    while [ $# -gt 0 ] && [ "$1" != --entrypoint ]; do shift; done
    program="$2" image="$3"; shift 3
    [ "$program" != tini ] || program="$3"
    echo "$image $program" >>"$STATE/programs"
    [ "$program" != "\${FAIL:-}" ] || { [ "$program" != du ] || echo '100 /server'; exit 1; }
    case "$program" in
      du) echo '100 /server' ;;
      df) printf 'head\\nx 9 9 99999999 9 x\\n' ;;
      node) cat >/dev/null; printf 'people=2\\nprojects=1\\nfolders=1\\nchats=0\\ngithub=0\\nkey=fits\\n' ;;
      bash) cat >/dev/null; eval "\${MEANWHILE:-}"; echo packed | gzip ;;
      tar) cat >/dev/null ;;
      sh) touch "$STATE/moved" ;;
      test) [ -e "$STATE/moved" ] ;;
      rm) rm -f "$STATE/moved" ;;
    esac ;;
esac
`
const RELEASE = `ORCA_TEAM_VERSION=test
ORCA_TEAM_SERVER_URL=https://example.com/arm64
ORCA_TEAM_SERVER_SHA256=1
`
const RELEASE_X64 =
  'ORCA_TEAM_SERVER_URL_X64=https://example.com/x64\nORCA_TEAM_SERVER_SHA256_X64=2\n'
const CONFIG = `name: team
services:
  aaa-tunnel:
    image: someone/tunnel
  orca:
    image: orca-team-server:test
    volumes:
      - type: volume
        source: home
        target: /home/orca
      - type: volume
        source: data
        target: /data
      - type: volume
        source: workspaces
        target: /workspaces
volumes:
  data:
    name: team_data
`

describe.skipIf(process.platform === 'win32')('move.sh', () => {
  let root, state, folder

  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), 'orca-team-move-'))
    state = join(root, 'state')
    folder = join(root, 'orca-team-docker')
    for (const path of ['bin', 'state/volumes', 'state/containers']) {
      mkdirSync(join(root, path), { recursive: true })
    }
    cpSync(join(SOURCE, 'move.sh'), join(folder, 'move.sh'))
    cpSync(join(SOURCE, 'move-check.mjs'), join(folder, 'move-check.mjs'))
    writeFileSync(join(folder, '.env'), `${RELEASE}ORCA_TEAM_PORT=6768\n`)
    writeFileSync(join(state, 'config'), CONFIG)
    writeFileSync(join(root, 'bin/docker'), DOCKER)
    chmodSync(join(root, 'bin/docker'), 0o755)
    // pack also asks this computer how much space is free.
    writeFileSync(join(root, 'bin/df'), "#!/bin/sh\nprintf 'head\\nx 9 9 99999999 9 x\\n'\n")
    chmodSync(join(root, 'bin/df'), 0o755)
  })
  afterEach(() => rmSync(root, { recursive: true, force: true }))

  const move = (args, env = {}) => {
    const result = spawnSync('bash', [join(folder, 'move.sh'), ...args], {
      cwd: folder,
      encoding: 'utf8',
      timeout: 20_000,
      env: {
        ...process.env,
        PATH: `${join(root, 'bin')}:${process.env.PATH}`,
        STATE: state,
        ...env
      }
    })
    return { status: result.status, output: result.stdout + result.stderr }
  }
  const volumes = () => readdirSync(join(state, 'volumes'))
  const setUpServer = () => {
    for (const name of ['home', 'data', 'workspaces']) {
      writeFileSync(join(state, 'volumes', `team_${name}`), '')
    }
    writeFileSync(join(state, 'running'), '')
  }
  const preparePacked = () => {
    writeFileSync(
      join(folder, '.moved'),
      'people=2\nprojects=1\nfolders=1\nchats=0\ngithub=0\nkey=fits\nprocessor=arm64\nkilobytes=100\n'
    )
    expect(
      spawnSync('bash', ['-c', `echo packed | gzip >"${join(root, 'm.tar.gz')}"`]).status
    ).toBe(0)
  }

  it('packs next to the folder, although files go away meanwhile and there is another service', () => {
    setUpServer()
    const packed = move(['pack', '../m.tar.gz', '--yes'], { FAIL: 'du' })
    expect(packed.output).toContain('Packed: ')
    expect(packed.status).toBe(0)
    expect(existsSync(join(root, 'm.tar.gz'))).toBe(true)
    expect(readFileSync(join(state, 'programs'), 'utf8')).not.toContain('someone/tunnel')
    // The mark that keeps the server off comes before the packing.
    expect(readFileSync(join(state, 'programs'), 'utf8')).toMatch(/ sh\n[^]* bash\n/)
    expect(packed.output).not.toContain('copy them yourself')
  })

  it('names what a team added to the Compose files and the file leaves out', () => {
    setUpServer()
    writeFileSync(
      join(state, 'config'),
      CONFIG.replace(
        'volumes:\n  data:',
        `      - type: bind\n        source: /big/repos\n        target: /workspaces/repos\n      - type: bind\n        source: ${folder}/own\n        target: /own\n      - type: tmpfs\n        target: /scratch\n    secrets:\n      - source: key\n        target: /run/secrets/key\nvolumes:\n  data:`
      )
    )
    const packed = move(['pack', '../m.tar.gz', '--yes'])
    expect(packed.output).toContain('/big/repos (/workspaces/repos in the container)')
    expect(packed.output).not.toMatch(/\/(own|scratch|run\/secrets\/key) in the container/)
  })

  it('sets the server up, and takes only its own volumes away when a step fails', () => {
    preparePacked()
    writeFileSync(join(state, 'volumes/team_cache'), '')
    const failed = move(['unpack', '../m.tar.gz', '--port', '6770'], { FAIL: 'tar' })
    expect(failed.status).toBe(1)
    expect(failed.output).toContain('what it had set up here was removed')
    expect(volumes()).toEqual(['team_cache'])
    expect(readFileSync(join(folder, '.env'), 'utf8')).not.toContain('6770')
    expect(readdirSync(join(state, 'containers'))).toEqual([])

    const done = move(['unpack', '../m.tar.gz', '--port', '6769'])
    expect(done.output).toContain('The server runs on this computer now')
    expect(done.status).toBe(0)
    expect(readdirSync(join(state, 'containers'))).toEqual([])
    expect(readFileSync(join(folder, '.env'), 'utf8')).toContain('ORCA_TEAM_PORT=6769')
  })

  it('leaves a server alone that another run set up while this one was building', () => {
    preparePacked()
    const MEANWHILE = 'touch "$STATE/volumes/team_home" "$STATE/volumes/team_data" "$STATE/running"'
    const refused = move(['unpack', '../m.tar.gz'], { MEANWHILE })
    expect(refused.status).toBe(1)
    expect(refused.output).toContain('It was left alone')
    expect(volumes().sort()).toEqual(['team_data', 'team_home'])
    expect(existsSync(join(state, 'running'))).toBe(true)
  })

  it('waits for nobody else who is unpacking', () => {
    preparePacked()
    writeFileSync(join(state, 'containers/team-unpacking'), '')
    const refused = move(['unpack', '../m.tar.gz'])
    expect(refused.status).toBe(1)
    expect(refused.output).toContain('Another move.sh is setting up a server here')
    expect(volumes()).toEqual([])
    expect(existsSync(join(state, 'containers/team-unpacking'))).toBe(true)
  })

  it('refuses a port that does not exist before it saves it', () => {
    preparePacked()
    expect(move(['unpack', '../m.tar.gz', '--port', '67688']).status).toBe(1)
    expect(readFileSync(join(folder, '.env'), 'utf8')).toContain('ORCA_TEAM_PORT=6768\n')
  })

  it('moves to another type of processor, if the release has a server for it', () => {
    preparePacked()
    // As in a server that was updated from a release that had only one type.
    const env = { PROCESSOR: 'x86_64' }
    writeFileSync(join(folder, '.env.example'), RELEASE)
    const refused = move(['unpack', '../m.tar.gz'], env)
    expect(refused.status).toBe(1)
    expect(refused.output).toContain("nothing for this computer's processor (amd64)")
    expect(volumes()).toEqual([])

    writeFileSync(join(folder, '.env.example'), RELEASE + RELEASE_X64)
    const done = move(['unpack', '../m.tar.gz'], env)
    expect(done.output).toContain('another type of processor (amd64, not arm64)')
    expect(done.status).toBe(0)
    expect(readFileSync(join(folder, '.env'), 'utf8')).toContain(RELEASE_X64)
  })

  it('gives no file when somebody goes on with the old server meanwhile', () => {
    setUpServer()
    const packed = move(['pack', '../m.tar.gz', '--yes'], {
      MEANWHILE: `${join(folder, 'move.sh')} undo >/dev/null`
    })
    expect(packed.status).toBe(1)
    expect(packed.output).toContain('Somebody started the server again')
    expect(packed.output).not.toContain('can be off now')
    expect(readdirSync(root).filter((name) => name.includes('m.tar.gz'))).toEqual([])
    expect(existsSync(join(state, 'running'))).toBe(true)
  })

  it('undoes a pack, but does not stop a server that was never packed', () => {
    setUpServer()
    const refused = move(['undo'])
    expect(refused.status).toBe(1)
    expect(refused.output).toContain('was not packed')
    expect(readFileSync(join(state, 'calls'), 'utf8')).not.toContain('compose stop')

    expect(move(['pack', '../m.tar.gz', '--yes']).status).toBe(0)
    expect(existsSync(join(state, 'moved'))).toBe(true)
    expect(move(['undo']).output).toContain('The server runs here again')
    expect(existsSync(join(state, 'moved'))).toBe(false)
    expect(existsSync(join(state, 'running'))).toBe(true)
  })
})
