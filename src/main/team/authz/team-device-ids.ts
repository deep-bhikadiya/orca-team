// Orca Team: the ids that tie a paired device to a person, stamped on its caller scope in team mode.
import type { DeviceEntry } from '../../runtime/rpc/server/pairing/device-entry'
import { activeTeamDirectory } from './team-directory'

type TeamDevice = Pick<
  DeviceEntry,
  'deviceId' | 'forkedFrom' | 'parentDeviceId' | 'createdByDeviceId'
>

let findDevice: (deviceId: string) => TeamDevice | undefined = () => undefined

/** Team mode looks up the devices another one came from. */
export function setTeamDeviceLookup(next: typeof findDevice): void {
  findDevice = next
}

/** The device itself, then every device it came from: a phone belongs to whoever paired it. */
export function teamDeviceIdsOf(device: TeamDevice): { teamDeviceIds?: readonly string[] } {
  const directory = activeTeamDirectory()
  if (!directory) {
    return {}
  }
  const teamDeviceIds = new Set<string>()
  const devices: (TeamDevice | undefined)[] = [device]
  for (const one of devices) {
    for (const id of [
      one?.deviceId,
      one?.forkedFrom,
      one?.parentDeviceId,
      one?.createdByDeviceId
    ]) {
      if (id && !teamDeviceIds.has(id)) {
        teamDeviceIds.add(id)
        devices.push(id === one?.deviceId ? undefined : findDevice(id))
      }
    }
  }
  directory.noteDeviceIds([...teamDeviceIds])
  return { teamDeviceIds: [...teamDeviceIds] }
}
