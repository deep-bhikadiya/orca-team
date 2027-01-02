// Team › Models, effort and speed: a switch in an agent's sheet, and what to tick while it is on.
import { useState } from 'react'
import { ScrollView, View } from 'react-native'
import { MobileSearchField } from '../components/controls/MobileSearchField'
import { MobileSwitch } from '../components/controls/MobileSwitch'
import { MobileNoMatchState } from '../components/feedback/MobileStateView'
import { ListGroup, ListRow } from '../components/list/ListGroup'
import { useMobileTranslation } from '../i18n/use-mobile-translation'
import { triggerSelection } from '../platform/haptics/haptics'
import { SettingsNote, SettingsSection } from '../settings/settings-screen-frame'
import { radii, spacing } from '../theme/mobile-theme'
import { themedStyleSheet, useThemedStyles } from '../theme/themed-styles'
import {
  nativeChatModelSearchMatcher,
  nativeChatModelSearchText
} from '../../../src/shared/native-chat/input/session-options/native-chat-model-search'
import type { LimitRow } from '../../../src/shared/team/agent-limit-rows'
import {
  agentLimitWords,
  limitRowNote
} from '../../../src/shared/team/words/team-agent-limit-words'

const SEARCH_FROM = 13

type ChecklistProps = {
  label: string
  rows: readonly LimitRow[]
  ticked: readonly string[]
  /** Whether the agent's own list is known, so that a row can be missing from it. */
  listed: boolean
  disabled: boolean
  /** Gets every row that is ticked now, in the order of the list. */
  onChange: (ticked: LimitRow[]) => void
}

export function TeamAgentLimitPart({
  hint,
  ticked,
  tickedFirst,
  problem,
  onChange,
  ...list
}: Omit<ChecklistProps, 'ticked' | 'onChange'> & {
  hint: string
  /** Undefined while this isn't limited. */
  ticked: readonly string[] | undefined
  /** As the switch goes on; every row where this is left out. */
  tickedFirst?: readonly LimitRow[]
  /** Why this can't be saved. */
  problem: string | null
  onChange: (ticked: readonly LimitRow[] | undefined) => void
}) {
  return (
    <>
      <SettingsSection footer={hint}>
        <ListRow
          title={list.label}
          wrapTitle
          accessory={
            <MobileSwitch
              value={ticked !== undefined}
              disabled={list.disabled}
              accessibilityLabel={list.label}
              onValueChange={(on) => onChange(on ? (tickedFirst ?? list.rows) : undefined)}
            />
          }
        />
      </SettingsSection>
      {ticked ? <Checklist {...list} ticked={ticked} onChange={onChange} /> : null}
      {problem ? <SettingsNote error>{problem}</SettingsNote> : null}
    </>
  )
}

function Checklist({ label, rows, ticked, listed, disabled, onChange }: ChecklistProps) {
  const styles = useThemedStyles(stylesSheet)
  const t = useMobileTranslation()
  const words = agentLimitWords(t)
  const [query, setQuery] = useState('')
  const long = rows.length >= SEARCH_FROM
  const matches = long ? nativeChatModelSearchMatcher(query) : null
  const shown = matches
    ? rows.filter((row) =>
        matches(nativeChatModelSearchText([row.id, row.label, row.detail ?? '']))
      )
    : rows
  const on = new Set(ticked)
  const allOn = shown.every(({ id }) => on.has(id))
  const tick = (changed: readonly LimitRow[], next: boolean) => {
    const ids = new Set(changed.map(({ id }) => id))
    onChange(rows.filter(({ id }) => (ids.has(id) ? next : on.has(id))))
  }
  const list = (
    <ListGroup>
      {long ? (
        <ListRow
          key="all"
          title={allOn ? words.untickAll : words.tickAll}
          accent
          disabled={disabled}
          onPress={() => tick(shown, !allOn)}
        />
      ) : null}
      {shown.map((row) => (
        <ListRow
          key={`row:${row.id}`}
          title={row.label}
          wrapTitle
          subtitle={
            [row.detail, limitRowNote(row, listed, words)].filter(Boolean).join(' · ') || undefined
          }
          selected={on.has(row.id)}
          accessibilityRole="checkbox"
          disabled={disabled}
          onPress={() => {
            // ListRow ticks a pick; unticking a checkbox is a toggle too.
            if (on.has(row.id)) {
              triggerSelection()
            }
            tick([row], !on.has(row.id))
          }}
        />
      ))}
    </ListGroup>
  )
  return (
    <View role="group" aria-label={label} style={styles.checklist}>
      {long ? (
        <>
          <MobileSearchField
            value={query}
            onChangeText={setQuery}
            placeholder={t('chat.sessionOptionPickers.searchModels', 'Search models')}
          />
          <View style={styles.long}>
            {shown.length > 0 ? (
              <ScrollView
                style={styles.scroll}
                nestedScrollEnabled
                keyboardShouldPersistTaps="handled"
              >
                {list}
              </ScrollView>
            ) : (
              <MobileNoMatchState
                message={t(
                  'chat.sessionOptionPickers.noModelsMatch',
                  'No models match “{{query}}”',
                  { query: query.trim() }
                )}
                onClear={() => setQuery('')}
              />
            )}
          </View>
        </>
      ) : (
        list
      )}
    </View>
  )
}

const stylesSheet = themedStyleSheet(() => ({
  checklist: { marginTop: spacing.md, gap: spacing.sm },
  // One height whatever a search finds, so that the field stays where it is above the keyboard.
  long: { height: 340 },
  scroll: { flexGrow: 0, flexShrink: 1, borderRadius: radii.surface }
}))
