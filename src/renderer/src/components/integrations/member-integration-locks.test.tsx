// @vitest-environment happy-dom
// What the walks through Settings in member-settings-locks*.test.tsx don't meet: a team server that nothing is
// connected to yet, and the connectors of a bot, which open in the workspace too.
import { act, fireEvent, render } from '@testing-library/react'
import type { ReactNode } from 'react'
import { afterEach, expect, it } from 'vitest'
import { publishBots, stampBotHost } from '@/lib/bot-catalog-snapshot'
import { useAppStore } from '@/store'
import { mascotAvatar } from '../../../../shared/bot-avatar'
import { folderWorkspaceKey } from '../../../../shared/workspace/identity/workspace-scope'
import BotConnectorsPanel from '../bots/connectors/BotConnectorsPanel'
import { botSettingsKey, setBotSettingsPlace } from '../../lib/bots/settings/bot-settings-place'
import { BotSettingsView } from '../bots/settings-view/BotSettingsView'
import { ConfirmationDialogProvider } from '../dismiss/confirmation/confirmation-dialog'
import { startServer } from '../settings/team/team-server.test-support'
import {
  canPress,
  controls,
  madeCalls,
  nameOf,
  refusedPresses,
  walkSettings
} from '../settings/team/team-settings-walk.test-support'
import { connectApp, quitApp, settlePage } from '../settings/team/team-settings.test-support'
import { useTeamHosts } from '../settings/team/use-team-host'
import { TooltipProvider } from '../ui/tooltip'

const NOTHING_CONNECTED = {
  'linear.status': { connected: false, viewer: null, workspaces: [] },
  'jira.status': { connected: false, viewer: null, sites: [], supportsScopedTokens: true },
  'bitbucket.status': { configured: false, source: null, account: null },
  'preflight.check': {
    git: { installed: true },
    gh: { installed: true, authenticated: false },
    glab: { installed: false, authenticated: false },
    bitbucket: { configured: false, authenticated: false, account: null },
    azureDevOps: { configured: false, authenticated: false },
    gitea: { configured: false, authenticated: false }
  }
}

afterEach(() => {
  setBotSettingsPlace('panel', null)
  quitApp()
})

it.each(['desktop', 'browser'] as const)(
  'an admin connects the first services of a team server from a %s, and a member is not offered to',
  async (app) => {
    const options = { only: 'Integrations', answers: NOTHING_CONNECTED }
    const admin = madeCalls(await walkSettings(app, 'admin', options))
    expect([admin.has('linear.connect'), admin.has('jira.connect')]).toEqual([true, true])
    expect(refusedPresses(await walkSettings(app, 'member', options))).toEqual([])
  },
  60_000
)

const bot = stampBotHost('runtime:team', {
  id: 'scout',
  name: 'Scout',
  hostId: 'local',
  folder: 'scout',
  folderWorkspaceId: 'scout-home',
  agent: 'claude',
  avatar: mascotAvatar('K2'),
  paused: false,
  notifications: { needsPermission: true, taskComplete: true, couldNotFinish: true },
  members: [],
  slack: null,
  linear: null,
  linearWorkspaces: [],
  github: {},
  google: true,
  chatSessionId: null,
  createdAt: 1,
  updatedAt: 1
})

/** The app asks its servers who this person is. */
function App({ children }: { children: ReactNode }): ReactNode {
  useTeamHosts(true)
  return (
    <ConfirmationDialogProvider>
      <TooltipProvider>{children}</TooltipProvider>
    </ConfirmationDialogProvider>
  )
}

async function showConnectors(
  role: 'admin' | 'member',
  place: 'panel' | 'settings'
): Promise<void> {
  startServer('desktop', role, { 'bots.list': { bots: [bot], threadReplies: true } })
  connectApp('desktop')
  useAppStore.setState({ activeWorktreeId: folderWorkspaceKey(bot.folderWorkspaceId) })
  publishBots([bot], { threadReplies: true, webhooks: undefined }, 'runtime:team')
  setBotSettingsPlace('panel', { botKey: botSettingsKey(bot), page: 'connectors' })
  await act(async () => {
    render(
      <App>
        {place === 'panel' ? (
          <BotConnectorsPanel />
        ) : (
          <BotSettingsView bot={bot} host="panel" onExit={() => {}} onDeleted={() => {}} />
        )}
      </App>
    )
  })
  await settlePage()
}

/** Without the ways back and the rows of the services, which open to look at. */
const usable = (): string[] =>
  controls()
    .filter(canPress)
    .map(nameOf)
    .filter((name) => !/"(Back|Scout|Settings|Connectors|GitHub|Google)/.test(name))

async function press(name: string): Promise<void> {
  const button = controls().find((control) => nameOf(control) === `button "${name}"`)
  expect(button, name).toBeDefined()
  await act(async () => {
    fireEvent.click(button!)
  })
  await settlePage()
}

it.each(['panel', 'settings'] as const)(
  "a bot's connectors are an admin's to change: %s",
  async (place) => {
    await showConnectors('admin', place)
    expect(usable()).not.toEqual([])
    quitApp()
    await showConnectors('member', place)
    expect(usable()).toEqual([])
    for (const service of ['GitHub', 'Google']) {
      await press(service)
      expect(usable()).toEqual([])
      await press('Connectors')
    }
  }
)
