export const TEAM_STORE_ERROR_CODES = [
  'not_found',
  'invalid_argument',
  'email_taken',
  'owner_exists',
  'owner_protected',
  'invite_unusable',
  'schema_too_new'
] as const

export type TeamStoreErrorCode = (typeof TEAM_STORE_ERROR_CODES)[number]

/** A refusal the store makes on purpose; callers map `code` to their own answer. */
export class TeamStoreError extends Error {
  constructor(
    readonly code: TeamStoreErrorCode,
    message: string
  ) {
    super(message)
    this.name = 'TeamStoreError'
  }
}

export function isTeamStoreErrorCode(value: unknown): value is TeamStoreErrorCode {
  return TEAM_STORE_ERROR_CODES.some((entry) => entry === value)
}
