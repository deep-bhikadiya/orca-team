// Orca Team: the server restarts an agent in its pane by itself, for instance to go on with another account.
// Nobody made a call for that, and still it stays the agent of the person whose pane it is.
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { OrchestrationDb } from '../../runtime/orchestration/db/orchestration-db'
import {
  LEAF_ID,
  PTY_ID,
  WORKTREE_ID,
  temporaryDirectories
} from '../../runtime/orchestration/mailbox/terminal-pointer/orchestration-mailbox-notification-test-harness'
import { setupMove } from '../../runtime/terminal/lifecycle/manual-pane-move.test-fixture'
import { setActiveTeamDirectory } from '../authz/team-directory'
import { projectOfWorktree } from '../authz/team-project-ids'
import { signInTeam } from './signed-in-team.test-support'

vi.mock('electron', () => ({
  app: { getPath: vi.fn(() => tmpdir()), isPackaged: false },
  BrowserWindow: { fromId: vi.fn(() => null) },
  ipcMain: { on: vi.fn(), removeListener: vi.fn() },
  webContents: { fromId: vi.fn(() => null) }
}))

const PLATFORM = Object.getOwnPropertyDescriptor(process, 'platform')!

beforeEach(() => {
  const home = mkdtempSync(join(tmpdir(), 'orca-restart-in-place-'))
  temporaryDirectories.push(home)
  for (const key of ['HOME', 'USERPROFILE', 'ORCA_USER_DATA_PATH']) {
    vi.stubEnv(key, home)
  }
})
afterEach(() => {
  Object.defineProperty(process, 'platform', PLATFORM)
  setActiveTeamDirectory(null)
  vi.restoreAllMocks()
  vi.unstubAllEnvs()
  for (const dir of temporaryDirectories.splice(0)) {
    rmSync(dir, { recursive: true, force: true })
  }
})

it("an agent that the server restarts by itself runs on as its pane's person", async () => {
  const db = new OrchestrationDb(join(temporaryDirectories[0], 'orchestration.db'))
  try {
    const { runtime, pane } = await setupMove(db, 'ordinary', 'rest')
    signInTeam({
      projects: { mia: [projectOfWorktree(WORKTREE_ID)!] }
    }).noteTerminalOwner('term_mia', 'mia', { leafId: LEAF_ID })
    // With separate accounts a terminal starts only for somebody.
    vi.stubEnv('ORCA_TEAM_ACCOUNTS', '1')
    Object.defineProperty(process, 'platform', { ...PLATFORM, value: 'linux' })
    const people: unknown[] = []
    const controller = runtime.parts.ptyHost.ptyController!
    const { spawn } = controller
    controller.spawn = (options) => {
      people.push(options.env?.ORCA_TEAM_USER_ID)
      return spawn!(options)
    }
    controller.stopAndWait = async (ptyId) => {
      await runtime.parts.exits.onPtyExit(ptyId, 0, 'mailbox-incarnation', {
        hostExitConfirmed: true
      })
      return true
    }
    Object.assign(runtime.parts.launches, {
      resolveMobileSessionResumeCommand: () => ({
        command: 'claude --resume',
        launchAgent: 'claude'
      })
    })
    Object.assign(runtime.parts.screens, {
      captureAgentRestartHistorySeed: async () => ({ busy: false })
    })
    const restarted = await runtime.parts.restarts.restartAgentPaneInPlace(PTY_ID, {
      agent: 'claude',
      providerSession: pane.session
    })
    expect(people, JSON.stringify(restarted)).toEqual(['mia'])
  } finally {
    db.close()
  }
})
