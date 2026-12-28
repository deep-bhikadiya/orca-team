// Settings › Team: what admins and members may do. For the owner; each switch saves on its own.
import React, { useEffect, useState } from 'react'
import { toast } from 'sonner'
import { LoadingSpinner } from '@/components/ui/LoadingSpinner'
import { Switch } from '@/components/ui/switch'
import { useMountedRef } from '@/hooks/useMountedRef'
import { useTranslate } from '@/i18n/use-translate'
import type { RuntimeClientTarget } from '../../../../../shared/remote-runtime/host-catalog/runtime-client-target'
import {
  TEAM_ADMIN_CHOICES,
  TEAM_ROLE_CHOICES,
  type TeamRoleChoice,
  type TeamRoleChoices
} from '../../../../../shared/team/team-role-permissions'
import {
  teamPermissionHint,
  teamPermissionLabel
} from '../../../../../shared/team/words/team-role-labels'
import { SettingsGroup } from '../section-layout/SettingsGroup'
import { readTeamRoles, setTeamRolePermission } from './team-client'

type ChangeableRole = keyof TeamRoleChoices
const ROLES: readonly ChangeableRole[] = ['admin', 'member']

function RoleRow({
  label,
  hint,
  cell
}: {
  label: string
  hint?: string | null
  cell: (role: ChangeableRole) => React.ReactNode
}): React.JSX.Element {
  return (
    <div data-settings-row="" className="flex min-h-12 items-center gap-3 py-2">
      <span className="min-w-0 flex-1">
        <span className="block text-sm font-medium">{label}</span>
        {hint ? <span className="block text-xs text-muted-foreground">{hint}</span> : null}
      </span>
      {ROLES.map((role) => (
        <span
          key={role}
          className="flex w-16 shrink-0 justify-center text-xs text-muted-foreground"
        >
          {cell(role)}
        </span>
      ))}
    </div>
  )
}

export function TeamRoles({ target }: { target: RuntimeClientTarget }): React.JSX.Element {
  const t = useTranslate()
  const mounted = useMountedRef()
  const [roles, setRoles] = useState<TeamRoleChoices | null>(null)
  const [saving, setSaving] = useState(false)
  const [failure, setFailure] = useState<string | null>(null)

  useEffect(() => {
    let live = true
    readTeamRoles(target).then(
      (read) => live && setRoles(read),
      (error: unknown) => live && setFailure(error instanceof Error ? error.message : String(error))
    )
    return () => {
      live = false
    }
  }, [target])

  const change = (role: ChangeableRole, permission: TeamRoleChoice, allowed: boolean): void => {
    setSaving(true)
    setTeamRolePermission(target, { role, permission, allowed })
      .then(
        (next) => mounted.current && setRoles(next),
        (error: unknown) => toast.error(error instanceof Error ? error.message : String(error))
      )
      .finally(() => mounted.current && setSaving(false))
  }

  const names: Record<ChangeableRole, string> = {
    admin: t('settings.team.roles.admins', 'Admins'),
    member: t('settings.team.roles.members', 'Members')
  }
  const always = t('settings.team.roles.always', 'Always')
  const never = t('settings.team.roles.never', 'Never')
  return (
    <SettingsGroup
      title={t('settings.team.roles.title', 'What each role may do')}
      description={t(
        'settings.team.roles.description',
        'You can always do everything. Changes apply at once.'
      )}
    >
      {failure ? (
        <p role="alert" className="py-4 text-sm text-destructive">
          {failure}
        </p>
      ) : !roles ? (
        <div className="py-4">
          <LoadingSpinner className="size-4" />
        </div>
      ) : (
        <>
          <div aria-hidden className="flex items-center gap-3 pt-3 pb-2 text-xs font-medium">
            <span className="flex-1" />
            {ROLES.map((role) => (
              <span key={role} className="w-16 shrink-0 text-center">
                {names[role]}
              </span>
            ))}
          </div>
          <RoleRow
            label={t('settings.team.roles.work', 'Use projects, terminals and agents')}
            hint={t(
              'settings.team.roles.workHint',
              'Members only in the projects they were given.'
            )}
            cell={() => always}
          />
          <RoleRow
            label={t(
              'settings.team.roles.server',
              "See every project and session, and change Orca's settings"
            )}
            cell={(role) => (role === 'admin' ? always : never)}
          />
          {TEAM_ADMIN_CHOICES.map((permission) => {
            const label = teamPermissionLabel(permission, t)
            return (
              <RoleRow
                key={permission}
                label={label}
                hint={teamPermissionHint(permission, t)}
                cell={(role) =>
                  TEAM_ROLE_CHOICES[role].includes(permission) ? (
                    <Switch
                      checked={roles[role].includes(permission)}
                      disabled={saving}
                      onCheckedChange={(on) => change(role, permission, on)}
                      aria-label={`${names[role]}: ${label}`}
                    />
                  ) : (
                    never
                  )
                }
              />
            )
          })}
        </>
      )}
    </SettingsGroup>
  )
}
