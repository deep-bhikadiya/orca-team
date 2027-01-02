// Orca Team: turns on the team layer for `orca serve` when ORCA_TEAM_MODE=1. Off, nothing changes.
import { setHookPaneAccounts } from './accounts/hook-transcripts'
import type { TeamRuntimeRpcServer } from './team-runtime-rpc-server'
import { TeamAdminService } from './admin/team-admin-service'
import { TeamAccountService } from './admin/team-account-service'
import { TeamAccessNotices, addStoppedNotices } from './admin/team-access-notices'
import { TeamRoleService } from './admin/team-role-service'
import { setAgentFacts } from './agent-limits/limits-in-force'
import { AgentLimitService } from './agent-limits/agent-limit-service'
import { savedAgentLimits } from './agent-limits/saved-agent-limits'
import { TeamPersonViews, setTeamPersonViews } from './views/team-person-views'
import { TeamAccessService } from './admin/team-access-service'
import { setTeamRuntime } from './admin/team-runtime'
import { setTeamSessionEnv } from './attribution/team-attribution'
import { recordTeamStarts } from './attribution/team-start-records'
import { noteWorkspaceMade } from './attribution/team-workspaces'
import { TEAM_ACCOUNT_ENV, areTeamAccountsEnabled } from './accounts/account-launch'
import { setProjectChats } from './accounts/project-chats'
import { setProviderLaunchAccount } from './accounts/provider-account'
import { providerLaunchForPerson } from './accounts/provider-launch'
import { readyProjectFolders } from './accounts/shared-env-files'
import { TeamAccounts } from './accounts/team-accounts'
import { startMovingBotHomes } from './accounts/bot-homes-move'
import { setConversationAccounts } from './authz/team-adoption'
import { setTeamOpenFolders } from './authz/team-path-scope'
import { TeamGithubAccounts, teamGithubEnv } from './github/team-github-accounts'
import { restoreChatWriters, setChatWriterServer } from './github/chat-writer'
import { chatGithubEnv, writeChatGitFile } from './github/go-between-config'
import { startProjectGithub } from './github/start-project-github'
import { startAgentPreviews } from './previews/start-agent-previews'
import { startPreviews } from './previews/start-previews'
import { mkdir } from 'node:fs/promises'
import { followBotPeople } from './bots/team-bot-changes'
import { keepChatDoors, setChatDoorServer } from './bots/team-chat-doors'
import { noteOlderBotHomes, recordBotHomes } from './bots/team-bot-homes'
import { TeamSignInService, type TeamOfferMinter } from './auth/team-sign-in'
import { createTeamHttpRoutes } from './http/team-http-routes'
import { TeamSignInThrottle } from './http/team-sign-in-throttle'
import { setTeamHttpHandler } from './http/team-http-registry'
import { TEAM_TRUSTED_PROXIES_ENV, parseTrustedProxies } from './http/team-trusted-proxies'
import { TeamStoreWorkerClient } from './store/team-store-client'
import type { TeamStoreRemote } from './store/team-store-ops'
import { projectOfChat } from './authz/team-named-projects'
import { setTeamDeviceLookup } from './authz/team-device-ids'
import { TeamDirectory, expectTeamDirectory, setActiveTeamDirectory } from './authz/team-directory'
import { isTeamModeEnabled } from './is-team-mode'
import { join } from 'node:path'
import { endAgentsInTerminals } from './terminal-agents/end-terminal-agents'

/** The address members reach this server at, e.g. https://team.example.com. */
export const TEAM_PUBLIC_ADDRESS_ENV = 'ORCA_TEAM_PUBLIC_ADDRESS'

/** orcad brings back what its last stop cut off before it can call `startOrcaTeamMode`. What comes back as a
 *  person waits for that from here on. */
export function expectTeamMode(): void {
  if (isTeamModeEnabled()) {
    expectTeamDirectory()
  }
}

let teamStoreClient: TeamStoreWorkerClient | null = null

export function teamStoreWorkerClient(): TeamStoreWorkerClient {
  teamStoreClient ??= new TeamStoreWorkerClient()
  return teamStoreClient
}

export function startOrcaTeamMode(
  rpc: Pick<
    TeamRuntimeRpcServer,
    | 'createPairingOffer'
    | 'revokeTeamDevice'
    | 'listTeamPairedDevices'
    | 'reconnectTeamMembers'
    | 'teamProjectName'
    | 'terminalOfPane'
    | 'projectOfTerminal'
    | 'listTeamProjectFolders'
    | 'folderOfWorkspace'
    | 'rescanTeamProject'
    | 'onTeamProjectsChanged'
    | 'onWorkspaceMade'
    | 'botHomes'
    | 'chatDoorServer'
    | 'makerOfWorkspace'
    | 'pairedDevice'
    | 'letPhonesIn'
    | 'agentFacts'
  >,
  userDataPath: string,
  pairingAddress: string | null,
  env: NodeJS.ProcessEnv = process.env
): boolean {
  if (!isTeamModeEnabled(env)) {
    return false
  }
  const address = env[TEAM_PUBLIC_ADDRESS_ENV]?.trim() || pairingAddress
  if (!address) {
    console.warn(
      `[team] ${TEAM_PUBLIC_ADDRESS_ENV} is not set; sign-in links will use this host's own address.`
    )
  }
  rpc.letPhonesIn(address)
  const mintOffer: TeamOfferMinter = ({ name, offerTtlMs, phone }) => {
    // Fresh every time: Orca otherwise reuses one pending offer, which would hand one person's link to another.
    const offer = rpc.createPairingOffer({
      address: address ?? null,
      name,
      offerTtlMs,
      scope: phone ? 'mobile' : 'runtime',
      fresh: true
    })
    if (!offer.available) {
      console.warn('[team] sign-in could not mint a pairing offer:', offer)
      return null
    }
    return {
      deviceId: offer.deviceId,
      pairingUrl: offer.pairingUrl,
      webClientUrl: offer.webClientUrl,
      offerExpiresAt: offer.offerExpiresAt
    }
  }
  const store = teamStoreWorkerClient().store(join(userDataPath, 'orca-team', 'team.db'))
  const directory = new TeamDirectory((handle) => rpc.projectOfTerminal(handle), projectOfChat)
  const notices = new TeamAccessNotices()
  setTeamDeviceLookup((deviceId) => rpc.pairedDevice(deviceId))
  setActiveTeamDirectory(directory)
  setChatWriterServer({
    save: async (writer) => {
      await store.recordChatWriter(writer)
      await writeChatGitFile(writer.sessionId, writer.userId)
    },
    projectOf: projectOfChat
  })
  const serverAccounts = areTeamAccountsEnabled(env)
    ? new TeamAccounts({
        store,
        directory,
        projectFolders: () => rpc.listTeamProjectFolders(),
        workspaceFolder: (project) => rpc.folderOfWorkspace(project),
        userDataPath,
        onStopped: (userId, work) =>
          addStoppedNotices(notices, userId, work, (project) => rpc.teamProjectName(project)),
        onFolderOpened: (project) => rpc.rescanTeamProject(project)
      })
    : undefined
  startMovingBotHomes()
  const views = new TeamPersonViews(join(userDataPath, 'orca-team', 'views'))
  setTeamPersonViews(views)
  const syncAccounts = (): void => void serverAccounts?.sync()
  const previews =
    serverAccounts &&
    startPreviews({ store, directory, accounts: serverAccounts, rpc, publicAddress: address, env })
  const changeBots = followBotPeople()
  const onLoaded = (): void => {
    noteOlderBotHomes(directory, rpc.botHomes(), (project) => rpc.makerOfWorkspace(project))
    changeBots()
    syncAccounts()
    previews?.recheck()
    if (serverAccounts) {
      void keepChatDoors((account) => serverAccounts.projectOfAccount(account))
    }
  }
  keepTeamDirectoryFresh(directory, store, views.load(), onLoaded, (userIds) =>
    rpc.reconnectTeamMembers(userIds)
  )
  if (serverAccounts) {
    setProviderLaunchAccount(providerLaunchForPerson)
    rpc.onTeamProjectsChanged(syncAccounts)
    setTeamOpenFolders((project) => serverAccounts.openFolders(project))
    readyProjectFolders(serverAccounts)
    setChatDoorServer({
      ...rpc.chatDoorServer(),
      projectOf: projectOfChat,
      sharedBy: (project) => serverAccounts.sharedBy(project)
    })
    setProjectChats({
      projectOf: projectOfChat,
      accountFor: (project) => serverAccounts.chatAccount(project),
      githubEnv: chatGithubEnv
    })
    setConversationAccounts((userId) => serverAccounts.transcriptAccountsOf(userId))
    setHookPaneAccounts((paneKey) => {
      const handle = rpc.terminalOfPane(paneKey)
      const person = handle ? directory.terminalOwner(handle) : undefined
      return person ? serverAccounts.transcriptAccountsOf(person.id) : []
    })
  }
  const service = new TeamSignInService(store, mintOffer, Date.now, (deviceId, user) =>
    directory.noteLink(deviceId, user)
  )
  const github = new TeamGithubAccounts(store)
  const throttle = new TeamSignInThrottle()
  const agentPreviews = startAgentPreviews({ previews, directory, accounts: serverAccounts })
  const routes = createTeamHttpRoutes(
    service,
    throttle,
    parseTrustedProxies(env[TEAM_TRUSTED_PROXIES_ENV]),
    github
  )
  setTeamHttpHandler(
    (request, response) => agentPreviews(request, response) || routes(request, response)
  )
  const admin = new TeamAdminService({
    store,
    revokeDevice: (deviceId) => rpc.revokeTeamDevice(deviceId),
    listPairedDevices: () => rpc.listTeamPairedDevices(),
    reloadDirectory: requestTeamDirectoryReload,
    publicAddress: address ?? null,
    onAccessEnded: (userId) => {
      github.forget(userId)
      store.removeGithubConnection(userId).catch(() => {})
    }
  })
  const access = new TeamAccessService({
    store,
    reloadDirectory: requestTeamDirectoryReload,
    noteProjects: (userId, projectIds) => directory.noteProjects(userId, projectIds),
    unsavedStarts: () => directory.unsavedStarts(),
    isOwnChat: (projectId) => directory.isOwnChat(projectId)
  })
  const account = new TeamAccountService({
    store,
    throttle,
    revokeDevice: (deviceId) => rpc.revokeTeamDevice(deviceId),
    reloadDirectory: requestTeamDirectoryReload
  })
  github
    .load()
    .catch((error: unknown) => console.warn('[team] could not load GitHub accounts:', error))
  // An empty gh config: a session without its person's token never falls back to the server's login.
  const emptyGhConfigDir = join(userDataPath, 'orca-team', 'gh-none')
  mkdir(emptyGhConfigDir, { recursive: true, mode: 0o700 }).catch(() => {})
  setTeamSessionEnv((person) => ({
    ...teamGithubEnv(person, github.tokenFor(person.id), emptyGhConfigDir),
    // Left empty, the start is refused rather than run as the server.
    ...(serverAccounts && { [TEAM_ACCOUNT_ENV]: String(serverAccounts.accountOf(person.id) ?? '') })
  }))
  setAgentFacts(rpc.agentFacts())
  const roles = new TeamRoleService({ store, reloadDirectory: requestTeamDirectoryReload })
  const agentLimits = new AgentLimitService({ store, reloadDirectory: requestTeamDirectoryReload })
  setTeamRuntime({
    store,
    directory,
    admin,
    access,
    account,
    notices,
    roles,
    agentLimits,
    github,
    serverAccounts,
    previews,
    repositories:
      serverAccounts &&
      startProjectGithub({
        store,
        directory,
        github,
        accounts: serverAccounts,
        projectFolders: () => rpc.listTeamProjectFolders()
      }),
    ownerSetupCode: () => service.ownerSetupCode()
  })
  logOwnerSetupCode(service, address ?? null)
  recordTeamStarts(directory, store)
  recordBotHomes(directory, store)
  rpc.onWorkspaceMade(noteWorkspaceMade)
  endAgentsInTerminals()
  return true
}

/** Tells whoever started a new server how to create its owner. Says nothing once there is one. */
function logOwnerSetupCode(service: TeamSignInService, address: string | null): void {
  service.ownerSetupCode().then(
    (code) => {
      if (code) {
        const page = address ? `${address.replace(/\/+$/, '')}/team/setup` : 'it in a browser'
        console.log(
          `[team] This server has no owner yet. Open ${page} and enter setup code ${code}`
        )
      }
    },
    (error: unknown) => console.warn('[team] could not check for an owner:', error)
  )
}

const RETRY_FIRST_MS = 1_000
const RETRY_MAX_MS = 30_000

export async function reloadTeamDirectory(
  directory: TeamDirectory,
  store: Pick<
    TeamStoreRemote,
    | 'listUsers'
    | 'listDevices'
    | 'listProjectAccess'
    | 'listTerminalOwners'
    | 'listSessionAccess'
    | 'listChatWriters'
    | 'listBotHomes'
    | 'permissionsForRole'
    | 'listSettings'
  >
): Promise<string[]> {
  const [users, links, projects, owners, grants, writers, bots, admin, member, settings] =
    await Promise.all([
      store.listUsers(true),
      store.listDevices(),
      store.listProjectAccess(),
      store.listTerminalOwners(),
      store.listSessionAccess(),
      store.listChatWriters(),
      store.listBotHomes(),
      store.permissionsForRole('admin'),
      store.permissionsForRole('member'),
      store.listSettings()
    ])
  // First, so nobody asks who wrote in a chat before the saved answer is there.
  restoreChatWriters(writers)
  return directory.replace(
    users,
    links,
    projects,
    { owners, grants },
    { admin, member },
    bots,
    savedAgentLimits(settings)
  )
}

let requestReload: (() => void) | null = null

/** Every team change goes through this server; whoever makes one calls this so open connections see it. */
export function requestTeamDirectoryReload(): void {
  requestReload?.()
}

/**
 * `onAccessChanged`: a stream keeps the access it was opened with, so someone who lost a project would
 * go on receiving it, and someone who gained one would not see it.
 */
function keepTeamDirectoryFresh(
  directory: TeamDirectory,
  store: TeamStoreRemote,
  ready: Promise<void>,
  onLoaded: () => void,
  onAccessChanged: (userIds: readonly string[]) => void
): void {
  let retryMs = RETRY_FIRST_MS
  const reload = (): void => {
    reloadTeamDirectory(directory, store).then(
      (changed) => {
        retryMs = RETRY_FIRST_MS
        onLoaded()
        if (changed.length > 0) {
          onAccessChanged(changed)
        }
      },
      (error: unknown) => {
        console.warn('[team] could not load team members, retrying:', error)
        // Calls stay refused until the first load lands, so keep trying with a growing delay.
        setTimeout(reload, retryMs).unref()
        retryMs = Math.min(retryMs * 2, RETRY_MAX_MS)
      }
    )
  }
  requestReload = reload
  void ready.then(reload)
}
