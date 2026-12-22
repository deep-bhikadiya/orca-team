// Orca Team: what the owner can turn on or off for each role. Only permissions the server checks on
// every method they cover belong here. Members get none that act on other people: with those they
// could reset an admin and take the account over.

export const TEAM_ADMIN_CHOICES = [
  'members.invite',
  'members.manage',
  'members.roles.manage',
  'access.projects.manage',
  'access.sessions.manage',
  'devices.manage',
  'team.audit.read'
] as const

export type TeamRoleChoice = (typeof TEAM_ADMIN_CHOICES)[number]

export const TEAM_ROLE_CHOICES: Readonly<Record<'admin' | 'member', readonly TeamRoleChoice[]>> = {
  admin: TEAM_ADMIN_CHOICES,
  member: ['members.invite', 'team.audit.read']
}

export type TeamRoleChoices = Record<keyof typeof TEAM_ROLE_CHOICES, TeamRoleChoice[]>

/** Any one of these needs the list of people to act on. */
export const TEAM_PEOPLE_READERS: readonly TeamRoleChoice[] = [
  'members.manage',
  'members.roles.manage',
  'access.projects.manage',
  'access.sessions.manage'
]
