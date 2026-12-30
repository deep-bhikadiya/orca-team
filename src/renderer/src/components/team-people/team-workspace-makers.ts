// Orca Team: who made each workspace, as its team server last said.
import { callRuntimeRpc } from '@/runtime/rpc/calls/runtime-rpc-call'
import type { RuntimeClientTarget } from '#shared/remote-runtime/host-catalog/runtime-client-target'
import type { TeamWorkspaceMaker } from '#shared/team/team-pictures'
import type { Worktree } from '#shared/worktree/types'
import { TeamLookup, useTeamLookup } from './team-lookup'

type Workspace = Pick<Worktree, 'id' | 'instanceId'>

/** A worktree's id is its path, which another one may use later: that one is a new question. */
const keyOf = ({ id, instanceId = '' }: Workspace): string => `${instanceId}\n${id}`
const idIn = (key: string): string => key.slice(key.indexOf('\n') + 1)

const makers = new TeamLookup<TeamWorkspaceMaker['madeBy']>({
  maxPerCall: 200,
  read: async (target, keys) => {
    const answer = await callRuntimeRpc<{ workspaces: TeamWorkspaceMaker[] }>(
      target,
      'team.workspaces.describe',
      { workspaces: keys.map(idIn) },
      { timeoutMs: 20_000, background: true }
    )
    const made = new Map(answer.workspaces.map(({ workspace, madeBy }) => [workspace, madeBy]))
    return new Map(keys.map((key) => [key, made.get(idIn(key)) ?? null]))
  }
})

export function useTeamWorkspaceMaker(
  target: RuntimeClientTarget | null,
  workspace: Workspace | null
): TeamWorkspaceMaker['madeBy'] {
  return useTeamLookup(makers, target, workspace && keyOf(workspace)) ?? null
}

export const forgetTeamWorkspaceMakers = (): void => makers.forget()
