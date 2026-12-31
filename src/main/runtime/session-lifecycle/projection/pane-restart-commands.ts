import type { RuntimeStore } from '../../construction/runtime-store-contract'
import type { SleepingAgentSessionRecord } from '#shared/agent-session/lifecycle/agent-session-resume'
import { recordLaunchConfigForStatus } from '#shared/agent-session/lifecycle/resume/agent-resume-record-from-status'
import { localAgentHostPlatform } from '#shared/agent-launch/startup/agent-launch-runtime'
import { physicalWorkspaceOf } from '#shared/workspace/identity/person-workspace-key'
import { agentsRunOnlyInChats } from '../../../team/agents-in-chats'
import { mayKeepPaneSettings, savedForPane } from '../../../team/attribution/team-saved-panes'
import type { TerminalLaunches } from '../../terminal/launch/terminal-launches-contract'
import type { RuntimePtyWorktreeRecord } from '../../terminal/records/runtime-terminal-state-records'
import type { WorkspaceLookups } from '../../workspaces/catalog/workspace-lookups-contract'
import { resolveRecordedFreshAntigravityRestartCommand } from './antigravity-fresh-restart-command'
import type { PaneRestartSession } from './restart-agent-pane-types'

type LaunchScope = Awaited<ReturnType<WorkspaceLookups['resolveTerminalWorkspaceLaunchScope']>>

export type PaneRestartCommandsHost = {
  getStore(): RuntimeStore | null
  getPaneKey(pty: RuntimePtyWorktreeRecord): string | null
  getSavedRecord(pty: RuntimePtyWorktreeRecord): SleepingAgentSessionRecord | undefined
  resolveLaunchScope(
    ...scope: Parameters<WorkspaceLookups['resolveTerminalWorkspaceLaunchScope']>
  ): Promise<LaunchScope>
  resolveResumeCommand(
    ...resume: Parameters<TerminalLaunches['resolveMobileSessionResumeCommand']>
  ): ReturnType<TerminalLaunches['resolveMobileSessionResumeCommand']>
  resolveFreshCommand(
    workspace: LaunchScope,
    agent: PaneRestartSession['agent']
  ): ReturnType<TerminalLaunches['resolveMobileSessionTerminalCommand']>
  resolveLaunchRuntime(
    workspace: LaunchScope,
    agent: PaneRestartSession['agent']
  ): ReturnType<Parameters<typeof resolveRecordedFreshAntigravityRestartCommand>[3]>
}

/** The command that starts a pane's agent again: its conversation resumed, else a fresh start. */
export class PaneRestartCommands {
  constructor(private readonly host: PaneRestartCommandsHost) {}

  async resolve(
    pty: RuntimePtyWorktreeRecord,
    session: PaneRestartSession,
    exact = !!session.manualMove
  ) {
    const { providerSession } = session
    if (agentsRunOnlyInChats()) {
      return null
    }
    if (exact && !providerSession) {
      return null
    }
    const worktreeId = physicalWorkspaceOf(pty.worktreeId)
    return this.host
      .resolveLaunchScope(`id:${worktreeId}`, undefined, exact ? { readOnly: true } : undefined)
      .then((workspace) => {
        const store = this.host.getStore()
        if (exact && workspace.connectionId) {
          return null
        }
        // orca-team: the settings the pane ran with are for its person only.
        const pane = { paneKey: this.host.getPaneKey(pty), worktreeId }
        return providerSession
          ? this.host.resolveResumeCommand(
              workspace,
              savedForPane(
                {
                  ...session,
                  providerSession,
                  // The pane may hold a later launch than the one that ran this conversation.
                  launchConfig:
                    (pty.launchConfig &&
                      pty.launchEvidence?.kind === 'held' &&
                      recordLaunchConfigForStatus(this.host.getSavedRecord(pty), {
                        agentType: session.agent,
                        providerSession
                      })) ||
                    pty.launchConfig ||
                    undefined
                },
                pane
              )
            )
          : ((store && mayKeepPaneSettings(pane)
              ? resolveRecordedFreshAntigravityRestartCommand(
                  pty,
                  session,
                  store.getSettings().disabledTuiAgents,
                  () => this.host.resolveLaunchRuntime(workspace, session.agent)
                )
              : null) ?? this.host.resolveFreshCommand(workspace, session.agent))
      })
      .then((resume) => {
        if (exact && resume) {
          const runtime = resume.launchRuntime
          if (
            !resume.command ||
            (runtime &&
              localAgentHostPlatform(runtime.platform, runtime.pty.shellOverride) !==
                process.platform)
          ) {
            return null
          }
        }
        return resume
      })
      .catch(() => null)
  }
}
