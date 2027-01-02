// A small team whose people are signed in on one laptop each: Olivia the owner, Sam the admin, and the
// members Mia and Ben.
import { ELECTRON_REMOTE_RUNTIME_CLIENT_CAPABILITIES } from '../../../shared/remote-runtime/protocol/electron-remote-runtime-client-capabilities'
import { remoteRuntimeClientCapabilities } from '../../../shared/remote-runtime/remote-runtime-client-capabilities'
import type { TeamAgentLimits } from '#shared/team/agent-limits'
import type { RpcDispatchStreamingOptions } from '../../runtime/rpc/dispatch/dispatcher-stream-options'
import { TeamDirectory, setActiveTeamDirectory } from '../authz/team-directory'
import type { TeamUser } from '../store/team-store-types'

export type Person = 'olivia' | 'sam' | 'mia' | 'ben'

const person = (id: Person, displayName: string, role: TeamUser['role']): TeamUser => ({
  id,
  role,
  displayName,
  email: `${id}@example.com`,
  gitName: null,
  gitEmail: null,
  status: 'active',
  hasPassword: true,
  createdAt: 0,
  updatedAt: 0,
  lastSignInAt: null
})
const TEAM = [
  person('olivia', 'Olivia', 'owner'),
  person('sam', 'Sam', 'admin'),
  person('mia', 'Mia', 'member'),
  person('ben', 'Ben', 'member')
]

/** Turns team mode on with these people. A test ends it with `setActiveTeamDirectory(null)`. */
export function signInTeam({
  projects = {},
  terminals = {},
  limits
}: {
  /** The projects each member may use. */
  projects?: Partial<Record<Person, readonly string[]>>
  /** Whose each terminal is. */
  terminals?: Readonly<Record<string, Person>>
  /** What members may use with each agent. */
  limits?: TeamAgentLimits
} = {}): TeamDirectory {
  const directory = new TeamDirectory()
  directory.replace(
    TEAM,
    TEAM.map(({ id }) => ({
      deviceId: `${id}-laptop`,
      userId: id,
      label: null,
      linkedAt: 0,
      linkedBy: null,
      revokedAt: null
    })),
    Object.entries(projects).flatMap(([userId, ids]) =>
      ids.map((projectId) => ({ userId, projectId }))
    ),
    { owners: Object.entries(terminals).map(([handle, userId]) => ({ handle, userId })) },
    {},
    [],
    limits
  )
  setActiveTeamDirectory(directory)
  return directory
}

/** The caller as the server knows it when a person's desktop app calls. */
export const laptopOf = (id: string) =>
  ({ kind: 'paired-device', deviceId: `${id}-laptop` }) as const

/** What the server's connection code adds to each call that arrives from a person's desktop app. */
export const callFrom = (id: string) =>
  ({
    pairedDeviceId: `${id}-laptop`,
    connectionId: `socket-${id}`,
    clientKind: 'runtime',
    clientCapabilities: remoteRuntimeClientCapabilities(
      ELECTRON_REMOTE_RUNTIME_CLIENT_CAPABILITIES
    ),
    callerScope: { kind: 'runtime-paired', grants: [], teamDeviceIds: [`${id}-laptop`] }
  }) satisfies RpcDispatchStreamingOptions
