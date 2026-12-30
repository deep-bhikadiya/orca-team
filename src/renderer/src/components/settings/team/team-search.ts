import type { SettingsSearchEntry } from '../search/settings-search'
import { translate } from '@/i18n/i18n'
import type { Translate } from '@/i18n/use-translate'
import { searchKeywords } from '../search/settings-search-keywords'

export function getTeamPaneSearchEntries(t: Translate = translate): SettingsSearchEntry[] {
  return [
    {
      title: t('settings.team.title', 'Team'),
      description: t('settings.team.description', 'Who can use this server, and which projects.'),
      keywords: searchKeywords(
        [
          ['settings.team.search.invite', 'invite'],
          ['settings.team.search.members', 'members'],
          ['settings.team.search.people', 'people'],
          ['settings.team.search.admin', 'admin'],
          ['settings.team.search.projects', 'projects'],
          ['settings.team.search.devices', 'devices'],
          ['settings.team.search.activity', 'activity'],
          ['settings.team.search.auditLog', 'audit log'],
          ['settings.team.search.permissions', 'permissions'],
          ['settings.team.search.roles', 'roles']
        ],
        t
      )
    }
  ]
}
