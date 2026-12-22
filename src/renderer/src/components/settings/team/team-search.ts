import type { SettingsSearchEntry } from '../search/settings-search'
import { translate } from '@/i18n/i18n'
import type { Translate } from '@/i18n/use-translate'
import { searchKeywordTranslator } from '../search/settings-search-keywords'

export function getTeamPaneSearchEntries(t: Translate = translate): SettingsSearchEntry[] {
  const translateSearchKeyword = searchKeywordTranslator(t)
  return [
    {
      title: t('settings.team.title', 'Team'),
      description: t('settings.team.description', 'Who can use this server, and which projects.'),
      keywords: [
        ...translateSearchKeyword('settings.team.search.invite', 'invite'),
        ...translateSearchKeyword('settings.team.search.members', 'members'),
        ...translateSearchKeyword('settings.team.search.people', 'people'),
        ...translateSearchKeyword('settings.team.search.admin', 'admin'),
        ...translateSearchKeyword('settings.team.search.projects', 'projects'),
        ...translateSearchKeyword('settings.team.search.devices', 'devices'),
        ...translateSearchKeyword('settings.team.search.activity', 'activity'),
        ...translateSearchKeyword('settings.team.search.auditLog', 'audit log'),
        ...translateSearchKeyword('settings.team.search.permissions', 'permissions'),
        ...translateSearchKeyword('settings.team.search.roles', 'roles')
      ]
    }
  ]
}
