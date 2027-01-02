// What a team server refuses a member, sorted by how that member learns of it. Written by hand on purpose: a call or
// a setting that Orca adds is in no list yet, so member-refused-settings.test.ts fails until somebody looks at it.

const list = (names: string): readonly string[] => names.split(/\s+/).filter(Boolean)

/** `*` stands for the rest of a name, for groups that are one decision as a whole. */
export const matchesName = (pattern: string, name: string): boolean =>
  pattern.endsWith('*') ? name.startsWith(pattern.slice(0, -1)) : name === pattern

export const REFUSED_CALLS = {
  /** Settings turns these off for a member. The walk through Settings tries each, as an admin and a member. */
  offInSettings: list(`
    accounts.hostSignInStart accounts.selectCodex agentCliUpdate.run aiVault.setSearchEnabled
    bitbucket.connect bitbucket.disconnect bots.composio.setKey bots.github.unlink bots.linear.unlink
    google.client.export google.default.set jira.disconnect linear.connect linear.disconnect
    mcpServers.copy mcpServers.move pairedServerAsks.setServerAccess settings.mutateAgentLaunch
    settings.update settings.updateTerminalQuickCommands terminalDaemon.setLimit
    skills.executeBundledOrca ui.mutateOrcaHookTrust workspaceCleanup.runNow`),

  /** Pages of Settings ask for these on their own, and do without the answer for a member. */
  askedByPages: list(`
    accounts.antigravityChatAuthDetect accounts.antigravityChatAuthGet
    accounts.antigravityChatSignInSubscribe accounts.antigravityLoginSubscribe
    agentCliUpdate.consentGet bots.access.list bots.composio.key bots.composio.status bots.discord.state
    bots.github.state bots.lark.state bots.linear.state bots.share.status bots.slack.state bots.teams.offered bots.teams.state bots.telegram.state team.providerKeys`),

  /** Next to those in Settings: other states of the same control, and the steps that follow it. */
  behindThose: list(`
    accounts.antigravityAddCurrent accounts.antigravityChatApiKeyClear
    accounts.antigravityChatApiKeySave accounts.antigravityChatApiKeyStatus
    accounts.antigravityChatAuthApply accounts.antigravityChatSignInCancel
    accounts.antigravityChatSignInComplete accounts.antigravityChatSignInStart
    accounts.antigravityLoginUnsubscribe accounts.antigravityReadCurrent accounts.antigravityRemove
    accounts.antigravityRename accounts.antigravityReorder accounts.deepseekClearApiKey
    accounts.deepseekSaveApiKey accounts.hostSignInCancel accounts.hostSignInSubmitCode
    accounts.hostSignInWait accounts.minimaxClear* accounts.minimaxSave* accounts.removeClaude
    accounts.removeCodex accounts.removeData accounts.renameClaude accounts.renameCodex
    accounts.selectClaude accounts.selectData accounts.zcodePlanClearApiKey
    accounts.zcodePlanSaveApiKey agentCliUpdate.consentSet bots.composio.checkLimit
    bots.composio.removeKey bots.connect.* bots.discord.*
    bots.github.setDefaultBot bots.github.users bots.lark.* bots.linear.members
    bots.linear.setDefaultBot bots.links.* bots.slack.* bots.teams.* bots.telegram.* google.client.import
    google.disconnect google.finishSignIn google.signIn.* jira.connect mcpServers.agentFiles.allow
    mcpServers.connect mcpServers.sessions.* mcpServers.setSharedProcess orcaAccount.selectOrg
    orcaAccount.signIn.* orcaAccount.signOut updater.check updater.download updater.install
    workspaceCleanup.applyRules`),

  /** Elsewhere in the app, where the person reads the server's answer or the app goes on without it. */
  elsewhere: list(`
    accounts.antigravityMoveUnheldTerminals accounts.antigravitySelect
    accounts.consumeCodexResetCredit accounts.selectCodexForTarget accounts.useClaudeResetGrant
    bots.access.* bots.avatar.slackIcon.* bots.composio.add bots.composio.app bots.composio.apps
    bots.composio.cancelConnect bots.composio.connect bots.composio.connections
    bots.composio.declineKey bots.composio.disconnect bots.composio.eventsByHand
    bots.composio.eventsStatus bots.composio.remove bots.composio.setUpEvents
    bots.composio.startSetup bots.connection.set bots.googleSetup.*
    bots.imessage.setup bots.share.* bots.teamShares.* bots.tools.setHostMcpServers google.bot.* jira.selectSite layout.reopenHeldPanes layout.startWslHeldPanes
    linear.selectWorkspace managedRuntime.cancel managedRuntime.install managedRuntime.remove
    pairedServerAsks.decide runtime.automaticWork.resume runtimeEnvironment.reconnectWslHost
    runtimeEnvironment.unsavedFiles settings.mutateNativeChatSessionOptions
    settings.updatePRBotAuthorOverride sidebarInputs.read skills.autoUpdateBundledOrca skills.delete
    ssh.addTarget ssh.connect ssh.removeTarget ssh.updateTarget window.*
    workspaceCleanup.deleteOldOrcaChats`),

  /** Not asked by a member's app: only by `orca` on the server, its agents, phones or other servers. */
  notByTheirApp: list(`
    accounts.addClaudeFromConfigDir accounts.addCodexFromHome accounts.addDataFromHome
    accounts.beginClaudeSignIn accounts.cancelClaudeSignIn accounts.finishClaudeSignIn
    accounts.continueLimitedAgents accounts.setHostLaunchEnv accounts.usageLimitedAgents
    agentCliUpdate.auto* agentTeams.* bots.offer.abandon bots.offer.create bots.offer.lookup
    bots.offer.reserve bots.offer.settle botShare.* computer.click
    computer.drag computer.getAppState computer.hotkey computer.launchApp computer.listApps
    computer.listWindows computer.pasteText computer.performSecondaryAction computer.permissions
    computer.pressKey computer.scroll computer.setValue computer.typeText connector.act
    connector.leaveThread connector.postOwner connector.react connector.reply
    connector.wakeReplyPlace desktop.* google.calendar.* google.contacts.* google.docs.*
    google.drive.* google.gmail.* google.readDownload google.sheets.* managedServer.cancelStop managedServer.forget
    managedServer.recover managedServer.rollback managedServer.stop managedServer.update
    mobileRelay.hosts.unwatchRows mobileRelay.hosts.worktrees network.*
    notifications.registerPush notifications.testPush notifications.unregisterPush orcad.*
    pairing.createOffer pairing.getDirectEndpoints pairing.getEndpoints pairing.listDevices
    pairing.provisionRelay pairing.revokeDevice
    plugins.catalog* plugins.consent plugins.dev* plugins.getLogs plugins.install
    plugins.invokeCommand plugins.open plugins.panelAction plugins.refresh plugins.restart
    plugins.setEnabled plugins.setSystemEnabled plugins.shot* plugins.uninstall plugins.update
    sharedBots.phone.* sidebarInputs.activityFacts sidebarInputs.desktopFacts
    sidebarInputs.pairedServerRows sidebarInputs.reviewFacts sidebarInputs.temporal
    sidebarInputs.workspaceCreations sidebarInputs.workspaceRows skills.beginUpload
    skills.cancelInstall skills.cancelUpload skills.commitUpload skills.install skills.installBundle
    skills.removeInstall skills.share skills.uploadChunk speech.openAiKey.clear speech.openAiKey.set
    team.owner.* terminalDaemon.restartSevered`)
} as const

export const isRefusedToMembers = (method: string): boolean =>
  Object.values(REFUSED_CALLS).some((names) => names.some((name) => matchesName(name, method)))

/** The settings a server keeps. A member's `settings.update` changes none of them. */
export const SERVER_SETTINGS = {
  /** Settings turns these off for a member. The walk through Settings tries each, as an admin and a member. */
  offInSettings: list(`
    agentDefaultSurface agentSkillSharingEnabled antigravityChatNaming artifactSharingEnabled
    automaticAccountSwitching botCodeWork botQuestions botsEnabled branchPrefix branchPrefixCustom
    codexShareHistoryAcrossAccounts codexTerminalServerIsolation deleteOrcaChatsWithWorkspace
    experimentalShallowCloneRepack experimentalSlackQuestionCards
    giteaApiBaseUrl hostNotifications minimaxEndpoint minimaxGroupId minimaxUsageModels
    nativeChatAutoContinueAfterUsageLimit nativeChatAutoName nativeChatBackgroundCompaction
    nativeChatClaudeArtifactTool nativeChatIdleCompaction nativeChatIdleStopMinutes
    nativeChatInheritShellEnvironment nativeChatPromptSuggestionsFallback
    nativeChatResumeWorkOnRestart nestWorkspaces nestedWorkerMaxDepth
    orchestrationCoordinatorApprovalsEnabled orchestrationWorkerAutoReleaseEnabled prAutoRefresh
    refreshLocalBaseRefOnWorktreeCreate terminalScopeHistoryByWorktree terminalUseSeparateLightTheme
    workspaceCleanupPolicy workspaceDir worktreeVisibilityDefaults`),

  /** Next to those in Settings: they show once another is on, or are saved with `settings.mutateAgentLaunch`. */
  behindThose: list(`
    agentDefaultArgs agentDefaultEnv antigravityGoogleSignIn antigravityServerAutoUpdateEnabled
    chatNaming defaultTuiAgent deleteAgentTranscriptsWithWorkspace deleteChatHistoryWithWorkspace
    disabledTuiAgents nativeChatPromptSuggestionPredictor nativeChatShellEnvironmentVariables
    pausedAccounts providerAccountOrder
    terminalThemeDark terminalThemeLight zcodePlanSite`),

  /** How a person's own app looks. A browser offers these to its server too, and goes on without it. */
  ownLook: list(`
    compactWorktreeCards experimentalNewWorktreeCardStyle experimentalWorktreeCardV2
    prBotAuthorOverrides worktreeCardDetailsRow`),

  /** Each app keeps its own of these, so Settings never asks a team server to change them. */
  ownChoice: list(`
    agentStatusHooksEnabled botFollowUps claudeSubagentNavigationEnabled defaultLinearTeamSelection
    defaultRepoSelection defaultTaskSource defaultTaskViewPreset experimentalAccountSwitching
    floatingTerminalNewTabMenuLayout githubProjects localBaseRefSuggestionDismissed machineName
    nativeChatCiResultLines nativeChatPermissionMode nativeChatQueueFollowUps newTabMenuLayout
    visibleTaskProviders`),

  /** Saved outside Settings, by an app that goes on without the server's answer. */
  elsewhere: list('botWorkIntro')
} as const
