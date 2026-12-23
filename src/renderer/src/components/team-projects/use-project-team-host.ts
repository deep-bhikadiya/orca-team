import { isWebClientLocation } from '@/app-shell/platform/web-client-location'
import { getRuntimeTargetHostId } from '@/runtime/rpc/targets/runtime-client-target'
import { getRepoExecutionHostId } from '../../../../shared/execution-host/execution-host'
import type { Repo } from '../../../../shared/repository/repo-types'
import type { TeamMe } from '../settings/team/team-client'
import { useTeamHosts, type TeamHost } from '../settings/team/use-team-host'

/** The team server with a copy of this project that lets the person do something, and its id there. */
export function useProjectTeamHost(
  repo: Repo,
  hostRepos: ReadonlyMap<string, Repo> | undefined,
  allows: (me: TeamMe) => boolean
): { host: TeamHost; projectId: string } | undefined {
  const hosts = useTeamHosts(true)
  const copies = hostRepos ? [...hostRepos.values()] : [repo]
  return hosts
    .filter((host) => allows(host.me))
    .flatMap((host) => {
      const hostId = getRuntimeTargetHostId(host.target)
      // A browser has one server, which every project is on.
      const copy = copies.find(
        (one) => isWebClientLocation() || getRepoExecutionHostId(one) === hostId
      )
      return copy ? [{ host, projectId: copy.id }] : []
    })[0]
}
