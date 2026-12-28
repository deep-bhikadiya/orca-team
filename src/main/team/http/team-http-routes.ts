// Orca Team: the team API on Orca's pairing listener, under /team/api/.
import type { IncomingMessage, ServerResponse } from 'node:http'
import { TeamGithubError, type TeamGithubAccounts } from '../github/team-github-accounts'
import {
  TeamSignInError,
  type TeamSignInKind,
  type TeamSignInResult,
  type TeamSignInService
} from '../auth/team-sign-in'
import { TeamStoreError } from '../store/team-store-error'
import { encodeMobilePairingQr } from '../../runtime/rpc/server/pairing/mobile-pairing-qr'
import {
  TeamHttpError,
  isDirectLocalRequest,
  readTeamJsonBody,
  requireString,
  sendTeamJson,
  teamClientAddress
} from './team-http-request'
import { TeamSignInThrottle } from './team-sign-in-throttle'
import { parseTrustedProxies, type TrustedProxies } from './team-trusted-proxies'
import { redirectTo, sendTeamWebPage, type TeamWebPage } from './team-web-pages'

export const TEAM_API_PREFIX = '/team/api/'
const TEAM_PAGES = new Map<string, TeamWebPage>([
  ['/team/sign-in', 'sign-in'],
  ['/team/join', 'join'],
  ['/team/github', 'github'],
  ['/team/setup', 'setup']
])

const GITHUB_ACTIONS = new Set(['status', 'connect', 'disconnect'])

function clientKindOf(body: Record<string, unknown>): TeamSignInKind {
  const kind = body.clientKind ?? 'web'
  if (kind === 'web' || kind === 'desktop' || kind === 'cli' || kind === 'mobile') {
    return kind
  }
  throw new TeamHttpError(
    400,
    'invalid_request',
    '"clientKind" must be web, desktop, cli or mobile.'
  )
}

/** A phone is signed in by scanning its link, so it comes as a picture too. */
async function answerTo(
  body: Record<string, unknown>,
  result: TeamSignInResult
): Promise<TeamSignInResult & { pairingQr?: string }> {
  if (clientKindOf(body) !== 'mobile') {
    return result
  }
  const qr = await encodeMobilePairingQr(result.pairingUrl)
  return qr.ok ? { ...result, pairingQr: qr.qrDataUrl } : result
}

function optionalString(body: Record<string, unknown>, key: string): string | undefined {
  const value = body[key]
  return typeof value === 'string' && value.length <= 120 ? value : undefined
}

const SIGN_IN_ERROR_STATUS: Record<TeamSignInError['code'], number> = {
  invalid_credentials: 401,
  not_set_up: 409,
  already_set_up: 409,
  invalid_request: 400,
  offer_unavailable: 503
}

export function createTeamHttpRoutes(
  service: TeamSignInService,
  throttle = new TeamSignInThrottle(),
  isTrustedProxy: TrustedProxies = parseTrustedProxies(undefined),
  github: Pick<TeamGithubAccounts, 'connect' | 'disconnect' | 'status'> | null = null
): (request: IncomingMessage, response: ServerResponse) => boolean {
  /** Runs one attempt that proves who someone is, within the limits on failed attempts. */
  async function limitFailures<T>(
    request: IncomingMessage,
    body: Record<string, unknown>,
    attempt: (credentials: { email: string; password: string }) => Promise<T>
  ): Promise<T> {
    const email = requireString(body, 'email').trim().toLowerCase()
    const keys = [`ip:${teamClientAddress(request, isTrustedProxy)}`, `email:${email}`]
    if (throttle.isBlocked(keys)) {
      throw new TeamHttpError(429, 'rate_limited', 'Too many attempts. Try again in 15 minutes.')
    }
    try {
      const result = await attempt({ email, password: requireString(body, 'password', 1024) })
      throttle.clear([`email:${email}`])
      return result
    } catch (error) {
      const failedAuth =
        (error instanceof TeamSignInError && error.code === 'invalid_credentials') ||
        (error instanceof TeamStoreError && error.code === 'invite_unusable')
      if (failedAuth) {
        throttle.recordFailure(keys)
      }
      throw error
    }
  }

  async function route(
    request: IncomingMessage,
    response: ServerResponse,
    path: string
  ): Promise<void> {
    if (path === 'status' && request.method === 'GET') {
      sendTeamJson(response, 200, { teamMode: true, ...(await service.status()) })
      return
    }
    if (request.method !== 'POST') {
      throw new TeamHttpError(404, 'not_found', 'Not found.')
    }
    const body = await readTeamJsonBody(request)
    if (path === 'access') {
      const access =
        body.deviceId === undefined
          ? await service.accessOf(requireString(body, 'userId', 100))
          : await service.accessOfDevice(requireString(body, 'deviceId', 100))
      sendTeamJson(response, 200, { access })
      return
    }
    if (path === 'setup-owner' && body.setupCode !== undefined) {
      const result = await limitFailures(request, body, (credentials) =>
        service.setUpOwnerWithCode({
          ...credentials,
          setupCode: requireString(body, 'setupCode', 100),
          displayName: requireString(body, 'displayName', 120),
          clientKind: clientKindOf(body),
          deviceName: optionalString(body, 'deviceName')
        })
      )
      sendTeamJson(response, 201, await answerTo(body, result))
      return
    }
    if (path === 'setup-owner') {
      if (!isDirectLocalRequest(request)) {
        throw new TeamHttpError(
          403,
          'forbidden',
          'Enter the setup code, or set up the owner from a shell on the server itself.'
        )
      }
      const owner = await service.setUpOwner({
        email: requireString(body, 'email'),
        displayName: requireString(body, 'displayName', 120),
        password: requireString(body, 'password', 1024)
      })
      sendTeamJson(response, 201, { user: { id: owner.id, email: owner.email, role: owner.role } })
      return
    }
    if (path === 'sign-in' || path === 'invites/redeem') {
      const result = await limitFailures(request, body, (credentials) => {
        const common = {
          ...credentials,
          clientKind: clientKindOf(body),
          deviceName: optionalString(body, 'deviceName')
        }
        return path === 'sign-in'
          ? service.signIn(common)
          : service.redeemInvite({
              ...common,
              token: requireString(body, 'token', 200),
              displayName: requireString(body, 'displayName', 120)
            })
      })
      sendTeamJson(response, 200, await answerTo(body, result))
      return
    }
    const githubAction = path.startsWith('github/') ? path.slice('github/'.length) : ''
    if (github && GITHUB_ACTIONS.has(githubAction)) {
      const person = await limitFailures(request, body, (credentials) =>
        service.authenticate(credentials)
      )
      if (githubAction === 'connect') {
        await github.connect(person, requireString(body, 'token', 500))
      } else if (githubAction === 'disconnect') {
        await github.disconnect(person)
      }
      const { connected, login } = await github.status(person)
      sendTeamJson(response, 200, { connected, login })
      return
    }
    throw new TeamHttpError(404, 'not_found', 'Not found.')
  }

  /** Until there is an owner every page leads to setup; afterwards setup leads to sign-in. */
  async function sendPage(response: ServerResponse, page: TeamWebPage | undefined): Promise<void> {
    const { setUp } = await service.status()
    if (setUp ? page === 'setup' || !page : page !== 'setup') {
      redirectTo(response, setUp ? '/team/sign-in' : '/team/setup')
    } else if (page) {
      sendTeamWebPage(response, page)
    }
  }

  return (request, response) => {
    const url = request.url ?? ''
    const pathname = url.split('?')[0]
    if (request.method === 'GET' || request.method === 'HEAD') {
      const page = TEAM_PAGES.get(pathname)
      if (page || pathname === '/') {
        sendPage(response, page).catch((error: unknown) => {
          console.warn('[team] could not show a team page:', error)
          response.writeHead(503, { 'content-type': 'text/plain; charset=utf-8' })
          response.end('The team server is not ready. Try again in a moment.')
        })
        return true
      }
    }
    if (!url.startsWith(TEAM_API_PREFIX)) {
      return false
    }
    const path = url.slice(TEAM_API_PREFIX.length).split('?')[0]
    route(request, response, path).catch((error: unknown) => {
      if (error instanceof TeamHttpError) {
        sendTeamJson(response, error.status, { error: error.code, message: error.message })
      } else if (error instanceof TeamSignInError) {
        sendTeamJson(response, SIGN_IN_ERROR_STATUS[error.code], {
          error: error.code,
          message: error.message
        })
      } else if (error instanceof TeamGithubError) {
        sendTeamJson(response, 400, { error: 'github_refused', message: error.message })
      } else if (error instanceof TeamStoreError) {
        const status = error.code === 'not_found' ? 404 : 400
        sendTeamJson(response, status, { error: error.code, message: error.message })
      } else {
        console.warn('[team] team API request failed:', error)
        sendTeamJson(response, 500, {
          error: 'internal',
          message: 'The team server could not answer.'
        })
      }
    })
    return true
  }
}
