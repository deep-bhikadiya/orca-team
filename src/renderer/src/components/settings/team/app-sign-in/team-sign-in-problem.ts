import type { Translate } from '@/i18n/use-translate'
import type { TeamAppSignInFailure } from '#shared/team/app-sign-in/team-app-sign-in'
import type {
  ParsedTeamServerAddress,
  TeamServerAddressProblem
} from '#shared/team/app-sign-in/team-server-address'

export type TeamSignInField = 'address' | 'email' | 'password' | 'name'
export type TeamSignInProblem = { field: TeamSignInField | null; text: string }

/** Failures that the form shows as text. It handles the others itself. */
type ToldFailure = Exclude<
  TeamAppSignInFailure,
  { problem: 'edge-access' | 'other-person' | 'connection' }
>

function teamAddressProblem(detail: TeamServerAddressProblem, t: Translate): string {
  switch (detail) {
    case 'empty':
      return t('settings.teamAccount.signIn.address.empty', "Enter your team server's address.")
    case 'access-link':
      return t(
        'settings.teamAccount.signIn.address.code',
        'This is a one-time code, not an address. Paste it under Settings → Remote hosts → Add server.'
      )
    case 'invalid':
      return t(
        'settings.teamAccount.signIn.address.invalid',
        "This isn't a server address. It looks like team.example.com."
      )
  }
}

const hostOf = (origin: string): string => (URL.canParse(origin) ? new URL(origin).host : origin)

export function teamSignInProblem(failure: ToldFailure, t: Translate): TeamSignInProblem {
  switch (failure.problem) {
    case 'address':
      return { field: 'address', text: teamAddressProblem(failure.detail, t) }
    case 'unreachable':
      return {
        field: 'address',
        text: t(
          'settings.teamAccount.signIn.unreachable',
          "Orca can't reach {{host}}. Check the address and your internet connection. If both are right, the server may be off.",
          { host: hostOf(failure.origin) }
        )
      }
    case 'not-team-server':
      return {
        field: 'address',
        text: t(
          'settings.teamAccount.signIn.notTeamServer',
          'There is no team server at {{host}}. Ask a team admin for the right address.',
          { host: hostOf(failure.origin) }
        )
      }
    case 'not-set-up':
      return {
        field: 'address',
        text: t(
          'settings.teamAccount.signIn.notSetUp',
          'This team server has no owner yet. Open {{address}} in a browser to set it up.',
          { address: failure.origin }
        )
      }
    case 'credentials':
      return {
        field: 'password',
        text: t(
          'settings.teamAccount.signIn.credentials',
          "The email or password is wrong, or the account can't be used right now. If you forgot your password, ask a team admin."
        )
      }
    case 'rate-limited':
      return {
        field: null,
        text: t(
          'settings.teamAccount.signIn.rateLimited',
          'Too many attempts. Try again in 15 minutes.'
        )
      }
    case 'email-taken':
      return {
        field: 'email',
        text: t(
          'settings.teamAccount.signIn.emailTaken',
          'There is already an account with this email. Sign in with it instead.'
        )
      }
    case 'invite':
      return {
        field: null,
        text: `${failure.message} ${t(
          'settings.teamAccount.signIn.inviteHint',
          'If you need a new invite link, ask a team admin.'
        )}`
      }
    case 'refused':
      return { field: null, text: failure.message }
  }
}

/** The server's own minimum (`TEAM_PASSWORD_MIN_LENGTH`), which refuses a shorter one anyway. */
const MIN_PASSWORD_LENGTH = 10

export type EntryProblem = { field: TeamSignInField; text: string }

/** The first thing that is missing or wrong in what was typed, before the server is asked. */
export function firstEntryProblem(
  entered: {
    parsed: ParsedTeamServerAddress
    joining: boolean
    name: string
    email: string
    password: string
  },
  t: Translate
): EntryProblem | null {
  const { parsed, joining, name, email, password } = entered
  if (!parsed.ok) {
    return { field: 'address', text: teamAddressProblem(parsed.problem, t) }
  }
  if (joining && !name.trim()) {
    return { field: 'name', text: t('settings.teamAccount.signIn.name.empty', 'Enter your name.') }
  }
  if (!email.trim()) {
    return {
      field: 'email',
      text: t('settings.teamAccount.signIn.email.empty', 'Enter your email.')
    }
  }
  if (!password) {
    return {
      field: 'password',
      text: t('settings.teamAccount.signIn.password.empty', 'Enter your password.')
    }
  }
  return joining && password.length < MIN_PASSWORD_LENGTH
    ? {
        field: 'password',
        text: t('settings.teamAccount.password.tooShort', 'Use at least {{count}} characters.', {
          count: MIN_PASSWORD_LENGTH
        })
      }
    : null
}
