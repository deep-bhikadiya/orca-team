// Orca Team: the ids that tie a paired device to a person, stamped on its caller scope in team mode.
import type { DeviceEntry } from '../../runtime/rpc/server/pairing/device-entry'
import { activeTeamDirectory } from './team-directory'

export function teamDeviceIdsOf(
  device: Pick<DeviceEntry, 'deviceId' | 'forkedFrom' | 'parentDeviceId'>
): { teamDeviceIds?: readonly (string | undefined)[] } {
  const directory = activeTeamDirectory()
  if (!directory) {
    return {}
  }
  const teamDeviceIds = [device.deviceId, device.forkedFrom, device.parentDeviceId]
  directory.noteDeviceIds(teamDeviceIds)
  return { teamDeviceIds }
}
