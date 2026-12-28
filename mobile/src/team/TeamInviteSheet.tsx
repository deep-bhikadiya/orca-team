import { useState } from 'react'
import { BottomDrawer } from '../components/bottom-drawer/BottomDrawer'
import { TextField } from '../components/composer-input/TextField'
import { ListRow } from '../components/list/ListRow'
import { SheetHeader } from '../components/nav-bar/SheetHeader'
import { useMobileTranslation } from '../i18n/use-mobile-translation'
import { SettingsNote, SettingsSection } from '../settings/settings-screen-frame'
import { runRpcOperation } from '../transport/rpc/rpc-operation'
import { teamRoleLabel } from '../../../src/shared/team/words/team-role-labels'
import { teamInviteCreate, type PhoneTeamInviteLink } from './team-operations'
import { TeamLinkContent } from './TeamLinkContent'
import { TEAM_WRITE, type TeamPage } from './use-team-page'
import { teamAllows } from './use-team'

type Props = { page: TeamPage; visible: boolean; onClose: () => void }

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/
const DAYS = [1, 3, 7, 30] as const

export function TeamInviteSheet(props: Props) {
  return (
    <BottomDrawer visible={props.visible} onClose={props.onClose}>
      <InviteForm {...props} />
    </BottomDrawer>
  )
}

function InviteForm({ page, onClose }: Props) {
  const t = useMobileTranslation()
  const [email, setEmail] = useState('')
  const [role, setRole] = useState<'member' | 'admin'>('member')
  const [days, setDays] = useState<(typeof DAYS)[number]>(3)
  const [failure, setFailure] = useState<string | null>(null)
  const [created, setCreated] = useState<PhoneTeamInviteLink | null>(null)
  if (created) {
    return (
      <TeamLinkContent
        title={t('settings.team.link.inviteTitle', 'Invite link ready')}
        link={created}
        onClose={onClose}
      />
    )
  }

  const submit = async () => {
    const address = email.trim()
    if (address && !EMAIL.test(address)) {
      setFailure(t('settings.team.invite.emailInvalid', 'Enter a full email address.'))
      return
    }
    setFailure(null)
    const refused = await page.save(async (client) =>
      setCreated(
        await runRpcOperation(
          client,
          teamInviteCreate,
          { role, email: address || null, expiresInHours: days * 24 },
          TEAM_WRITE
        )
      )
    )
    setFailure(refused)
  }
  const roles = teamAllows(page.me, 'members.roles.manage')
    ? (['member', 'admin'] as const)
    : (['member'] as const)

  return (
    <>
      <SheetHeader
        title={t('settings.team.invite.title', 'Invite someone')}
        leading={{ label: t('common.cancel', 'Cancel'), onPress: onClose }}
        trailing={{
          label: t('settings.team.invite.submit', 'Create link'),
          onPress: () => void submit(),
          disabled: !page.canSave
        }}
      />
      {failure ? <SettingsNote error>{failure}</SettingsNote> : null}
      <SettingsSection
        first
        footer={t('settings.team.invite.emailHint', 'With one, only that address can join.')}
      >
        <TextField
          value={email}
          onChangeText={setEmail}
          keyboardType="email-address"
          autoCapitalize="none"
          autoCorrect={false}
          placeholder={t('settings.team.invite.email', 'Email (optional)')}
          accessibilityLabel={t('settings.team.invite.email', 'Email (optional)')}
        />
      </SettingsSection>
      <SettingsSection
        radioGroup
        title={t('settings.team.invite.role', 'Role')}
        footer={
          role === 'admin'
            ? t(
                'settings.team.invite.adminHint',
                'Admins manage people and settings, and see every project.'
              )
            : t(
                'settings.team.invite.memberHint',
                'Members see only the projects you choose after they join.'
              )
        }
      >
        {roles.map((one) => (
          <ListRow
            key={one}
            title={teamRoleLabel(one, t)}
            selected={role === one}
            onPress={() => setRole(one)}
          />
        ))}
      </SettingsSection>
      <SettingsSection radioGroup title={t('settings.team.invite.expires', 'Works for')}>
        {DAYS.map((count) => (
          <ListRow
            key={count}
            title={t('settings.team.invite.days', '{{count}} days', {
              count,
              defaultValue_one: '{{count}} day'
            })}
            selected={days === count}
            onPress={() => setDays(count)}
          />
        ))}
      </SettingsSection>
    </>
  )
}
