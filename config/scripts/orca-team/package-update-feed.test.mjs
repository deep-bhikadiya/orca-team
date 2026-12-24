import { createRequire } from 'node:module'
import { expect, it } from 'vitest'

const require = createRequire(import.meta.url)
/** The packaging settings as a build with this environment reads them. */
function packagingWith(env) {
  const file = require.resolve('../../electron-builder.config.cjs')
  const before = { ...process.env }
  for (const name of Object.keys(process.env).filter((name) => name.startsWith('ORCA_'))) {
    delete process.env[name]
  }
  Object.assign(process.env, env)
  delete require.cache[file]
  try {
    return require(file)
  } finally {
    delete require.cache[file]
    for (const name of Object.keys(env)) {
      delete process.env[name]
    }
    Object.assign(process.env, before)
  }
}

/** Every place in the settings that says where an installed app finds its updates. */
function updateFeeds(value) {
  if (typeof value !== 'object' || value === null) {
    return []
  }
  return Object.entries(value).flatMap(([key, inner]) =>
    key === 'publish' ? [inner].flat() : updateFeeds(inner)
  )
}

// This address goes into the packaged app. It is the last thing between an app that wants to update and a
// release of stock Orca.
it.each([
  ['a release', {}],
  ['an hourly Windows build', { ORCA_WIN_HOURLY: '1', ORCA_HOURLY_BUILD_VERSION: '1.4.1' }],
  ['a one-off Windows build', { ORCA_WIN_ADHOC: '1', ORCA_ADHOC_BUILD_VERSION: '1.4.1' }],
  ['a Windows build for ARM', { ORCA_WINDOWS_ARM64_BUILD: '1' }]
])("%s looks for updates in this fork's releases, never in stock Orca's", (_, env) => {
  const feeds = updateFeeds(packagingWith(env))
  expect(feeds).not.toEqual([])
  for (const { provider, owner, repo } of feeds) {
    expect(provider).toBe('github')
    expect(`${owner}/${repo}`).toMatch(/^(?!stablyai\/)[\w-]+\/orca-team(-[\w-]+)?$/)
  }
})

it('signs the Mac app itself when it is built without an Apple certificate', () => {
  // An Apple Silicon Mac refuses to start an app that nobody signed.
  expect(packagingWith({ ORCA_MAC_ADHOC_SIGN: '1' }).mac.identity).toBe('-')
})
