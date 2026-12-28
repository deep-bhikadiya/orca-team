import type { TeamPreviewAudience } from '../team-previews'
import type { TeamTranslate } from './team-role-labels'

/** Who can see a preview, and what that means for them. */
export function teamPreviewAudienceText(
  audience: TeamPreviewAudience,
  t: TeamTranslate
): { name: string; note: string } {
  return audience === 'everyone'
    ? {
        name: t('team.previews.everyone', 'Everyone'),
        note: t(
          'team.previews.everyoneNote',
          'Anyone with the link can open and use the app, without signing in.'
        )
      }
    : {
        name: t('team.previews.project', 'People with this project'),
        note: t('team.previews.projectNote', 'They sign in to Orca to see it.')
      }
}
