// Stock Orca must never install itself over this fork: it has no sign-in, so the team would lose its walls.
// Every way that Orca has to update itself, or to fetch another part of itself, is tried here twice: as a
// build of this fork, where nothing may happen, and as a stock build, where it goes to work. The second one
// shows that the way is still right.
import { execFileSync } from 'node:child_process'
import { EventEmitter } from 'node:events'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { isTestOnlySourcePath } from '../../../config/scripts/static-analysis/process-boundaries/test-only-source-path.mjs'
import { setAppEnvironment } from '../../shared/app-lifecycle/app-environment'
import type * as BunAotBoot from '../bun-runtime/bun-aot-runtime-boot'
import type * as StagedRollout from '../bun-runtime/bun-aot-staged-rollout'
import type * as DaemonJitDownload from '../bun-runtime/daemon-jit-download'
import type * as NudgeCampaign from './nudges/nudge-campaign'
import type * as PrereleaseFeed from './releases/updater-prerelease-feed'
import type * as UpdaterService from './updater-service'

/** What the updater library was asked to do. */
const asked: string[] = []
const library = Object.assign(new EventEmitter(), {
  setFeedURL: ({ url }: { url: string }) => {
    asked.push(`look at ${url}`)
  },
  checkForUpdates: async () => {
    asked.push('check')
    return null
  },
  downloadUpdate: async () => {
    asked.push('download')
    return []
  },
  quitAndInstall: () => {
    asked.push('install')
  }
})
let profile = ''
let appVersion = ''
/** Where GitHub sends who asks for the latest release; null when nobody answers. */
let latestRelease: string | null = null
const MINUTE = 60 * 1000
const PLATFORM = Object.getOwnPropertyDescriptor(process, 'platform')!
// Without one Orca first asks the system for its proxy.
const PROXY = { httpProxyUrl: 'http://proxy.example.com:8080' }

vi.mock('electron', () => ({
  app: Object.assign(new EventEmitter(), { isPackaged: true, getVersion: () => appVersion }),
  net: {
    request: () => {
      const request = new EventEmitter()
      const end = (): unknown =>
        latestRelease
          ? request.emit('redirect', 302, 'HEAD', latestRelease)
          : request.emit('error', new Error('offline'))
      return Object.assign(request, { abort: () => {}, end })
    }
  },
  session: {
    fromPartition: () => ({
      webRequest: { onBeforeRequest: () => {} },
      setProxy: async () => {}
    })
  },
  autoUpdater: new EventEmitter(),
  powerMonitor: new EventEmitter()
}))
vi.mock('./electron-updater-loader', () => ({ loadElectronAutoUpdater: () => library }))
vi.mock('./mac-install/macos-shipit-scheduling', () => ({ configureMacShipItScheduling: () => {} }))
vi.mock('./linux-package/linux-update-package-type', () => ({
  getLinuxPackageType: () => 'non-root',
  readLinuxPackageType: async () => 'non-root',
  getLinuxRootPackageType: () => null,
  isExternallyManagedLinuxInstall: () => false
}))
vi.mock('./nudges/nudge-campaign', async (original) => ({
  ...(await original<typeof NudgeCampaign>()),
  fetchNudge: async () => null
}))
vi.mock('./releases/updater-prerelease-feed', async (original) => ({
  ...(await original<typeof PrereleaseFeed>()),
  fetchNewerReleaseTagsWithReadiness: async () => ({ state: 'ready', tags: ['v1.4.308'] })
}))
vi.mock('./releases/updater-changelog', () => ({ fetchChangelog: async () => null }))
vi.mock('./updater-lifecycle-diagnostics', () => ({ recordUpdaterLifecycle: () => {} }))
vi.mock('../persistence/loading-store/user-data-path', () => ({
  getCanonicalUserDataPath: () => profile
}))
vi.mock('../startup/main-process-state', () => ({
  mainProcessState: {
    initialProxyApplicationReady: Promise.resolve(),
    nativeSettings: { getSettings: () => PROXY, getUI: () => ({}) }
  }
}))
vi.mock('./windows-bridge-onehop/finishing-window', () => ({
  createFinishingUpdateWindow: () => ({
    setProgress: () => {},
    show: () => {},
    closeQuietly: () => {}
  })
}))
vi.mock('../bun-runtime/daemon-jit-download', async (original) => ({
  ...(await original<typeof DaemonJitDownload>()),
  withDownloadedDaemonJit: async ({ url }: { url: string }) => {
    asked.push(`look at ${url}`)
    return { downloadedBytes: 0 }
  }
}))
vi.mock('../bun-runtime/daemon-jit-store', () => ({
  findReadyDaemonJitRuntime: async () => null,
  installDaemonJitVersion: async (_folder: string, { url }: { url: string }) => {
    asked.push(`look at ${url}`)
    return { downloadedBytes: 0 }
  },
  prepareDaemonJitFallback: async () => {},
  removeUnusedDaemonJitRuntimes: async () => {}
}))
vi.mock('../bun-runtime/bun-aot-staged-rollout', async (original) => ({
  ...(await original<typeof StagedRollout>()),
  daemonJitSelection: () => 'on'
}))
vi.mock('../bun-runtime/bun-aot-runtime-boot', async (original) => ({
  ...(await original<typeof BunAotBoot>()),
  hasBunAotDisabledAfterFailureMarker: async () => false
}))

async function startUpdater(): Promise<typeof UpdaterService> {
  const { applyProxyToElectronUpdaterSession } =
    await import('./lifecycle/electron-updater-proxy-session')
  await applyProxyToElectronUpdaterSession(PROXY)
  const updater = await import('./updater-service')
  updater.setupAutoUpdater(null, {
    getAutomaticUpdateMode: () => 'auto',
    getLastUpdateCheckAt: () => null
  })
  return updater
}

/** The ways, and what each one asks of the library first on a stock build. */
const WAYS: Record<string, { start: () => Promise<unknown>; stock: string }> = {
  'when the app starts': {
    start: startUpdater,
    stock: 'look at https://github.com/stablyai/orca/releases/latest/download'
  },
  'on its own, while the app is open': {
    start: async () => (await startUpdater()).checkForUpdates(),
    stock: 'check'
  },
  'when somebody chooses "Check for updates"': {
    start: async () => (await startUpdater()).checkForUpdatesFromMenu(),
    stock: 'check'
  },
  'when somebody picks a version': {
    start: async () =>
      (await startUpdater()).checkForUpdatesFromMenu({ channel: 'stable', targetTag: 'v1.4.308' }),
    stock: 'look at https://github.com/stablyai/orca/releases/download/v1.4.308'
  },
  'when a paired app asks for it': {
    start: async () => {
      const updater = await startUpdater()
      try {
        updater.checkForRemoteServerUpdate('server')
      } catch {
        // The test below looks at the refusal.
      }
    },
    stock: 'check'
  },
  'on the first start after an old Windows version': {
    start: async () => {
      const { runWindowsBridgeOneHopStartup } = await import('./windows-bridge-onehop/startup')
      return runWindowsBridgeOneHopStartup('1.4.306')
    },
    stock: 'look at https://github.com/stablyai/orca/releases/download/v1.4.308'
  },
  'when the app fetches a terminal daemon for itself': {
    start: async () => {
      Object.defineProperty(process, 'platform', { ...PLATFORM, value: 'darwin' })
      const { markMacDaemonJitUsable } =
        await import('../daemon/executable-host/macos/macos-daemon-jit-usability')
      const { startDaemonJitDelivery } = await import('../bun-runtime/daemon-jit-delivery')
      markMacDaemonJitUsable()
      startDaemonJitDelivery()
    },
    stock: `look at https://github.com/stablyai/orca/releases/download/v1.4.307/orca-daemon-runtime-darwin-${process.arch}.zst`
  },
  'when the app fetches a server for another computer': {
    start: async () => {
      const { downloadBunLinuxServer } =
        await import('../orcad/bun-linux-server/bun-linux-server-delivery')
      await downloadBunLinuxServer('linux-x64-glibc')
    },
    stock:
      'look at https://github.com/stablyai/orca/releases/download/v1.4.307/orca-server-bun-linux-x64.tar.zst'
  }
}

beforeEach(() => {
  vi.resetModules()
  vi.useFakeTimers()
  library.removeAllListeners()
  asked.length = 0
  appVersion = '1.4.307'
  latestRelease = null
  profile = mkdtempSync(join(tmpdir(), 'orca-fork-update-'))
  vi.stubEnv('APPIMAGE', '/opt/orca.AppImage')
  setAppEnvironment({
    getPath: () => profile,
    getAppPath: () => profile,
    getVersion: () => appVersion,
    isPackaged: () => true,
    onWillQuit: () => {},
    exit: () => {},
    getAppMetrics: () => []
  })
})
afterEach(() => {
  Object.defineProperty(process, 'platform', PLATFORM)
  vi.useRealTimers()
  vi.unstubAllGlobals()
  vi.unstubAllEnvs()
  rmSync(profile, { recursive: true, force: true })
})

describe('Orca Team never replaces itself with stock Orca', () => {
  it.each(Object.entries(WAYS))('%s', async (_when, { start, stock }) => {
    vi.stubGlobal('ORCA_TEAM_FORK_BUILD', true)
    await start()
    await vi.advanceTimersByTimeAsync(MINUTE)
    expect(asked).toEqual([])

    vi.unstubAllGlobals()
    vi.resetModules()
    await start()
    await vi.advanceTimersByTimeAsync(MINUTE)
    expect(asked).toContain(stock)
  })

  it('tells a paired app that updates are off here, whatever it asks for', async () => {
    const updater = await startUpdater()
    expect(updater.getRemoteServerUpdateSupport()).toMatchObject({ automatic: true })

    vi.stubGlobal('ORCA_TEAM_FORK_BUILD', true)
    expect(updater.getRemoteServerUpdateSupport()).toMatchObject({
      automatic: false,
      reason: 'updates-disabled-by-policy'
    })
    for (const ask of [
      updater.checkForRemoteServerUpdate,
      updater.downloadRemoteServerUpdate,
      updater.installRemoteServerUpdate
    ]) {
      expect(() => ask('server')).toThrow('remote_update_manual_required')
    }
  })
})

it("runs without stock Orca's Bun runtime, unless the app brought one", async () => {
  const { canDownloadBunAotRuntime } = await import('../bun-runtime/bun-aot-runtime-download')
  expect(canDownloadBunAotRuntime('darwin')).toBe(true)
  vi.stubGlobal('ORCA_TEAM_FORK_BUILD', true)
  expect(canDownloadBunAotRuntime('darwin')).toBe(false)
})

describe('"Check for updates" in Orca Team', () => {
  const TEAM_RELEASE = 'https://github.com/deep-bhikadiya/orca-team/releases/tag/orca-team-v'
  const newer = { state: 'available', version: '0.1.10', releaseUrl: `${TEAM_RELEASE}0.1.10` }
  it.each([
    { github: `${TEAM_RELEASE}0.1.10`, says: newer },
    { github: `${TEAM_RELEASE}0.1.9`, says: { state: 'not-available' } },
    { github: null, says: { state: 'error', messageCode: 'updateServerUnreachable' } },
    {
      github: 'https://github.com/stablyai/orca/releases/tag/v1.4.308',
      says: { state: 'error', messageCode: 'updateServerUnreachable' }
    }
  ])('says $says.state when GitHub answers $github, and downloads nothing', async (test) => {
    vi.stubGlobal('ORCA_TEAM_FORK_BUILD', true)
    appVersion = '1.4.307-orcateam.orca-team-v0.1.9'
    latestRelease = test.github
    const updater = await startUpdater()
    updater.checkForUpdatesFromMenu()
    await vi.advanceTimersByTimeAsync(MINUTE)
    expect(updater.getUpdateStatus()).toMatchObject(test.says)

    updater.downloadUpdate()
    await vi.advanceTimersByTimeAsync(MINUTE)
    expect(updater.getUpdateStatus()).toMatchObject(test.says)
    expect(asked).toEqual([])
    expect(await updater.listAvailableReleaseBuilds('stable')).toEqual([])
  })
})

// Written by hand on purpose: another file that can fetch or install a release of stock Orca fails here,
// until somebody has locked it for this fork and put it on the list.
const REACHES_STOCK_RELEASES = {
  'src/main/updater/electron-updater-loader.ts': 'loads the library for the two files below',
  'src/main/updater/releases/update-feed.ts': 'the updater that is tried above',
  'src/main/updater/windows-bridge-onehop/startup.ts':
    'the first start after an old Windows version',
  'src/main/orcad/updates/orcad-remote-updater.ts': "the server's own updater",
  'src/main/orcad/updates/orcad-remote-updater-eligibility.ts': 'its lock',
  'src/main/startup/main-process-preflight.ts': 'gives paired apps the updater that is tried above',
  'src/main/runtime/hosts/management/remote-server-updater.ts':
    'the same, for both kinds of server',
  'src/main/bun-runtime/bun-aot-runtime-manager.ts': 'asks the lock tried above first',
  'src/main/bun-runtime/bun-aot-runtime-lifecycle.ts':
    'follows a finished update, and there is none',
  'src/main/bun-runtime/bun-aot-runtime-download.ts': 'the address for the files around it',
  'src/main/bun-runtime/daemon-jit-delivery.ts': "stock Orca's terminal daemon, tried above",
  'src/main/bun-runtime/daemon-jit-download.ts': 'the address for the file above',
  'src/main/bun-runtime/release-file-store.ts': "stock Orca's servers for Linux, tried above"
}

it('knows every place that can bring in a program from the releases of stock Orca', () => {
  const root = resolve(__dirname, '../../..')
  const calls =
    'loadElectronAutoUpdater|electron-updater.\\)|configure(OrcadRemote|RemoteServer)Updater\\(|(bunAotRuntime|daemonJit)DownloadUrl\\(|releaseAssetUrl\\('
  const found = execFileSync('git', ['grep', '--untracked', '-lE', calls, '--', 'src'], {
    cwd: root,
    encoding: 'utf8'
  })
    .trim()
    .split('\n')
    .filter((file) => !isTestOnlySourcePath(file))
  expect(found.toSorted()).toEqual(Object.keys(REACHES_STOCK_RELEASES).toSorted())
})
