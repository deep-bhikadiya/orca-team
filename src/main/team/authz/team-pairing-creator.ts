// Orca Team: whose device a link made with `orca pair` becomes.
import {
  getActiveRpcAgentSessionId,
  getActiveRpcTerminalHandle
} from '../../runtime/rpc/callers/active-call'
import { teamDevice } from './team-device-ids'
import { activeTeamDirectory } from './team-directory'

/** The device a new link belongs to. A link with none counts as the owner's, so somebody else's
 *  terminal must have one. */
export function teamPairingCreator(
  creator: string | undefined,
  terminalHandle: string | undefined
): string | undefined {
  const directory = activeTeamDirectory()
  if (!directory) {
    return creator
  }
  // A chat takes messages from several people, so its agent pairs a device for none of them.
  if (getActiveRpcAgentSessionId()) {
    throw new Error("A chat can't pair a device. Open a terminal in Orca and pair from there.")
  }
  if (creator) {
    const device = teamDevice(creator)
    // A browser's session-only key is forgotten after a while; the sign-in it came from stays.
    return device?.ephemeral ? (device.forkedFrom ?? creator) : creator
  }
  const from = getActiveRpcTerminalHandle() ?? terminalHandle
  const starter = from ? directory.terminalOwner(from) : undefined
  if (starter && starter.role !== 'owner') {
    throw new Error(
      "The server can't tell which device this runs on. Open a new terminal in Orca and pair from there."
    )
  }
  return undefined
}
