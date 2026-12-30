// Orca Team: who answered an agent's question or permission prompt, for everyone else who reads the chat.
import type { RpcCallerIdentity } from '../../runtime/rpc/callers/rpc-caller-identity'
import { teamDevice, teamDeviceIdsOf } from '../authz/team-device-ids'
import { activeTeamDirectory, type TeamDirectory } from '../authz/team-directory'

/** The server's own window. Its `orca` command is not here: that also runs in members' terminals. */
const SERVER_WINDOW = ['desktop-renderer', 'trusted-local:desktop']

/** The name of the person behind `resolvedBy`, '' when nobody can say who it was, and undefined when it
 *  was the person reading or this is no team server. */
export function otherTeamAnswerer(
  resolvedBy: string,
  caller: RpcCallerIdentity | undefined
): string | undefined {
  const directory = activeTeamDirectory()
  if (!directory?.isLoaded) {
    return undefined
  }
  const reader =
    caller?.kind === 'paired-device' ? personOf(directory, caller.deviceId) : directory.owner()?.id
  const answerer = SERVER_WINDOW.includes(resolvedBy)
    ? directory.owner()?.id
    : personOf(directory, resolvedBy)
  if (answerer && answerer === reader) {
    return undefined
  }
  return (answerer && directory.user(answerer)?.displayName) || ''
}

/** Found through the devices it came from, which the server remembers over a restart, and also for one
 *  that signed out since. Any other id is no device of a person that the server knows. */
function personOf(directory: TeamDirectory, deviceId: string): string | undefined {
  const device = teamDevice(deviceId)
  const principal = directory.principalFor(
    (device && teamDeviceIdsOf(device).teamDeviceIds) ?? [deviceId]
  )
  if (principal.kind === 'member') {
    return principal.userId
  }
  // One without a sign-in was paired by the owner.
  return device && principal.kind === 'owner-pairing' ? directory.owner()?.id : undefined
}
