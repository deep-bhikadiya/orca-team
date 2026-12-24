import { execFileSync } from 'node:child_process'
import { resolve } from 'node:path'
import { expect, it } from 'vitest'
import { MAIN_BUILD_ENTRY_POINTS } from '../../build-plugins/main-build-entry-points.ts'
import { WORKER_THREAD_ENTRY_NAMES } from '../../build-plugins/worker-thread-entry-names.ts'
import { orcadTemplateCommonFilenames } from '../../../src/shared/remote-runtime/orcad-distribution/orcad-artifacts.ts'
import { orcadStandaloneTemplateCommonFilenames } from '../../../src/shared/remote-runtime/orcad-distribution/orcad-standalone-artifacts.ts'
import {
  ORCAD_CHILD_ENTRY_POINTS,
  orcadChildOutputFilename
} from '../orcad-distribution/server-bundle/orcad-entry-build.mjs'

const ROOT = resolve(import.meta.dirname, '../../..')
const grep = (...args) =>
  execFileSync('git', ['grep', '--untracked', ...args], { cwd: ROOT, encoding: 'utf8' })
    .trim()
    .split('\n')

// The accounts, sessions and projects of a team are in a database that a program of its own reads. A build
// without it starts fine, and then nobody can sign in.
it('puts the program that reads the team database into the app and every server package', () => {
  const programs = grep('-hoE', "'[a-z-]+-entry\\.js'", '--', 'src/main/team', ':!*.test.ts')
    .map((name) => name.slice(1, -1))
    .filter((name, index, all) => all.indexOf(name) === index)
  expect(programs).toEqual(['team-store-worker-entry.js'])

  const builds = {
    'the app': Object.keys(MAIN_BUILD_ENTRY_POINTS).map((name) => `${name}.js`),
    "the app's worker threads": WORKER_THREAD_ENTRY_NAMES.map((name) => `${name}.js`),
    'the server': Object.values(ORCAD_CHILD_ENTRY_POINTS).map(orcadChildOutputFilename),
    'the server package': orcadTemplateCommonFilenames([]),
    'the server package with its own runtime': orcadStandaloneTemplateCommonFilenames([])
  }
  const without = Object.entries(builds).filter(([, files]) => !files.includes(programs[0]))
  expect(without.map(([build]) => build)).toEqual([])
})

// Written by hand on purpose. The bots' database works the same way as ours, so where upstream names its
// program, ours belongs too. A new such list fails here until ours is in it or somebody has decided.
const ONLY_THE_BOTS_DATABASE = {
  'config/build-plugins/main-chunk-budget-guard.ts': 'a limit on its size',
  'config/build-plugins/main-chunk-entry-groups.ts': 'how the build shares code between programs',
  'config/electron-builder.config.cjs':
    'files that must lie outside the app archive; only the app itself starts ours, and it can read the archive'
}

it("lists the team database's program wherever upstream lists the one of the bots' database", () => {
  const naming = (name) => grep('-lF', name, '--', 'config', 'src/shared', ':!*.test.*')
  const ours = naming('team-store-worker-entry')
  expect(naming('bots-db-worker-entry').filter((file) => !ours.includes(file))).toEqual(
    Object.keys(ONLY_THE_BOTS_DATABASE)
  )
})
