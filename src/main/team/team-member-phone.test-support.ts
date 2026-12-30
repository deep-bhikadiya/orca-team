import type { Connection, TeamServer } from './team-server-people.test-support'

/** The person's phone, let in by their computer as Orca's own apps do it. */
export function phoneOf(
  team: TeamServer,
  computer: Pick<Connection, 'deviceId' | 'connection'>
): Connection {
  const { devices } = team.server['parts'].delegatedPhones.sync(computer.deviceId, [
    { phoneKey: 'phone', name: 'Phone' }
  ])
  const [phone] = devices
  if (!phone?.token) {
    throw new Error('the phone got no pass')
  }
  return team.open(phone.deviceId, {
    ...computer.connection,
    credential: { kind: 'token', deviceToken: phone.token }
  })
}
