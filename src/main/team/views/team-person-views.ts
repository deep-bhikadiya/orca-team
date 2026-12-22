// Orca Team: each member's and admin's own view settings (last page, filters, layout). The owner keeps
// using the server's own, which are also what the server had before it became a team server.
import { randomUUID } from 'node:crypto'
import { mkdir, readFile, readdir, rename, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { getDefaultUIState } from '../../../shared/orca-profiles/constants'
import type { PersistedUIState } from '../../../shared/orca-profiles/persisted-ui-state-types'
import { normalizeFeatureInteractions } from '../../../shared/feature-education/interactions/feature-interactions'
import type { FeatureInteractionId } from '../../../shared/feature-education/interactions/feature-interaction-catalog'
import { getPersistedUI } from '../../persistence/applying-settings/ui-state-read'
import { updatePersistedUI } from '../../persistence/applying-settings/ui-state-update'
import { getActiveRpcCaller } from '../../runtime/rpc/callers/active-call'
import { activeTeamDirectory } from '../authz/team-directory'
import { teamPersonForCaller } from '../attribution/team-attribution'

type View = Partial<PersistedUIState>

/** What the whole team shares: the server itself works with these. */
const SHARED = [
  'trustedOrcaHooks',
  'workspaceStatuses',
  'syncTaskStatusFromWorkspaceBoard'
] as const
const SAVE_AFTER_MS = 500
const SUFFIX = '.json'

export class TeamPersonViews {
  private readonly views = new Map<string, View>()
  private readonly saves = new Map<string, NodeJS.Timeout>()

  constructor(private readonly folder: string) {}

  /** Before the server takes calls, so nobody's changes can land on top of an unread file. */
  async load(): Promise<void> {
    const names = await readdir(this.folder).catch(() => [])
    for (const name of names.filter((one) => one.endsWith(SUFFIX))) {
      this.views.set(name.slice(0, -SUFFIX.length), await readView(join(this.folder, name)))
    }
  }

  read(userId: string, server: PersistedUIState): PersistedUIState {
    const own = this.views.get(userId) ?? {}
    const ui = { ...getDefaultUIState(), ...own }
    return { ...getPersistedUI({ ui }, ui.activeView), ...sharedPart(server) }
  }

  /** Keeps the person's part and returns what belongs to the server. */
  write(userId: string, updates: View): View {
    const shared = sharedPart(updates)
    const own = { ...updates }
    // A sign-in link is a secret, and this file isn't sealed: it stays in the person's own app.
    for (const key of [...SHARED, 'browserKagiSessionLink'] as const) {
      delete own[key]
    }
    const view = this.views.get(userId) ?? {}
    const state = { ui: { ...getDefaultUIState(), ...view } }
    let { activeView } = state.ui
    updatePersistedUI(
      {
        state,
        removeRetainedBlob: () => {},
        setActiveView: (next) => {
          const changed = next !== undefined && next !== activeView
          activeView = next ?? activeView
          return changed
        },
        getUI: () => getPersistedUI(state, activeView),
        scheduleSave: () => {},
        notifyUIChanged: () => {
          this.views.set(userId, { ...state.ui, activeView })
          this.saveSoon(userId)
        }
      },
      own
    )
    return shared
  }

  noteFeatureUsed(userId: string, id: FeatureInteractionId): void {
    const used = normalizeFeatureInteractions(this.views.get(userId)?.featureInteractions)
    this.write(userId, {
      featureInteractions: {
        ...used,
        [id]: {
          firstInteractedAt: used[id]?.firstInteractedAt ?? Date.now(),
          interactionCount: (used[id]?.interactionCount ?? 0) + 1
        }
      }
    })
  }

  private saveSoon(userId: string): void {
    if (!this.saves.has(userId)) {
      const save = (): void => {
        this.saves.delete(userId)
        this.save(userId).catch((error: unknown) =>
          console.warn('[team] could not save view settings:', error)
        )
      }
      this.saves.set(userId, setTimeout(save, SAVE_AFTER_MS))
    }
  }

  private async save(userId: string): Promise<void> {
    await mkdir(this.folder, { recursive: true, mode: 0o700 })
    const staged = `${this.path(userId)}.${randomUUID()}.tmp`
    await writeFile(staged, JSON.stringify(this.views.get(userId)), { mode: 0o600 })
    await rename(staged, this.path(userId))
  }

  private path(userId: string): string {
    return join(this.folder, `${userId}${SUFFIX}`)
  }
}

async function readView(path: string): Promise<View> {
  try {
    const saved: unknown = JSON.parse(await readFile(path, 'utf8'))
    return typeof saved === 'object' && saved !== null ? saved : {}
  } catch {
    return {}
  }
}

function sharedPart(ui: View): View {
  return Object.fromEntries(SHARED.filter((key) => key in ui).map((key) => [key, ui[key]]))
}

let active: TeamPersonViews | null = null

export function setTeamPersonViews(views: TeamPersonViews): void {
  active = views
}

/** The caller's account when they have view settings of their own: not the owner, nor without a team. */
function callerWithView(): { views: TeamPersonViews; userId: string } | null {
  const directory = activeTeamDirectory()
  const caller = getActiveRpcCaller()
  if (!active || !directory || caller?.kind !== 'paired-device') {
    return null
  }
  const person = teamPersonForCaller(directory, caller)
  return person && person.role !== 'owner' ? { views: active, userId: person.id } : null
}

/** What the caller sees, given the server's own view settings. */
export function callersView(server: PersistedUIState): PersistedUIState {
  const own = callerWithView()
  return own ? own.views.read(own.userId, server) : server
}

/** Keeps what is the caller's own and returns what the server should save. */
export function withoutCallersView(updates: View): View {
  const own = callerWithView()
  return own ? own.views.write(own.userId, updates) : updates
}

type FeatureStore = {
  getUI?: () => PersistedUIState
  recordFeatureInteraction?: (id: FeatureInteractionId) => PersistedUIState
}

export function recordFeature(
  store: FeatureStore | null,
  id: FeatureInteractionId
): PersistedUIState {
  if (!store?.getUI || !store.recordFeatureInteraction) {
    throw new Error('runtime_unavailable')
  }
  const own = callerWithView()
  if (!own) {
    return store.recordFeatureInteraction(id)
  }
  own.views.noteFeatureUsed(own.userId, id)
  return own.views.read(own.userId, store.getUI())
}
