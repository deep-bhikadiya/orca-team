// The server's own updater installs upstream's releases, which have no team mode. On this fork it must stay
// off, also on the launches where upstream allows it.
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import {
  getRemoteServerUpdaterSnapshot,
  resetRemoteServerUpdaterForTests
} from '../../runtime/hosts/management/remote-server-updater'
import { configureOrcadRemoteUpdaterForLaunch } from './orcad-remote-updater-eligibility'

let root = ''
beforeEach(async () => {
  resetRemoteServerUpdaterForTests()
  root = await mkdtemp(join(tmpdir(), 'orcad-team-update-'))
  await mkdir(join(root, 'orca-server', 'bin'), { recursive: true })
  await mkdir(join(root, 'orca-server', 'orcad'))
  await writeFile(join(root, 'orca-server', 'bin', 'orca-ide'), '#!/bin/sh\n')
  await writeFile(
    join(root, 'orca-server', 'VERSION'),
    'orca 1.4.300\norcad 0.1.0+aaaaaaaaaaaa\ntarget linux-x64-glibc\nnode 24.1.0\n'
  )
})
afterEach(async () => {
  resetRemoteServerUpdaterForTests()
  vi.unstubAllGlobals()
  await rm(root, { recursive: true, force: true })
})

/** A launch and an installed package that upstream's updater accepts. */
async function startServerThatCouldUpdate() {
  const configured = await configureOrcadRemoteUpdaterForLaunch(
    { platform: 'linux', arch: 'x64', supervisorOwned: true, managed: false },
    {
      userDataPath: join(root, 'data'),
      installRoot: join(root, 'orca-server', 'orcad'),
      getShutdownTrigger: () => null
    }
  )
  const { automatic, manualOnly } = (await getRemoteServerUpdaterSnapshot('runtime')).support
  return { configured, automatic, manualOnly }
}

it('never lets a paired app update the team server to stock Orca', async () => {
  // Without the mark of a fork build the same launch does get the updater, so the lock is what stops it.
  expect(await startServerThatCouldUpdate()).toMatchObject({ configured: true, automatic: true })
  resetRemoteServerUpdaterForTests()
  vi.stubGlobal('ORCA_TEAM_FORK_BUILD', true)
  expect(await startServerThatCouldUpdate()).toEqual({
    configured: false,
    automatic: false,
    manualOnly: true
  })
})
