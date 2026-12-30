import type { ReactNode } from 'react'
import { ListRow } from '../components/list/ListRow'
import { MobileSwitch } from '../components/controls/MobileSwitch'
import { runRpcOperation } from '../transport/rpc/rpc-operation'
import { teamProjectGrant, teamProjectRevoke } from './team-operations'
import { TEAM_WRITE, type TeamPage } from './use-team-page'

/** Whether one member has one project. Each switch saves on its own, and their open Orca follows it. */
export function TeamAccessRow({
  page,
  leading,
  title,
  subtitle,
  userId,
  projectId,
  granted
}: {
  page: TeamPage
  leading?: ReactNode
  title: string
  subtitle: string
  userId: string
  projectId: string
  granted: boolean
}) {
  return (
    <ListRow
      leading={leading}
      title={title}
      subtitle={subtitle}
      subtitleLines={1}
      accessory={
        <MobileSwitch
          value={granted}
          disabled={!page.canSave}
          accessibilityLabel={title}
          onValueChange={(on) =>
            void page.change((client) =>
              on
                ? runRpcOperation(client, teamProjectGrant, { userId, projectId }, TEAM_WRITE)
                : runRpcOperation(client, teamProjectRevoke, { userId, projectId }, TEAM_WRITE)
            )
          }
        />
      }
    />
  )
}
