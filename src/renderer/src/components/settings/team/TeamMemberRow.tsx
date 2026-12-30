import React from 'react'
import { Ellipsis } from 'lucide-react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger
} from '@/components/ui/dropdown-menu'
import { TeamFace } from '@/components/team-people/TeamFace'
import { useTranslate } from '@/i18n/use-translate'
import type { RuntimeClientTarget } from '#shared/remote-runtime/host-catalog/runtime-client-target'
import type { TeamUser } from '../../../../../shared/team/team-records'
import { teamRoleLabel } from '../../../../../shared/team/words/team-role-labels'

export type TeamMemberAction = 'projects' | 'role' | 'status' | 'reset' | 'remove'

export function TeamMemberRow({
  target,
  member,
  isSelf,
  busy,
  can,
  onAction
}: {
  target: RuntimeClientTarget
  member: TeamUser
  isSelf: boolean
  busy: boolean
  can: { projects: boolean; role: boolean; people: boolean }
  onAction: (action: TeamMemberAction) => void
}): React.JSX.Element {
  const t = useTranslate()
  const suspended = member.status === 'suspended'
  return (
    <div data-settings-row="" className="flex min-h-12 items-center gap-3 py-2">
      <TeamFace target={target} userId={member.id} name={member.displayName} className="size-8" />
      <span className="min-w-0 flex-1">
        <span className="flex min-w-0 items-center gap-2">
          <span className="truncate text-sm font-medium">{member.displayName}</span>
          {isSelf ? <Badge variant="compactMuted">{t('settings.team.you', 'You')}</Badge> : null}
          {suspended ? (
            <Badge variant="compactOutline">{t('settings.team.suspended', 'Suspended')}</Badge>
          ) : null}
        </span>
        <span className="block truncate text-xs text-muted-foreground">{member.email}</span>
      </span>
      <span className="shrink-0 text-xs text-muted-foreground">
        {teamRoleLabel(member.role, t)}
      </span>
      {member.role === 'member' && can.projects ? (
        <Button variant="outline" size="sm" onClick={() => onAction('projects')}>
          {t('settings.team.action.projects', 'Projects')}
        </Button>
      ) : null}
      {member.role === 'owner' || isSelf || !(can.role || can.people) ? null : (
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button
              variant="ghost"
              size="icon-sm"
              disabled={busy}
              aria-label={t('settings.team.action.more', 'More for {{name}}', {
                name: member.displayName
              })}
            >
              <Ellipsis />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end">
            {can.role ? (
              <DropdownMenuItem onSelect={() => onAction('role')}>
                {member.role === 'admin'
                  ? t('settings.team.action.makeMember', 'Make member')
                  : t('settings.team.action.makeAdmin', 'Make admin')}
              </DropdownMenuItem>
            ) : null}
            {suspended || !can.people ? null : (
              <DropdownMenuItem onSelect={() => onAction('reset')}>
                {t('settings.team.action.reset', 'Reset access')}
              </DropdownMenuItem>
            )}
            {can.role && can.people ? <DropdownMenuSeparator /> : null}
            {can.people ? (
              <>
                <DropdownMenuItem onSelect={() => onAction('status')}>
                  {suspended
                    ? t('settings.team.action.reactivate', 'Reactivate')
                    : t('settings.team.action.suspend', 'Suspend')}
                </DropdownMenuItem>
                <DropdownMenuItem variant="destructive" onSelect={() => onAction('remove')}>
                  {t('settings.team.action.remove', 'Remove')}
                </DropdownMenuItem>
              </>
            ) : null}
          </DropdownMenuContent>
        </DropdownMenu>
      )}
    </div>
  )
}
