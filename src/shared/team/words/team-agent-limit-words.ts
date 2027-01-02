// Orca Team: the words where the owner and admins limit what members may use with each agent.
import type { LimitRow } from '../agent-limit-rows'
import type { TeamAgentLimit } from '../agent-limits'
import type { TeamTranslate } from './team-role-labels'

const SUMMARY_NAMES = 3

export const agentLimitWords = (t: TeamTranslate) => ({
  title: t('settings.team.limits.title', 'Models, effort and speed'),
  about: t(
    'settings.team.limits.about',
    'Choose what members can use with each agent. The owner and admins can always use everything.'
  ),
  limitModels: t('settings.team.limits.limitModels', 'Limit models'),
  limitModelsHint: t(
    'settings.team.limits.limitModelsHint',
    'Members can use only the models you tick. New models stay blocked until someone ticks them.'
  ),
  limitEfforts: t('settings.team.limits.limitEfforts', 'Limit effort levels'),
  limitEffortsHint: t(
    'settings.team.limits.limitEffortsHint',
    'Members can use only the levels you tick, with every model.'
  ),
  limitSpeeds: t('settings.team.limits.limitSpeeds', 'Limit speed'),
  limitSpeedsHint: t(
    'settings.team.limits.limitSpeedsHint',
    'Members can always use the standard speed. Of the others, they can use only those you tick.'
  ),
  /** Above a long list; with a search, for what it found. */
  tickAll: t('settings.team.limits.tickAll', 'Tick all'),
  untickAll: t('settings.team.limits.untickAll', 'Untick all'),
  needsModel: t('settings.team.limits.needsModel', 'Tick at least one model.'),
  needsEffort: t('settings.team.limits.needsEffort', 'Tick at least one effort level.'),
  onlyUltracode: t('settings.team.limits.onlyUltracode', 'Tick an effort level besides Ultracode.'),
  gone: t('settings.team.limits.gone', 'No longer listed by the agent'),
  /** Beside a name without a version, such as Sonnet, where Sonnet 5.6 is listed too. */
  newest: t('settings.team.limits.newest', 'Always the newest version'),
  noModels: t(
    'settings.team.limits.noModels',
    "This server couldn't list the models of this agent. Check that it is installed and signed in there."
  ),
  noAgents: t(
    'settings.team.limits.noAgents',
    'No agent is set up on this server yet. Turn agents on in Settings > Agents.'
  ),
  /** In place of the summary while a change waits for Save. */
  unsaved: t('settings.team.limits.unsaved', 'Not saved yet'),
  save: t('settings.team.limits.save', 'Save'),
  cancel: t('settings.team.limits.cancel', 'Cancel'),
  /** Saving drops members' connections for a moment, so their apps show the change at once. */
  saved: t('settings.team.limits.saved', 'Saved. Members see the change right away.')
})

/** Always allowed, so it has no row of its own. */
export const standardSpeedName = (t: TeamTranslate): string =>
  t('settings.team.limits.standardSpeed', 'Standard speed')

/** What there is to know about one row, beside its name. */
export const limitRowNote = (
  row: LimitRow,
  listed: boolean,
  words: ReturnType<typeof agentLimitWords>
): string | null => (row.gone && listed ? words.gone : row.newest ? words.newest : null)

/** What stands beside an agent's name while its choices are closed. */
export function agentLimitSummary(
  limit: TeamAgentLimit | undefined,
  rows: { models: readonly LimitRow[]; efforts: readonly LimitRow[] },
  t: TeamTranslate
): string {
  const names = (ids: readonly string[], from: readonly LimitRow[]): string =>
    ids.length > SUMMARY_NAMES
      ? ''
      : ids.map((id) => from.find((row) => row.id === id)?.label ?? id).join(', ')
  const models = limit?.models
  const efforts = limit?.efforts
  const speeds = limit?.speeds
  const parts = [
    models &&
      (names(
        models.map(({ id }) => id),
        rows.models
      ) ||
        t('settings.team.limits.modelCount', '{{number}} models', {
          number: String(models.length)
        })),
    efforts &&
      (names(efforts, rows.efforts) ||
        t('settings.team.limits.effortCount', '{{number}} effort levels', {
          number: String(efforts.length)
        })),
    speeds && [standardSpeedName(t), ...speeds.map(({ id, label }) => label || id)].join(', ')
  ].filter(Boolean)
  return parts.length > 0
    ? parts.join(' · ')
    : t('settings.team.limits.everything', 'Everything is allowed')
}
