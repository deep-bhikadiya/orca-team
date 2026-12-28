// Orca Team: per-person sign-in. A successful sign-in mints a short-lived pairing offer for that
// person and links the device it creates to them, so every later call from that device is theirs.
import type { TeamAccessEnded } from '../../../shared/team/team-access'
import type { TeamStoreRemote } from '../store/team-store-ops'
import type { TeamClientKind, TeamUser } from '../store/team-store-types'
import { TeamStoreError } from '../store/team-store-error'
import {
  createTeamToken,
  hashTeamPassword,
  TEAM_PASSWORD_MIN_LENGTH,
  hashTeamToken,
  verifyTeamPassword
} from './team-secrets'
import { TeamSetupCode } from './team-setup-code'

export const TEAM_OFFER_TTL_MS = 10 * 60_000
export const TEAM_SESSION_TTL_MS = 30 * 24 * 60 * 60_000

/** What somebody signs in on: a browser, the desktop app, the CLI or the phone app. */
export type TeamSignInKind = Exclude<TeamClientKind, 'pairing'> | 'mobile'

export type TeamPairingOffer = {
  deviceId: string
  pairingUrl: string
  webClientUrl: string | null
  offerExpiresAt: number | null
}

/** Mints an offer only this user can be given: offers are never shared between people. */
export type TeamOfferMinter = (args: {
  name: string
  offerTtlMs: number
  userId: string
  /** The phone app takes only links made for phones. */
  phone: boolean
}) => TeamPairingOffer | null

export type TeamSignInResult = {
  user: Pick<TeamUser, 'id' | 'email' | 'displayName' | 'role'>
  pairingUrl: string
  webClientUrl: string | null
  offerExpiresAt: number | null
  sessionExpiresAt: number
}

export class TeamSignInError extends Error {
  constructor(
    readonly code:
      | 'invalid_credentials'
      | 'not_set_up'
      | 'already_set_up'
      | 'invalid_request'
      | 'offer_unavailable',
    message: string
  ) {
    super(message)
    this.name = 'TeamSignInError'
  }
}

const ALREADY_SET_UP = 'This team already has an owner.'
const GENERIC_FAILURE = 'That email and password do not match an active team member.'

function hashNewPassword(password: string): Promise<string> {
  if (password.length < TEAM_PASSWORD_MIN_LENGTH) {
    throw new TeamSignInError(
      'invalid_request',
      `The password needs at least ${TEAM_PASSWORD_MIN_LENGTH} characters.`
    )
  }
  return hashTeamPassword(password)
}

export class TeamSignInService {
  private readonly setupCode = new TeamSetupCode()

  constructor(
    private readonly store: TeamStoreRemote,
    private readonly mintOffer: TeamOfferMinter,
    private readonly now: () => number = Date.now,
    private readonly onDeviceLinked: (deviceId: string, user: TeamUser) => void = () => {}
  ) {}

  async status(): Promise<{ setUp: boolean }> {
    const setUp = (await this.store.getOwner()) !== null
    if (setUp) {
      this.setupCode.retire()
    }
    return { setUp }
  }

  /** Whether a person may still use this server, for a browser whose connection was just refused. */
  async accessOf(userId: string): Promise<'active' | TeamAccessEnded> {
    // An id this server never gave out: nothing is known about it beyond being signed out here.
    return (await this.store.getUser(userId))?.status ?? 'signed-out'
  }

  /** The same for a desktop app, which knows only its own device. The link outlasts the device's pairing. */
  async accessOfDevice(deviceId: string): Promise<'active' | TeamAccessEnded> {
    const link = (await this.store.listDevices()).find((one) => one.deviceId === deviceId)
    return link ? this.accessOf(link.userId) : 'signed-out'
  }

  /** The code the setup page asks for, or null once there is an owner. Only for the server's own log and shell. */
  async ownerSetupCode(): Promise<string | null> {
    await this.status()
    return this.setupCode.current()
  }

  /** First-run only, from the setup page: creates the owner and signs them in on this device. */
  async setUpOwnerWithCode(input: {
    setupCode: string
    email: string
    displayName: string
    password: string
    clientKind: TeamSignInKind
    deviceName?: string
  }): Promise<TeamSignInResult> {
    if ((await this.status()).setUp) {
      throw new TeamSignInError('already_set_up', ALREADY_SET_UP)
    }
    if (!this.setupCode.matches(input.setupCode)) {
      throw new TeamSignInError(
        'invalid_credentials',
        'That setup code is not right. The server makes a new one each time it starts.'
      )
    }
    const owner = await this.setUpOwner(input)
    return this.startSession(owner, input.clientKind, input.deviceName)
  }

  /** First-run only: creates the owner. The caller has checked the setup code, or that the server itself asks. */
  async setUpOwner(input: {
    email: string
    displayName: string
    password: string
  }): Promise<TeamUser> {
    if (await this.store.getOwner()) {
      throw new TeamSignInError('already_set_up', ALREADY_SET_UP)
    }
    const passwordHash = await hashNewPassword(input.password)
    try {
      const owner = await this.store.createUser({
        email: input.email,
        displayName: input.displayName,
        role: 'owner',
        passwordHash
      })
      this.setupCode.retire()
      await this.store.appendAudit({
        actorUserId: owner.id,
        action: 'team.owner.created',
        targetType: 'user',
        targetId: owner.id
      })
      return owner
    } catch (error) {
      if (error instanceof TeamStoreError && error.code === 'owner_exists') {
        throw new TeamSignInError('already_set_up', ALREADY_SET_UP)
      }
      throw error
    }
  }

  async signIn(input: {
    email: string
    password: string
    clientKind: TeamSignInKind
    deviceName?: string
  }): Promise<TeamSignInResult> {
    return this.startSession(await this.authenticate(input), input.clientKind, input.deviceName)
  }

  /** The active person with this email and password. Starts no session and links no device. */
  async authenticate(input: { email: string; password: string }): Promise<TeamUser> {
    if (!(await this.store.getOwner())) {
      throw new TeamSignInError('not_set_up', 'This team server has not been set up yet.')
    }
    const user = await this.store.getUserByEmail(input.email).catch(() => null)
    const hash = user ? await this.store.getPasswordHash(user.id) : null
    const passwordOk = await verifyTeamPassword(input.password, hash)
    if (!user || !passwordOk || user.status !== 'active') {
      if (user) {
        await this.store.appendAudit({
          actorUserId: user.id,
          action: 'auth.sign_in.failed',
          targetType: 'user',
          targetId: user.id
        })
      }
      throw new TeamSignInError('invalid_credentials', GENERIC_FAILURE)
    }
    return user
  }

  /** Creates the member from an invite, then signs them in on this device. */
  async redeemInvite(input: {
    token: string
    email: string
    displayName: string
    password: string
    clientKind: TeamSignInKind
    deviceName?: string
  }): Promise<TeamSignInResult> {
    const passwordHash = await hashNewPassword(input.password)
    const user = await this.store.redeemInvite({
      tokenHash: hashTeamToken(input.token),
      email: input.email,
      displayName: input.displayName,
      passwordHash
    })
    await this.store.appendAudit({
      actorUserId: user.id,
      action: 'members.invite.redeemed',
      targetType: 'user',
      targetId: user.id
    })
    return this.startSession(user, input.clientKind, input.deviceName)
  }

  private async startSession(
    user: TeamUser,
    clientKind: TeamSignInKind,
    deviceName: string | undefined
  ): Promise<TeamSignInResult> {
    const phone = clientKind === 'mobile'
    const kind = phone ? 'phone' : clientKind
    const label = `${user.displayName} · ${deviceName?.trim() || kind}`.slice(0, 80)
    const offer = this.mintOffer({
      name: label,
      offerTtlMs: TEAM_OFFER_TTL_MS,
      userId: user.id,
      phone
    })
    if (!offer) {
      throw new TeamSignInError(
        'offer_unavailable',
        'The server could not create a sign-in link right now.'
      )
    }
    await this.store.linkDevice({
      deviceId: offer.deviceId,
      userId: user.id,
      label,
      linkedBy: user.id
    })
    this.onDeviceLinked(offer.deviceId, user)
    const sessionExpiresAt = this.now() + TEAM_SESSION_TTL_MS
    await this.store.createSession({
      tokenHash: hashTeamToken(createTeamToken()),
      userId: user.id,
      // The table knows no phones, and an older version that is brought back couldn't read a new kind.
      clientKind: phone ? 'pairing' : clientKind,
      expiresAt: sessionExpiresAt,
      deviceId: offer.deviceId,
      label
    })
    await this.store.recordSignIn(user.id)
    await this.store.appendAudit({
      actorUserId: user.id,
      action: 'auth.sign_in',
      actorDeviceId: offer.deviceId,
      targetType: 'device',
      targetId: offer.deviceId
    })
    return {
      user: { id: user.id, email: user.email, displayName: user.displayName, role: user.role },
      pairingUrl: offer.pairingUrl,
      webClientUrl: offer.webClientUrl,
      offerExpiresAt: offer.offerExpiresAt,
      sessionExpiresAt
    }
  }
}
