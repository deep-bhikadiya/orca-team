// Team › Models, effort and speed: one agent, and what members may use with it. Changes wait for Save, which
// reconnects every member's apps for a moment.
import { useState } from 'react'
import { ScrollView } from 'react-native'
import { BottomDrawer } from '../components/bottom-drawer/BottomDrawer'
import { MobileAgentIcon } from '../components/icons/MobileAgentIcon'
import { ListRow } from '../components/list/ListRow'
import { SheetHeader } from '../components/nav-bar/SheetHeader'
import { mobileTuiAgentLabel } from '../agents/mobile-tui-agents'
import { NO_HOST_LIST_INPUT } from '../host-screen/catalog/host-list-queries'
import { useMobileTranslation } from '../i18n/use-mobile-translation'
import { SettingsEmptyRow, SettingsNote, SettingsSection } from '../settings/settings-screen-frame'
import { themedStyleSheet, useThemedStyles } from '../theme/themed-styles'
import { runRpcOperation } from '../transport/rpc/rpc-operation'
import { hostRpcErrorText } from '../transport/rpc/rpc-refusal-message'
import type { TuiAgent } from '../../../src/shared/agent-launch/catalog/tui-agent'
import { limitsAnything, type TeamAgentLimit } from '../../../src/shared/team/agent-limits'
import { agentLimitWords } from '../../../src/shared/team/words/team-agent-limit-words'
import {
  allowsTheSame,
  limitEffortsOf,
  limitNamesOf,
  limitProblem
} from '../../../src/shared/team/agent-limit-draft'
import { agentLimitRows } from './team-agent-limit-rows'
import { teamAgentLimitSet } from './team-operations'
import { TeamAgentLimitPart } from './TeamAgentLimitPart'
import { TEAM_WRITE, type TeamPage } from './use-team-page'
import {
  teamAgentLimitsQuery,
  teamAgentModelsQuery,
  useShowAgentLimits,
  useTeamQuery
} from './use-team'

const UNLIMITED: TeamAgentLimit = {}

export function TeamAgentLimitSheet({
  page,
  agent,
  limit,
  onClosed
}: {
  page: TeamPage
  agent: TuiAgent
  /** What is saved; undefined while everything is allowed. */
  limit: TeamAgentLimit | undefined
  onClosed: () => void
}) {
  const styles = useThemedStyles(stylesSheet)
  const t = useMobileTranslation()
  const words = agentLimitWords(t)
  const models = useTeamQuery(teamAgentModelsQuery, page.server, { agent })
  const limits = useTeamQuery(teamAgentLimitsQuery, page.server, NO_HOST_LIST_INPUT)
  const showLimits = useShowAgentLimits(page.server)
  const [open, setOpen] = useState(true)
  /** A change, and what was saved as it was made: it goes once someone else has saved another. */
  const [edit, setEdit] = useState<{ to: TeamAgentLimit; from: TeamAgentLimit | undefined }>()
  const [saving, setSaving] = useState(false)
  const [failure, setFailure] = useState<string | null>(null)

  const listed = models.data ?? []
  const reading = models.isPending || (models.isFetching && listed.length === 0)
  const rows = agentLimitRows(agent, listed, limit, t)
  const shown = (edit && allowsTheSame(edit.from, limit) ? edit.to : limit) ?? UNLIMITED
  const changed = !allowsTheSame(shown, limit)
  const change = (to: TeamAgentLimit) => setEdit({ to, from: limit })
  const modelsProblem = limitProblem({ models: shown.models })
  const effortsProblem = limitProblem({ efforts: shown.efforts })
  const close = () => setOpen(false)

  const save = async () => {
    setFailure(null)
    setSaving(true)
    const refused = await page.save(async (client) => {
      const answer = await runRpcOperation(
        client,
        teamAgentLimitSet,
        {
          agent,
          limit: limitsAnything(shown) ? shown : null,
          was: limit ?? null
        },
        TEAM_WRITE
      )
      showLimits(answer.limits)
    })
    setSaving(false)
    if (refused !== null) {
      setFailure(refused)
      // Someone else may have changed it first.
      void limits.refetch()
      return
    }
    page.toast(words.saved)
    close()
  }

  return (
    <BottomDrawer
      visible={open}
      onClose={close}
      onAfterClose={onClosed}
      dismissible={!saving && !changed}
      contentScrollable={false}
      dragContentToDismiss={false}
    >
      <SheetHeader
        title={mobileTuiAgentLabel(agent)}
        titleLeading={<MobileAgentIcon agentId={agent} size={18} />}
        leading={{ label: words.cancel, onPress: close, disabled: saving }}
        trailing={{
          label: words.save,
          onPress: () => void save(),
          busy: saving,
          disabled: !page.canSave || !changed || modelsProblem !== null || effortsProblem !== null
        }}
      />
      {failure !== null ? <SettingsNote error>{failure}</SettingsNote> : null}
      <ScrollView
        style={styles.body}
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
      >
        {reading ? (
          <SettingsSection>
            <SettingsEmptyRow>{t('common.loading', 'Loading…')}</SettingsEmptyRow>
          </SettingsSection>
        ) : (
          <>
            {listed.length === 0 ? (
              <SettingsSection>
                <ListRow
                  title={models.error ? hostRpcErrorText(models.error, t) : words.noModels}
                  wrapTitle
                  value={t('common.retry', 'Retry')}
                  onPress={() => void models.refetch()}
                />
              </SettingsSection>
            ) : null}
            {rows.models.length > 0 ? (
              <TeamAgentLimitPart
                label={words.limitModels}
                hint={words.limitModelsHint}
                rows={rows.models}
                ticked={shown.models?.map(({ id }) => id)}
                listed={listed.length > 0}
                disabled={saving}
                problem={modelsProblem && words[modelsProblem]}
                onChange={(ticked) => change({ ...shown, models: ticked && limitNamesOf(ticked) })}
              />
            ) : null}
            {rows.efforts.length > 0 ? (
              <TeamAgentLimitPart
                label={words.limitEfforts}
                hint={words.limitEffortsHint}
                rows={rows.efforts}
                ticked={shown.efforts}
                listed={listed.length > 0}
                disabled={saving}
                problem={effortsProblem && words[effortsProblem]}
                onChange={(ticked) =>
                  change({ ...shown, efforts: ticked && limitEffortsOf(ticked) })
                }
              />
            ) : null}
            {rows.speeds.length > 0 ? (
              <TeamAgentLimitPart
                label={words.limitSpeeds}
                hint={words.limitSpeedsHint}
                rows={rows.speeds}
                ticked={shown.speeds?.map(({ id }) => id)}
                tickedFirst={[]}
                listed={listed.length > 0}
                disabled={saving}
                problem={null}
                onChange={(ticked) => change({ ...shown, speeds: ticked && limitNamesOf(ticked) })}
              />
            ) : null}
          </>
        )}
      </ScrollView>
    </BottomDrawer>
  )
}

const stylesSheet = themedStyleSheet(() => ({
  body: { flexGrow: 0, flexShrink: 1 }
}))
