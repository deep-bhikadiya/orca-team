// Team mode is one call where a server is made and one wrapper where its web pages are served. If a sync
// adds a second way to do either, both hooks are still in place and that server runs as stock Orca.
import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { beforeAll, expect, it } from 'vitest'
import { isTestOnlySourcePath } from '../../../config/scripts/static-analysis/process-boundaries/test-only-source-path.mjs'

const ROOT = resolve(__dirname, '../../..')
const COMMENTS = /\/\*[\s\S]*?\*\/|^\s*\/\/.*$/gm
const WORDS = [
  'new OrcaRuntimeRpcServer(',
  'extends OrcaRuntimeRpcServer',
  'new TeamRuntimeRpcServer(',
  'createStaticWebClientHandler(',
  'serveSelectedOrcadRuntime(',
  'superviseServeService(',
  'loadSupervisedOrcadUpdate(',
  "'--serve',"
] as const

/** The code of every shipped file that has one of the words. */
const code = new Map<string, string>()

beforeAll(() => {
  const words = WORDS.flatMap((word) => ['-e', word])
  const args = ['grep', '--untracked', '-lF', ...words, '--', 'src/main', 'src/cli', 'src/shared']
  for (const file of execFileSync('git', args, { cwd: ROOT, encoding: 'utf8' }).split('\n')) {
    if (/\.[cm]?[jt]s$/.test(file) && !isTestOnlySourcePath(file) && !file.includes('/testing/')) {
      code.set(file, readFileSync(join(ROOT, file), 'utf8').replace(COMMENTS, ''))
    }
  }
})

const filesWith = (...words: (typeof WORDS)[number][]): string[] =>
  [...code]
    .filter(([, text]) => words.some((word) => text.includes(word)))
    .map(([file]) => file)
    .toSorted()
const without = (needs: RegExp, files: string[]): string[] =>
  files.filter((file) => !needs.test(code.get(file) ?? ''))

// Every list below is written by hand on purpose: a new file fails until somebody has decided about it.

it("makes every server with the team's server class, and turns team mode on there", () => {
  expect(
    filesWith('new OrcaRuntimeRpcServer(', 'extends OrcaRuntimeRpcServer'),
    'This makes a server without team mode. Use TeamRuntimeRpcServer and call startOrcaTeamMode.'
  ).toEqual(['src/main/team/team-runtime-rpc-server.ts'])

  const servers = filesWith('new TeamRuntimeRpcServer(')
  expect(servers).toEqual([
    // `orca serve` on orcad, and in Electron.
    'src/main/orcad/host-runtime/orcad-runtime-rpc.ts',
    'src/main/startup/runtime-startup/main-process-runtime-launch.ts'
  ])
  expect(
    without(/\bstartOrcaTeamMode\(\s*\w/, servers),
    'These servers never turn team mode on: call startOrcaTeamMode before start().'
  ).toEqual([])
})

it("lets the team's pages answer first on every address that serves the web client", () => {
  const pages = without(
    /function createStaticWebClientHandler\(/,
    filesWith('createStaticWebClientHandler(')
  )
  expect(pages).toEqual(['src/main/runtime/rpc/transports/websocket/ws-transport.ts'])
  expect(
    without(/withTeamHttpRoutes\([^;]*?\bcreateStaticWebClientHandler\(/, pages),
    'Wrap this listener in withTeamHttpRoutes, or nobody can sign in there.'
  ).toEqual([])
  expect(
    without(/new WebSocketServer\(\{[^}]*\}\)\s*takeTeamUpgrades\(/, pages),
    'Call takeTeamUpgrades right after this listener gets its WebSocketServer, or previews of apps lose live reload.'
  ).toEqual([])
})

it('starts servers from the command line only behind the check of the account and its keys', () => {
  const starts = filesWith(
    'serveSelectedOrcadRuntime(',
    'superviseServeService(',
    'loadSupervisedOrcadUpdate(',
    "'--serve',"
  )
  expect(
    starts.filter((file) => file.startsWith('src/cli/')),
    'A new way to start the server from the command line has to call runTeamServePreflight first.'
  ).toEqual([
    'src/cli/runtime/launch.ts',
    // Exports the profile's data once and ends; it serves nobody.
    'src/cli/runtime/profile/profile-state-recovery-launch.ts',
    // The two functions that launch.ts calls.
    'src/cli/runtime/serve/startup/serve-orcad-launch.ts',
    'src/cli/runtime/serve/supervision/serve-supervised-service.ts'
  ])
})
