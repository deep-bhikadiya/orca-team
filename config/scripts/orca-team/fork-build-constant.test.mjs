import { resolve } from 'node:path'
import { build } from 'esbuild'
import { expect, it } from 'vitest'
import { electronViteConfig } from '../../../electron.vite.config.ts'
import { desktopCoreBuildArgs } from '../desktop-build/desktop-core-aot-entries.mjs'
import {
  ORCAD_COMMONJS_MODULE_OPTIONS,
  ORCAD_PRODUCTION_DEFINES
} from '../orcad-distribution/server-bundle/orcad-entry-build.mjs'

const ROOT = resolve(import.meta.dirname, '../../..')

/** The replacements the app's core gets when it is built with a runtime of its own, as name and value. */
const CORE_DEFINES = Object.fromEntries(
  desktopCoreBuildArgs([], ROOT)
    .defineArgs.filter((arg) => arg !== '--define')
    .map((arg) => [arg.slice(0, arg.indexOf('=')), arg.slice(arg.indexOf('=') + 1)])
)

/** What the program says about itself once it was built with these replacements. */
async function saysItIsAForkBuild(define, file = 'src/main/team/fork-build.ts') {
  const { outputFiles } = await build({
    entryPoints: [resolve(ROOT, file)],
    bundle: true,
    format: 'cjs',
    write: false,
    define
  })
  const built = { exports: {} }
  new Function('module', 'exports', outputFiles[0].text)(built, built.exports)
  return built.exports.isOrcaTeamForkBuild()
}

// Every lock on updating to stock Orca asks this one question. The answer is put in by the build, in three
// upstream files, and without it a program answers no and all the locks are open.
it.each([
  ['the app', electronViteConfig.main.define],
  ['the server', ORCAD_COMMONJS_MODULE_OPTIONS.define],
  ['the server with its own runtime', ORCAD_PRODUCTION_DEFINES],
  ['the core of the app with its own runtime', CORE_DEFINES]
])('builds %s as Orca Team, so that it never updates itself to stock Orca', async (_, define) => {
  expect(await saysItIsAForkBuild(define)).toBe(true)
})

// The window has its own replacements. Without this one it offers the builds and pages of stock Orca again.
it("builds the app's window as Orca Team", async () => {
  const file = 'src/renderer/src/app-shell/updates/team-release.ts'
  expect(await saysItIsAForkBuild(electronViteConfig.renderer.define, file)).toBe(true)
})

it('takes a program that was built any other way for stock Orca', async () => {
  expect(await saysItIsAForkBuild({})).toBe(false)
})
