import { afterEach, expect, it, vi } from 'vitest'
import { requestAutomationDispatch } from '../../automations/dispatch/automation-dispatch-request'
import { TeamDirectory, setActiveTeamDirectory } from '../authz/team-directory'
import type { TeamUser } from '../store/team-store-types'

afterEach(() => setActiveTeamDirectory(null))

const mia = (status: TeamUser['status']): TeamUser => ({
  id: 'mia',
  email: 'mia@example.com',
  displayName: 'Mia',
  gitName: null,
  gitEmail: null,
  role: 'member',
  status,
  hasPassword: true,
  createdAt: 0,
  updatedAt: 0,
  lastSignInAt: null
})

function load(directory: TeamDirectory, status: TeamUser['status'], projects: string[]): void {
  directory.replace(
    [mia(status)],
    [],
    projects.map((id) => ({ userId: 'mia', projectId: id })),
    { owners: [{ handle: 'automation:auto-1', userId: 'mia' }] }
  )
}

/** Runs Mia's automation; a stopped service ends an admitted run before it launches anything. */
function dispatch(status: TeamUser['status'], projects: string[], projectId: string) {
  const directory = new TeamDirectory()
  load(directory, status, projects)
  return dispatchWith(directory, projectId)
}

function dispatchWith(directory: TeamDirectory, projectId: string) {
  setActiveTeamDirectory(directory)
  // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: a stopped service reads nothing else.
  const [context, automation, run, target] = [
    { isActive: () => false },
    { id: 'auto-1', projectId },
    { id: 'run-1' },
    { ok: false }
  ] as unknown as Parameters<typeof requestAutomationDispatch>
  return requestAutomationDispatch(context, automation, run, target)
}

it('runs an automation only while its person may use its project', async () => {
  await expect(dispatch('active', ['repo-a'], 'repo-a')).rejects.toThrow('Orca stopped')
  await expect(dispatch('active', ['repo-b'], 'repo-a')).rejects.toThrow('no longer has access')
  await expect(dispatch('removed', ['repo-a'], 'repo-a')).rejects.toThrow('no longer has access')
  // A bot's automation names no project.
  await expect(dispatch('active', [], '')).rejects.toThrow('Orca stopped')
  await expect(dispatch('suspended', [], '')).rejects.toThrow('no longer has access')
})

it("runs no automation of a bot whose person can't use the server any more", async () => {
  const run = (status: TeamUser['status']) => {
    const directory = new TeamDirectory()
    directory.replace([mia(status)], [], [], {}, {}, [{ projectId: 'folder:scout', userId: 'mia' }])
    setActiveTeamDirectory(directory)
    // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: a stopped service reads nothing else.
    const args = [
      { isActive: () => false },
      { id: 'auto-2', projectId: '', workspaceId: 'folder:scout', bot: { botId: 'scout' } },
      { id: 'run-2' },
      { ok: false }
    ] as unknown as Parameters<typeof requestAutomationDispatch>
    return requestAutomationDispatch(...args)
  }
  await expect(run('active')).rejects.toThrow('Orca stopped')
  await expect(run('suspended')).rejects.toThrow('This bot has stopped')
})

it('waits for the team list before it decides who an automation runs as', async () => {
  const directory = new TeamDirectory()
  const run = dispatchWith(directory, 'repo-a')
  load(directory, 'active', ['repo-b'])
  await expect(run).rejects.toThrow('no longer has access')
})

it('launches nothing for a person who lost the project while the precheck ran', async () => {
  const directory = new TeamDirectory()
  load(directory, 'active', ['repo-a'])
  setActiveTeamDirectory(directory)
  const automation = {
    id: 'auto-1',
    projectId: 'repo-a',
    workspaceId: null,
    precheck: { command: 'true', timeoutSeconds: 600 }
  }
  let run = { id: 'run-1', automationId: 'auto-1', trigger: 'scheduled', status: 'pending' }
  const launch = vi.fn(async () => ({ workspaceId: null, terminalSessionId: null }))
  const updateRun = async (change: object) => (run = { ...run, ...change })
  const target = { ok: true, cwd: '/work/a', repo: { id: 'repo-a', path: '/work/a' } }
  const context = {
    isActive: () => true,
    store: { listAutomations: () => [automation], listAutomationRuns: () => [run] },
    runs: { updateRun },
    launcher: () => launch,
    resolveTarget: () => target,
    runPrecheck: async () => {
      load(directory, 'active', [])
      return null
    }
  }
  // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: what a run reads up to its launch.
  const args = [context, automation, run, target] as unknown as Parameters<
    typeof requestAutomationDispatch
  >
  expect(await requestAutomationDispatch(...args)).toMatchObject({
    status: 'dispatch_failed',
    error: expect.stringContaining('no longer has access')
  })
  expect(launch).not.toHaveBeenCalled()
})
