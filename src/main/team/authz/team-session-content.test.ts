import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import {
  admitSessionContent,
  narrowSessionContent,
  type SessionReach,
  type SessionRuntime
} from './team-session-content'

const PANES: Record<string, string> = { mine: 'term-mine', theirs: 'term-theirs' }
const row = (id: string, paneKey: string) => ({
  paneKey,
  providerSession: { id, transcriptPath: `/t/${id}.jsonl` }
})

// oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: only the three reads the checks make.
const runtime = {
  parts: {
    agents: {
      getAgentProviderSessionRows: () => [row('s-mine', 'mine'), row('s-theirs', 'theirs')]
    },
    records: { getTerminalHandleForPaneKey: (paneKey: string) => PANES[paneKey] ?? null },
    commands: {
      automations: {
        show: (id: string) => {
          if (id === 'deleted') {
            throw new Error('Automation not found.')
          }
          return { projectId: id === 'auto-a' ? 'repo-a' : 'repo-b' }
        }
      }
    }
  }
} as unknown as SessionRuntime

let access: ReturnType<SessionReach['terminal']> = null
const member: SessionReach = {
  has: (project) => project === 'repo-a' || project === 'folder:home-nova',
  terminal: (handle) => (handle === 'term-mine' ? 'owner' : handle ? access : null)
}
const admit = (method: string, params: unknown) =>
  admitSessionContent(method, params, runtime, member)
const narrow = (method: string, result: unknown) =>
  narrowSessionContent(method, result, runtime, member)
const refused = { refusal: expect.any(String) }

describe('session content a member may read', () => {
  beforeEach(() => (access = null))
  afterEach(() => (access = null))

  it("reads a transcript only for a terminal they may see, at the server's own path", () => {
    expect(
      admit('nativeChat.subscribe', { sessionId: 's-mine', transcriptPath: '/etc/anything' })
    ).toEqual({ params: { sessionId: 's-mine', transcriptPath: '/t/s-mine.jsonl' } })
    expect(admit('nativeChat.readSession', { sessionId: 's-theirs' })).toEqual(refused)
    expect(admit('nativeChat.readSession', { sessionId: 'unknown', transcriptPath: '/x' })).toEqual(
      refused
    )
    access = 'view'
    expect(admit('nativeChat.readSession', { sessionId: 's-theirs' })).not.toEqual(refused)
  })

  it("does not adopt, or act on the history of, someone else's session", () => {
    const claims = [{ terminal: 'term-mine' }, { terminal: 'term-theirs' }]
    expect(admit('terminal.adoptOrphans', { claims })).toEqual(refused)
    expect(admit('terminal.adoptOrphans', { claims: claims.slice(0, 1) })).not.toEqual(refused)
    const file = (sessionId: string, filePath: string) => ({ sessionId, filePath })
    expect(admit('aiVault.deleteSession', file('s-theirs', '/t/s-theirs.jsonl'))).toEqual(refused)
    expect(admit('aiVault.deleteSession', file('s-mine', '/t/s-theirs.jsonl'))).toEqual(refused)
    expect(admit('aiVault.deleteSession', file('s-mine', '/t/s-mine.jsonl'))).not.toEqual(refused)
  })

  it("does not run another project's automation", () => {
    expect(admit('automation.runNow', { id: 'auto-b' })).toEqual(refused)
    expect(admit('automation.runs', { automationId: 'auto-b' })).toEqual(refused)
    const again = { automationId: 'auto-b', runId: 'run-1' }
    expect(admit('automation.rerun', again)).toEqual(refused)
    expect(admit('automation.rerun', { ...again, automationId: 'auto-a' })).not.toEqual(refused)
    expect(admit('automation.runNow', { id: 'auto-a' })).not.toEqual(refused)
  })

  it("lists the runs of their projects' automations, also of ones that are gone", () => {
    const runs = [
      { id: 'hers', automationId: 'auto-a' },
      { id: 'his', automationId: 'auto-b' },
      {
        id: 'from before it moved to her project',
        automationId: 'auto-a',
        runContext: { repoId: 'repo-b' }
      },
      { id: 'hers, deleted', automationId: 'deleted', workspaceId: 'repo-a::/a' },
      { id: 'his, deleted', automationId: 'deleted', workspaceId: 'repo-b::/b' },
      { id: 'nowhere, deleted', automationId: 'deleted', workspaceId: null }
    ]
    expect(narrow('automation.runs', { runs, nextCursor: 'more' })).toEqual({
      runs: [runs[0], runs[3]],
      nextCursor: 'more'
    })
    expect(narrow('automation.runs', { run: runs[0] })).toEqual({ run: runs[0] })
  })

  it("lists their projects' automations, and what only those used or waited for", () => {
    const answer = (...ids: string[]) => ({
      automations: ids.map((id) => ({ id, projectId: id === 'auto-a' ? 'repo-a' : 'repo-b' })),
      items: ids.map((automationId) => ({ automationId, usageSummary: { totalTokens: 7 } })),
      firedWaits: ids
    })
    expect(narrow('automation.list', answer('auto-a', 'auto-b'))).toEqual(answer('auto-a'))
  })

  it('asks for the whole list of past sessions each time', () => {
    // Whether everyone's list changed says nothing about hers, whose projects may have changed since.
    expect(admit('aiVault.listSessions', { limit: 5, afterFingerprint: 'f1' })).toEqual({
      params: { limit: 5 }
    })
  })

  it('keeps lists and notices to their sessions and projects', () => {
    expect(
      narrow('aiVault.listSessions', {
        sessions: [{ sessionId: 's-mine' }, { sessionId: 's-theirs' }, { sessionId: 'old' }]
      })
    ).toEqual({ sessions: [{ sessionId: 's-mine' }] })
    const about = (worktreeId: string | undefined, paneKey?: string) => ({
      type: 'notification',
      worktreeId,
      paneKey
    })
    expect(narrow('notifications.subscribe', about('repo-a::/a', 'mine'))).not.toBeNull()
    expect(narrow('notifications.subscribe', about('repo-a::/a', 'theirs'))).toBeNull()
    expect(narrow('notifications.subscribe', about('repo-b::/b'))).toBeNull()
    expect(narrow('notifications.subscribe', about(undefined))).toBeNull()
    for (const pane of ['bot-item:item-1', 'bot-group-room:room-1']) {
      expect(narrow('notifications.subscribe', about('folder:home-nova', pane))).not.toBeNull()
      expect(narrow('notifications.subscribe', about('folder:home-scout', pane))).toBeNull()
    }
    expect(narrow('notifications.subscribe', { type: 'ready' })).toEqual({ type: 'ready' })
    expect(
      narrow('agentSession.subscribeTurnCompletions', {
        type: 'completion',
        completion: { sessionId: 'chat-elsewhere' }
      })
    ).toBeNull()
    expect(
      narrow('workspaceSpace.analyzeStream', {
        kind: 'result',
        analysis: {
          repos: [{ repoId: 'repo-a' }, { repoId: 'repo-b' }],
          worktrees: [{ worktreeId: 'repo-b::/b' }]
        }
      })
    ).toEqual({ kind: 'result', analysis: { repos: [{ repoId: 'repo-a' }], worktrees: [] } })
    // While it runs it says what it measures by name only.
    expect(
      narrow('workspaceSpace.analyzeStream', {
        kind: 'progress',
        progress: {
          scannedRepoCount: 1,
          currentRepoDisplayName: 'Beta',
          currentWorktreeDisplayName: 'fix-beta',
          completedMeasurements: [{ worktreeId: 'repo-a::/a' }, { worktreeId: 'repo-b::/b' }]
        }
      })
    ).toEqual({
      kind: 'progress',
      progress: {
        scannedRepoCount: 1,
        currentRepoDisplayName: null,
        currentWorktreeDisplayName: null,
        completedMeasurements: [{ worktreeId: 'repo-a::/a' }]
      }
    })
  })
})
