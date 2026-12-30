// The signed-in person's own part of the Team page: password, GitHub, devices and Log out.
import { useState } from 'react'
import { ListRow } from '../components/list/ListRow'
import { useMobileTranslation } from '../i18n/use-mobile-translation'
import { NO_HOST_LIST_INPUT } from '../host-screen/catalog/host-list-queries'
import { SettingsSection } from '../settings/settings-screen-frame'
import { runRpcOperation } from '../transport/rpc/rpc-operation'
import { teamRoleLabel } from '../../../src/shared/team/words/team-role-labels'
import { teamDeviceRows } from './team-device-rows'
import { TeamGithubSheet } from './TeamGithubSheet'
import { teamGithubDisconnect, teamSignOut } from './team-operations'
import { TeamFace } from './TeamFace'
import { teamPictureRows, useTeamPictureChange } from './team-picture-change'
import { teamReadRows, useTeamDateTime } from './team-read-rows'
import { TeamPasswordSheet } from './TeamPasswordSheet'
import { TEAM_WRITE, type TeamPage } from './use-team-page'
import {
  canManageTeam,
  teamDevicesQuery,
  teamGithubQuery,
  useTeamPictures,
  useTeamQuery
} from './use-team'

export function TeamAccountSections({ page }: { page: TeamPage }) {
  const { me, server } = page
  const t = useMobileTranslation()
  const dateTime = useTeamDateTime()
  const github = useTeamQuery(teamGithubQuery, server, NO_HOST_LIST_INPUT)
  const devices = useTeamQuery(teamDevicesQuery, server, NO_HOST_LIST_INPUT)
  const pictures = useTeamPictures(page, [me.user.id])
  const picture = useTeamPictureChange(page)
  const [sheet, setSheet] = useState<'password' | 'github' | null>(null)
  const thisPhone = devices.data?.find((device) => device.current)
  const newTerminals = t(
    'settings.teamAccount.github.newTerminals',
    'Terminals and agents that are already open keep the old setting, so open new ones.'
  )

  const disconnectGithub = (login: string) =>
    page.ask({
      title: t('settings.teamAccount.github.confirmDisconnect', 'Disconnect {{login}}?', { login }),
      message: t(
        'settings.teamAccount.github.confirmDisconnectDetail',
        'The server forgets the token. To end the token itself, delete it on GitHub.'
      ),
      confirmLabel: t('settings.teamAccount.github.disconnect', 'Disconnect'),
      destructive: true,
      onConfirm: () =>
        void page
          .change((client) => runRpcOperation(client, teamGithubDisconnect, null, TEAM_WRITE))
          .then((done) => done && page.toast(newTerminals))
    })
  const logOut = () =>
    page.ask({
      title: t('team.phone.logOutTitle', 'Log out on this phone?'),
      message: t(
        'team.phone.logOutDetail',
        'This phone loses access to the server at once. To use it again, sign in with the email and password.'
      ),
      confirmLabel: t('settings.teamAccount.logOut.action', 'Log out'),
      destructive: true,
      onConfirm: () =>
        void page.change((client) => runRpcOperation(client, teamSignOut, null, TEAM_WRITE))
    })

  return (
    <>
      <SettingsSection
        first={!canManageTeam(me)}
        title={t('settings.teamAccount.signedInAs', 'Signed in as')}
      >
        <ListRow
          leading={
            <TeamFace
              userId={me.user.id}
              name={me.user.displayName}
              picture={pictures.get(me.user.id)}
            />
          }
          title={me.user.displayName}
          subtitle={me.user.email}
          value={teamRoleLabel(me.user.role, t)}
        />
        {teamPictureRows(page, picture, pictures.has(me.user.id), t)}
        <ListRow
          title={t('settings.teamAccount.password.change', 'Change password')}
          navigates
          disabled={!page.canSave}
          onPress={() => setSheet('password')}
        />
      </SettingsSection>
      <SettingsSection
        title={t('settings.teamAccount.github.title', 'GitHub')}
        footer={
          github.data?.connected
            ? t(
                'settings.teamAccount.github.connectedHint',
                'Git and gh in your terminals and agents use this account.'
              )
            : me.user.role === 'owner'
              ? t(
                  'settings.teamAccount.github.ownerHint',
                  "Git and gh in your terminals and agents use the server's own GitHub setup until you connect."
                )
              : t(
                  'settings.teamAccount.github.missingHint',
                  "Git and gh in your terminals and agents can't sign in to GitHub until you connect."
                )
        }
      >
        {teamReadRows(github, t, ({ connected, login }) => [
          <ListRow
            key="account"
            title={
              connected
                ? t('settings.teamAccount.github.connectedAs', 'Connected as {{login}}', {
                    login: login ?? ''
                  })
                : t('settings.teamAccount.github.notConnected', 'Not connected')
            }
            value={
              connected
                ? t('settings.teamAccount.github.replace', 'Replace')
                : t('settings.teamAccount.github.connect', 'Connect')
            }
            navigates
            disabled={!page.canSave}
            onPress={() => setSheet('github')}
          />,
          connected ? (
            <ListRow
              key="disconnect"
              title={t('settings.teamAccount.github.disconnect', 'Disconnect')}
              destructive
              disabled={!page.canSave}
              onPress={() => disconnectGithub(login ?? 'GitHub')}
            />
          ) : null
        ])}
      </SettingsSection>
      <SettingsSection
        title={t('settings.team.devices.yours', 'Your devices')}
        footer={t(
          'settings.team.devices.yoursDetail',
          'The browsers and apps you are signed in on.'
        )}
      >
        {teamReadRows(devices, t, (list) =>
          teamDeviceRows(
            list.filter((device) => device.userId === me.user.id),
            page,
            t,
            dateTime
          )
        )}
      </SettingsSection>
      {/* A phone paired on the server itself never signed in, so it has nothing to log out of. */}
      {thisPhone?.userId === me.user.id ? (
        <SettingsSection>
          <ListRow
            title={t('settings.teamAccount.logOut.action', 'Log out')}
            destructive
            disabled={!page.canSave}
            onPress={logOut}
          />
        </SettingsSection>
      ) : null}
      <TeamPasswordSheet
        page={page}
        visible={sheet === 'password'}
        onClose={() => setSheet(null)}
      />
      <TeamGithubSheet
        page={page}
        visible={sheet === 'github'}
        onClose={() => setSheet(null)}
        onConnected={() => page.toast(newTerminals)}
      />
    </>
  )
}
