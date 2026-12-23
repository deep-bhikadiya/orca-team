// Orca Team: the ids that tie a paired device to a person, stamped on its caller scope in team mode.
import type { DeviceEntry } from '../../runtime/rpc/server/pairing/device-entry'
import { activeTeamDirectory } from './team-directory'

export type TeamDevice = Pick<
  DeviceEntry,
  'deviceId' | 'forkedFrom' | 'parentDeviceId' | 'createdByDeviceId' | 'ephemeral'
>

let findDevice: (deviceId: string) => TeamDevice | undefined = () => undefined

/** Team mode looks up the devices another one came from. */
export function setTeamDeviceLookup(next: typeof findDevice): void {
  findDevice = next
}

export function teamDevice(deviceId: string): TeamDevice | undefined {
  return findDevice(deviceId)
}

/** The device, the row its key came from and the computer it is relayed by, not the device that paired it. */
export function ownTeamDeviceIds(deviceId: string): (string | undefined)[] {
  const device = findDevice(deviceId)
  return [deviceId, device?.forkedFrom, device?.parentDeviceId]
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
