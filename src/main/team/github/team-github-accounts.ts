// Orca Team: each person's own GitHub token, sealed at rest by the host's secret store and kept in
// memory only to hand to that person's own terminals and agents.
import { getSecretStore } from '../../../shared/secure-storage/secret-store'
import type { TeamStoreRemote } from '../store/team-store-ops'
import type { TeamUser } from '../store/team-store-types'

export type TeamGithubStatus = { connected: boolean; login: string | null; scopes: string | null }

type GithubIdentity = { login: string; scopes: string | null }
export type GithubTokenCheck = (token: string) => Promise<GithubIdentity>

/** A token that could not be connected. The message never holds the token. */
export class TeamGithubError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'TeamGithubError'
  }
}

async function seal(token: string): Promise<string> {
  const store = getSecretStore()
  if (!store.isEncryptionAvailable()) {
    throw new TeamGithubError(
      "This server can't store tokens encrypted, so it did not keep yours. Ask whoever runs it."
    )
  }
  const sealed = store.encryptStringAsync
    ? await store.encryptStringAsync(token)
    : store.encryptString(token)
  return sealed.toString('base64')
}

async function unseal(sealed: string): Promise<string> {
  const store = getSecretStore()
  const cipher = Buffer.from(sealed, 'base64')
  return store.decryptStringAsync ? store.decryptStringAsync(cipher) : store.decryptString(cipher)
}

const UNREACHABLE = 'GitHub could not check that token right now. Try again in a few minutes.'

/** Asks GitHub who the token belongs to; refuses tokens GitHub rejects. */
export const checkGithubToken: GithubTokenCheck = async (token) => {
  // Checked first because fetch repeats a header value it can't send, the token, in its error.
  if (!/^[\w-]+$/.test(token)) {
    throw new TeamGithubError('That does not look like a GitHub token.')
  }
  const response = await fetch('https://api.github.com/user', {
    headers: {
      authorization: `Bearer ${token}`,
      accept: 'application/vnd.github+json',
      'user-agent': 'orca-team'
    },
    signal: AbortSignal.timeout(15_000)
  }).catch(() => {
    throw new TeamGithubError(UNREACHABLE)
  })
  if (!response.ok) {
    throw new TeamGithubError(
      response.status === 401 ? 'GitHub did not accept that token.' : UNREACHABLE
    )
  }
  const body: unknown = await response.json()
  const login =
    typeof body === 'object' && body !== null && 'login' in body && typeof body.login === 'string'
      ? body.login
      : null
  if (!login) {
    throw new TeamGithubError('GitHub did not say who that token belongs to.')
  }
  return { login, scopes: response.headers.get('x-oauth-scopes') }
}

export class TeamGithubAccounts {
  private readonly tokens = new Map<string, { login: string; token: string }>()

  constructor(
    private readonly store: TeamStoreRemote,
    private readonly check: GithubTokenCheck = checkGithubToken
  ) {}

  /** Loads every sealed token once at start; one that no longer unseals is left out. */
  async load(): Promise<void> {
    for (const connection of await this.store.listGithubConnections()) {
      try {
        this.tokens.set(connection.userId, {
          login: connection.login,
          token: await unseal(connection.sealedToken)
        })
      } catch (error) {
        console.warn(`[team] could not unseal ${connection.login}'s GitHub token:`, error)
      }
    }
  }

  async connect(actor: TeamUser, token: string): Promise<TeamGithubStatus> {
    const identity = await this.check(token.trim())
    await this.store.setGithubConnection({
      userId: actor.id,
      login: identity.login,
      sealedToken: await seal(token.trim()),
      scopes: identity.scopes
    })
    this.tokens.set(actor.id, { login: identity.login, token: token.trim() })
    await this.store.appendAudit({
      actorUserId: actor.id,
      action: 'github.connected',
      targetType: 'user',
      targetId: actor.id,
      detail: { login: identity.login }
    })
    return { connected: true, login: identity.login, scopes: identity.scopes }
  }

  async disconnect(actor: TeamUser): Promise<void> {
    await this.store.removeGithubConnection(actor.id)
    this.tokens.delete(actor.id)
    await this.store.appendAudit({
      actorUserId: actor.id,
      action: 'github.disconnected',
      targetType: 'user',
      targetId: actor.id
    })
  }

  forget(userId: string): void {
    this.tokens.delete(userId)
  }

  async status(actor: TeamUser): Promise<TeamGithubStatus> {
    const connection = (await this.store.listGithubConnections()).find(
      (entry) => entry.userId === actor.id
    )
    return connection
      ? { connected: true, login: connection.login, scopes: connection.scopes }
      : { connected: false, login: null, scopes: null }
  }

  tokenFor(userId: string): { login: string; token: string } | undefined {
    return this.tokens.get(userId)
  }
}

const NOT_CONNECTED =
  'Connect your GitHub account to use GitHub from this session: in Orca, open Settings > Your account, then start a new terminal.'

/** The GitHub environment for one person's session: their own token, or a refusal that never falls
 *  back to the server account's GitHub login. Null for the owner without a token: their server's
 *  own setup stays in charge. */
export function teamGithubEnv(
  person: { id: string; role: string },
  token: { login: string; token: string } | undefined,
  emptyGhConfigDir: string
): Record<string, string> | null {
  if (!token && person.role === 'owner') {
    return null
  }
  // Reset inherited helpers (the server account's keychain) before adding this person's own.
  const helper = token
    ? '!f() { echo username=x-access-token; echo "password=$GH_TOKEN"; }; f'
    : `!f() { echo "${NOT_CONNECTED}" >&2; exit 1; }; f`
  return {
    GH_TOKEN: token?.token ?? '',
    GITHUB_TOKEN: token?.token ?? '',
    GH_CONFIG_DIR: emptyGhConfigDir,
    GIT_TERMINAL_PROMPT: '0',
    GIT_CONFIG_COUNT: '2',
    GIT_CONFIG_KEY_0: 'credential.helper',
    GIT_CONFIG_VALUE_0: '',
    GIT_CONFIG_KEY_1: 'credential.https://github.com.helper',
    GIT_CONFIG_VALUE_1: helper
  }
}
