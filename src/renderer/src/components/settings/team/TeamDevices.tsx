// The browsers and apps people are signed in on: a person's own, or everyone else's for an admin.
import React, { useCallback, useEffect, useRef, useState } from 'react'
import { toast } from 'sonner'
import { isWebClientLocation } from '@/app-shell/platform/web-client-location'
import { useConfirmationDialog } from '@/lib/confirmation/confirmation-dialog-context'
import { Button } from '@/components/ui/button'
import { LoadingSpinner } from '@/components/ui/LoadingSpinner'
import { TeamFace } from '@/components/team-people/TeamFace'
import { useTranslate } from '@/i18n/use-translate'
import type { RuntimeClientTarget } from '../../../../../shared/remote-runtime/host-catalog/runtime-client-target'
import type { TeamDevice } from '../../../../../shared/team/team-records'
import { teamDeviceName } from '../../../../../shared/team/words/team-device-name'
import {
  SettingsGroup,
  SettingsGroupScrollRows,
  SettingsGroupSubsection
} from '../section-layout/SettingsGroup'
import { endTeamDevice, readTeamDevices } from './team-client'
import { TeamDeviceRow } from './TeamDeviceRow'
import type { TeamHost } from './use-team-host'

const messageOf = (error: unknown): string =>
  error instanceof Error ? error.message : String(error)

const stillSignedIn = (target: RuntimeClientTarget): Promise<boolean> =>
  readTeamDevices(target).then(
    () => true,
    () => false
  )

export function TeamDevices({
  host,
  whose
}: {
  host: TeamHost
  whose: 'own' | 'others'
}): React.JSX.Element {
  const { target, me } = host
  const t = useTranslate()
  const confirm = useConfirmationDialog()
  const [read, setRead] = useState<{ list: TeamDevice[]; at: number } | null>(null)
  const [failure, setFailure] = useState<string | null>(null)
  const [endingId, setEndingId] = useState<string | null>(null)
  const reads = useRef({ latest: 0 })

  const reload = useCallback(async (): Promise<void> => {
    const turn = ++reads.current.latest
    const settle = (apply: () => void): void => {
      if (reads.current.latest === turn) {
        apply()
      }
    }
    await readTeamDevices(target).then(
      (next) =>
        settle(() => {
          setRead({ list: next, at: Date.now() })
          setFailure(null)
        }),
      (error: unknown) => settle(() => setFailure(messageOf(error)))
    )
  }, [target])

  useEffect(() => {
    const scope = reads.current
    const refresh = (): void => void reload()
    refresh()
    window.addEventListener('focus', refresh)
    return () => {
      scope.latest++
      window.removeEventListener('focus', refresh)
    }
  }, [reload])

  const end = async (device: TeamDevice): Promise<void> => {
    const confirmed = await confirm({
      title: device.current
        ? t('settings.team.devices.endThis', 'Sign out on this device?')
        : device.person && whose === 'others'
          ? t('settings.team.devices.endOther', 'Disconnect {{device}} of {{person}}?', {
              device: teamDeviceName(device, t),
              person: device.person
            })
          : t('settings.team.devices.end', 'Disconnect {{device}}?', {
              device: teamDeviceName(device, t)
            }),
      description:
        device.userId === null
          ? t(
              'settings.team.devices.endPairedDetail',
              'It is cut off at once. To use it again, pair it again on the server.'
            )
          : t(
              'settings.team.devices.endDetail',
              'It is cut off at once. To use it again, sign in with the email and password.'
            ),
      confirmLabel: device.current
        ? t('settings.team.devices.signOut', 'Sign out')
        : t('settings.team.devices.disconnect', 'Disconnect'),
      confirmVariant: 'destructive'
    })
    if (!confirmed) {
      return
    }
    setEndingId(device.deviceId)
    try {
      await endTeamDevice(target, device.deviceId)
    } catch (error) {
      // Ending this very device can cut off the answer, so ask whether it still gets in.
      const cutOff = device.current && !(await stillSignedIn(target))
      if (!cutOff) {
        toast.error(messageOf(error))
        setEndingId(null)
        return
      }
    }
    await reload()
    setEndingId(null)
  }

  if (!read) {
    return failure ? (
      <div className="space-y-3 px-1" role="alert">
        <p className="text-sm text-destructive">{failure}</p>
        <Button variant="outline" size="sm" onClick={() => void reload()}>
          {t('settings.team.retry', 'Retry')}
        </Button>
      </div>
    ) : (
      <LoadingSpinner className="size-4" />
    )
  }

  const shown = read.list.filter((device) => (device.userId === me.user.id) === (whose === 'own'))
  const byPerson = Map.groupBy(shown, (device) => device.userId)
  const rows = (list: TeamDevice[], label: string): React.JSX.Element => (
    <SettingsGroupScrollRows rowCount={list.length} label={label} preserveRowState>
      {list
        .toSorted((a, b) => (b.lastSeenAt ?? 0) - (a.lastSeenAt ?? 0))
        .map((device) => (
          <TeamDeviceRow
            key={device.deviceId}
            device={device}
            readAt={read.at}
            busy={endingId === device.deviceId}
            // A browser logs out on Your account, which also clears what it keeps here.
            onEnd={device.current && isWebClientLocation() ? null : () => void end(device)}
          />
        ))}
    </SettingsGroupScrollRows>
  )
  const title =
    whose === 'own'
      ? t('settings.team.devices.yours', 'Your devices')
      : t('settings.team.devices.others', "Everyone else's devices")
  return (
    <SettingsGroup
      title={title}
      description={
        whose === 'own'
          ? t('settings.team.devices.yoursDetail', 'The browsers and apps you are signed in on.')
          : undefined
      }
    >
      {shown.length === 0 ? (
        <p className="py-4 text-sm text-muted-foreground">
          {t('settings.team.devices.none', 'No devices are signed in.')}
        </p>
      ) : whose === 'own' ? (
        rows(shown, title)
      ) : (
        [...byPerson].map(([userId, list]) => {
          const person =
            userId === null
              ? t('settings.team.devices.paired', 'Paired without signing in')
              : (list[0].person ?? userId)
          return (
            <SettingsGroupSubsection
              key={userId ?? 'paired'}
              title={
                userId === null ? (
                  person
                ) : (
                  <span className="flex min-w-0 items-center gap-2">
                    <TeamFace target={target} userId={userId} name={person} className="size-5" />
                    <span className="min-w-0 truncate">{person}</span>
                  </span>
                )
              }
              description={
                userId === null
                  ? t('settings.team.devices.pairedDetail', 'They can do everything the owner can.')
                  : undefined
              }
            >
              {rows(list, person)}
            </SettingsGroupSubsection>
          )
        })
      )}
    </SettingsGroup>
  )
}
