// Orca Team: the servers that the person is logging out of right now. What is still under way there is refused, which
// is no news to them.
const leaving = new Set<string>()

export const isLeavingTeamServer = (environmentId: string): boolean => leaving.has(environmentId)
export const isLeavingAnyTeamServer = (): boolean => leaving.size > 0

export function setLeavingTeamServer(environmentId: string, now: boolean): void {
  if (now) {
    leaving.add(environmentId)
  } else {
    leaving.delete(environmentId)
  }
}
