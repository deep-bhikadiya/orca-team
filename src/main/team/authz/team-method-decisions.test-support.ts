// What a member may do with the calls that no team rule stops or narrows. Written by hand on purpose, like the
// keys below: team-method-census.test.ts fails when Orca adds a call or a key that nobody has decided on yet.

type Decision = {
  /** Whose things the call is about. */
  about: 'their own things' | 'their projects' | "everyone's"
  why: string
  /** `*` stands for the rest of the name, for services that are one decision as a whole. */
  calls: string
}

export const CALL_DECISIONS: readonly Decision[] = [
  {
    about: 'their projects',
    why: 'Any project, chat, terminal or folder it names is checked; naming none, it reaches nobody.',
    calls: `automation.create folderWorkspace.getPathStatus agentSession.readVisualImage
      terminal.resolveActive terminal.submitInput skills.previewInstall worktree.resolveCallerParent`
  },
  {
    about: 'their projects',
    why: 'Looks only through the repositories that reposOpenTo in team-project-scope.ts leaves it.',
    calls: 'skills.discover'
  },
  {
    about: 'their projects',
    why: 'Its answer is narrowed or its rule is for the whole group, in team-server-wide.ts and team-stream-scope.ts.',
    calls: 'projectGroup.list projectGroup.create session.tabs.listAll session.tabs.subscribeAll'
  },
  {
    about: 'their own things',
    why: 'Belongs to the connection, sign-in or computer that makes the call.',
    calls: `*.unsubscribe session.tabs.unsubscribeAll browser.screencast.ack browser.clientHost.*
      desktopBrowserBridge.* host.declareAccount host.declareClient notifications.reportDesktopPresence
      notifications.pushCoverage pairing.registerDeviceKey pairing.exchangeTicket pairing.renewPhonePass
      pairing.delegatedMobileDevice.sync pairing.delegatedMobileDevice.createOffer
      pairing.pairedDesktop.createMobileOffer pairing.pairedDesktop.listMobile
      pairing.pairedDesktop.revokeMobile runtime.clientEvents.claimLegacyJournalRetirement
      runtime.clientCapabilities.update terminal.ackOutput terminal.setViewerColors files.unwatch
      layout.reportView workspaceCleanup.releaseCodexHistoryDiskUsage workspaceSpace.cancel`
  },
  {
    about: 'their own things',
    why: 'Goes on with something this person started, by a long id only they were given.',
    calls: `agent.wait agentSessionAttachment.* clientWrite.answer clipboard.* files.saveChunk
      files.saveCommit files.uploadCommit files.saveAbort repo.cloneProgress repo.cloneCancel mcpServers.signIn.wait
      mcpServers.signIn.finish mcpServers.signIn.cancel bots.tools.signIn.* mcpServers.cancelProblems browser.pagePromptAnswer
      browser.fileChooserAnswer browser.readPrintPdf browser.releasePrintPdf browser.downloadCopyStream
      browser.releaseDownloadCopy terminal.ensureAgentSession project.readInlineIcons
      sidebarInputs.repoIcons`
  },
  {
    about: 'their own things',
    why: 'Names no bot. What lists bots is cut to theirs in team-bot-calls.ts, which refuses every call about bots that it does not know.',
    calls: `bots.list bots.groups.list bots.roster bots.create bots.agentChoices bots.chats.unseen bots.chats.own
      bots.upNext.unseen bots.request.outcome bots.templates.suggest bots.skillProjects.scan`
  },
  {
    about: 'their own things',
    why: 'Only for a bot, from one of its chats.',
    calls: 'bots.asks bots.items.add bots.composio.setup bots.composio.events'
  },
  {
    about: 'their own things',
    why: 'Orca itself answers only `orca` on the server.',
    calls: 'agentSession.toolCaller agentHooks.prepareCodexForWslPane'
  },
  {
    about: 'their own things',
    why: 'Our own calls, which look at the role themselves.',
    calls: 'team.*'
  },
  {
    about: "everyone's",
    why: 'Only orders or marks lists that everyone shares. What `ui.set` may not set is checked.',
    calls: `repo.reorder worktree.persistSortOrder ui.* agentActivity.* terminal.getAutoRestoreFit
      terminal.setAutoRestoreFit`
  },
  {
    about: "everyone's",
    why: 'What the server is, has installed and is set to. The app asks most of it on its own.',
    calls: `accounts.listData accounts.list accounts.subscribe accounts.antigravityList
      accounts.minimaxCredentialsStatus accounts.zcodePlanCredentialsStatus
      accounts.deepseekCredentialsStatus agentCliUpdate.subscribe
      agentHooks.getClaudeSideloadPolicy agentHooks.status agentSession.agents
      agentSession.subscribeAvailability agentSession.modelCatalog aiVault.searchStatus computer.*
      host.platform host.wsl.* host.pwsh.* host.gitBash.* host.peerDesktops linkPreview.*
      managedRuntime.subscribe managedServer.status mcpServers.previewPaste mobileWeb.* orcaAccount.status
      orcaAccount.subscribe pairedServerAsks.servers plugins.list
      plugins.readPanelEntry preflight.* repo.defaultCreateParent repo.gitAvailable
      runtimeEnvironment.wakeRecipeVm settings.getAgentLaunch
      skills.planBundledOrca skills.getInstallProgress
      ssh.getState ssh.listTargets ssh.listTargetSummaries
      ssh.listRemovedTargetLabels ssh.listEditableTargets terminalDaemon.limit
      terminalDaemon.severedStatus updater.getStatus workspacePorts.probePage`
  },
  {
    about: "everyone's",
    why: 'Sizes and counts for the whole server.',
    calls: `stats.summary workspaceCleanup.codexHistoryDiskUsage
      workspaceCleanup.orcaChatHistoryDiskUsage`
  },
  {
    about: "everyone's",
    why: "Services the server is signed in to once, and its shared agents, phones and browser. The person's own GitHub account decides what GitHub answers.",
    calls: `artifacts.mobileAvailability artifacts.mobileList artifacts.list artifacts.getPublishedLink
      artifacts.share artifacts.publish artifacts.update artifacts.unshare artifacts.delete bitbucket.*
      browser.profileList browser.profileCreate browser.profileDelete browser.profileSetDefault
      browser.profileDetectBrowsers browser.profileImportFromBrowser browser.profileImportSitesFromBrowser
      browser.profileListSourceSites browser.profileCookieRefreshSource browser.profileRefreshCookies
      browser.profileClearGoogleCookies browser.profileClearDefaultCookies browser.profileClearCookies
      browser.extensionList browser.extensionReload browser.identity.get browser.identity.set emulator.*
      github.* gitlab.* jira.* linear.* speech.*`
  }
]

type KeyDecision = {
  why: string
  /** The last part of the field's name. */
  keys: string
  calls: string
}

/** Fields that sound like a project, workspace, chat, terminal or pane, and that no team rule reads. */
export const KEY_DECISIONS: readonly KeyDecision[] = [
  {
    why: "A tab, pane or group in the workspace the call names. What ends a colleague's session is checked.",
    keys: `tabId tabIds newTabId afterTabId fromTabId splitFromTabId activeTabId recentTabIds dirtyTabIds sourceTabId targetTabId
      leafId newLeafId targetLeafId activeLeafId expandedLeafId chatLeafId renamedLeafIds paneKey paneKeys
      groupId toGroupId besideGroupId besideLastGroupId targetGroupId activeGroupId browserTabId pageId
      newPageId ptyId titlesByLeafId terminalHandle providerSession retiredChatSessionId`,
    calls: `layout.apply session.tabs.* markdown.* terminal.create terminal.createAgentSession terminal.adoptOrphans
      terminal.ensureAgentSession terminal.split terminal.reveal agentSession.create agent.launch
      agent.launchReplay files.resolveTerminalPath browser.tabCreate browser.openUrl`
  },
  {
    why: 'A phone tab in the workspace the call names. Without one the call is refused.',
    keys: 'tab',
    calls: 'emulator.closeTab'
  },
  {
    why: "Only where a simulator's tab opens in the server's own window.",
    keys: 'terminal',
    calls: 'emulator.attach'
  },
  {
    why: "Read only for the server's own window. Anyone else is told the usual keys.",
    keys: 'ptyId',
    calls: 'terminal.submitInput'
  },
  {
    why: 'Only compared with the session the call names beside it.',
    keys: 'expectedTerminal expectedPtyId expectedPtyIds closingPaneKeys leafUuid ifParentWorkspace',
    calls: 'terminal.* agentSession.* worktree.set layout.apply'
  },
  {
    why: 'Who made the call or what it grew out of, kept with it as a note.',
    keys: `callerSessionId callerAgentSessionId callerTerminalHandle callerPaneKey originChatSessionId coordinatorHandle
      parentWorktreeId cwdParentWorktree envParentWorkspace forkParentSessionId leadSessionId`,
    calls: '*'
  },
  {
    why: "The agent program's own number of a conversation, which goes with the workspace the call names.",
    keys: 'providerSessionId restoreSourcePaneKey',
    calls: 'agentSession.* terminal.ensureAgentSession'
  },
  {
    why: 'The answer is kept to what the member may see.',
    keys: 'handles workspaces paneKey skipGitWorktreeIds projectKey terminals',
    calls: `terminal.list terminal.resolvePane layout.subscribe workspaceCleanup.* aiVault.searchSessions
      team.terminals.describe team.workspaces.describe`
  },
  {
    why: 'What is shown, marked or folded in lists that everyone shares.',
    keys: '*',
    calls: 'ui.set layout.reportView sidebarInputs.reportView agentActivity.*'
  },
  {
    why: "These services' own projects, repositories, pages and chats.",
    keys: '*',
    calls: 'github.project.* gitlab.* jira.* linear.*'
  },
  {
    why: 'A project or workspace of GitHub, Jira or Linear, or one Orca compares with `repo`.',
    keys: `project projectId projectKey projectHostSetupId ownerRepo linkedLinearIssueWorkspaceId
      defaultJiraProject`,
    calls: `automation.* github.workItemByOwnerRepo worktree.* agent.launch agent.launchReplay skills.*
      repo.update`
  },
  {
    why: 'The heading a project is listed under.',
    keys: 'projectGroupId',
    calls: `repo.update folderWorkspace.getPathStatus agent.launch agent.launchReplay`
  },
  {
    why: 'Its answer leaves out every project the member does not have.',
    keys: 'repoIds',
    calls: 'bots.skillProjects.scan'
  },
  {
    why: 'The name of a project, to tell the bot about.',
    keys: 'project',
    calls: 'bots.takeOver'
  },
  {
    why: 'Counts only for a bot shared with people outside the team.',
    keys: 'newChatId',
    calls: 'bots.session.start'
  },
  {
    why: 'Orca takes only webhooks of the bot that makes the call.',
    keys: 'hookId',
    calls: 'bots.composio.events'
  },
  {
    why: "A page on the member's own computer.",
    keys: 'browserPageId',
    calls: 'browser.clientHost.*'
  },
  {
    why: 'Orca takes it only when it is the project of the set-up the call names.',
    keys: 'pinFolderProjectId',
    calls: 'projectHostSetup.update'
  },
  {
    why: 'The name for a new one; Orca picks another when it is taken.',
    keys: 'setupId',
    calls: 'projectHostSetup.create'
  },
  {
    why: 'Counts only with the secret of the run that makes the call.',
    keys: 'automationId',
    calls: 'worktree.create agent.launch agent.launchReplay'
  },
  {
    why: 'Only yes or no.',
    keys: 'crossWorkspace includeAntigravityIdeSessions reuseSession',
    calls: 'files.resolveTerminalPath aiVault.listSessions automation.*'
  }
]
