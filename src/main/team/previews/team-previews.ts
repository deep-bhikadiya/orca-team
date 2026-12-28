// Orca Team: the previews people started of the apps running in their projects, and who may see each one.
import type {
  TeamPreview,
  TeamPreviewAudience,
  TeamPreviews as TeamPreviewList
} from '../../../shared/team/team-previews'
import { TeamAdminError } from '../admin/team-admin-service'
import type { TeamDirectory } from '../authz/team-directory'
import type { TeamStoreRemote } from '../store/team-store-ops'
import type { StoredPreview } from '../store/team-store-previews'
import type { TeamUser } from '../store/team-store-types'
import { createPreviewId, type PreviewAddress } from './preview-address'
import type { PreviewApps } from './preview-apps'
import type { PreviewGate, PreviewViewer } from './preview-gate'

/** The path on a preview's own address that takes a ticket. */
export const PREVIEW_ENTER_PATH = '/.orca-preview/enter'

type Deps = {
  store: Pick<TeamStoreRemote, 'listPreviews' | 'savePreview' | 'removePreview' | 'appendAudit'>
  directory: Pick<
    TeamDirectory,
    'activeUserIdsFor' | 'principalForDevice' | 'user' | 'owner' | 'isLoaded'
  >
  /** Null for a project that is gone. */
  projectName: (projectId: string) => string | null
  isPaired: (deviceId: string) => boolean
  /** Null while the server has no address for previews. */
  address: PreviewAddress | null
  apps: Pick<PreviewApps, 'list' | 'forget'>
  gate: Pick<PreviewGate, 'ticket'>
}

export class TeamPreviews {
  private readonly previews = new Map<string, StoredPreview>()
  private loading: Promise<void> | null = null
  private lastChange: Promise<unknown> = Promise.resolve()
  private readonly listeners = new Set<() => void>()

  constructor(private readonly deps: Deps) {}

  /** Reads the previews once; after a failure the next caller tries again. */
  load(): Promise<void> {
    this.loading ??= this.deps.store.listPreviews().then(
      (saved) => {
        saved.forEach((preview) => this.previews.set(preview.id, preview))
        this.endOrphans()
      },
      (error: unknown) => {
        this.loading = null
        throw error
      }
    )
    return this.loading
  }

  /** Until the server knows who has which project, nobody sees a preview. */
  get isStarting(): boolean {
    return !this.deps.directory.isLoaded
  }

  /** Called whenever someone may have lost sight of a preview. */
  onChanged(listener: () => void): void {
    this.listeners.add(listener)
  }

  /** People, projects or sign-ins changed. */
  recheck(): void {
    this.deps.apps.forget()
    this.endOrphans()
    this.listeners.forEach((listener) => listener())
    // After a restart also those that nobody has asked for yet.
    this.load().catch((error: unknown) => console.warn('[team] could not read previews:', error))
  }

  private endOrphans(): void {
    for (const preview of this.previews.values()) {
      if (this.isOrphaned(preview)) {
        this.previews.delete(preview.id)
        this.deps.store
          .removePreview(preview.id)
          .catch((error: unknown) => console.warn('[team] could not end a preview:', error))
      }
    }
  }

  /** A preview lasts while its project does and whoever started it has that project. */
  live(id: string): StoredPreview | null {
    const preview = this.previews.get(id)
    return preview && this.hasProject(preview.createdBy, preview.projectId) ? preview : null
  }

  isSignedIn({ userId, deviceId }: PreviewViewer): boolean {
    const principal = this.deps.directory.principalForDevice(deviceId)
    return (
      this.deps.isPaired(deviceId) &&
      (principal.kind === 'member'
        ? principal.status === 'active' && principal.userId === userId
        : principal.kind === 'owner-pairing' && this.deps.directory.owner()?.id === userId)
    )
  }

  maySee(preview: StoredPreview, viewer: PreviewViewer | null): boolean {
    return (
      preview.audience === 'everyone' ||
      (viewer !== null &&
        this.isSignedIn(viewer) &&
        this.hasProject(viewer.userId, preview.projectId))
    )
  }

  async list(actor: TeamUser, projectId: string): Promise<TeamPreviewList> {
    this.requireProject(actor, projectId)
    const { address, apps } = this.deps
    if (!address) {
      return { address: 'missing', apps: [], previews: [] }
    }
    const [running] = await Promise.all([apps.list(projectId, actor.id), this.load()])
    return {
      address: address.onlyHere ? 'this-computer' : 'web',
      apps: running,
      previews: [...this.previews.values()]
        .filter((preview) => preview.projectId === projectId && this.live(preview.id))
        .map((preview) => this.view(actor, preview))
    }
  }

  async start(
    actor: TeamUser,
    projectId: string,
    port: number,
    audience: TeamPreviewAudience
  ): Promise<TeamPreview> {
    this.requireProject(actor, projectId)
    this.requireAddress()
    const running = await this.deps.apps.list(projectId, actor.id)
    if (!running.some((app) => app.port === port)) {
      throw new TeamAdminError(
        'not_found',
        `No app of yours or of this project's chats is running on port ${port}.`
      )
    }
    return this.inTurn(async () => {
      const same = [...this.previews.values()].find(
        (one) => one.projectId === projectId && one.port === port && one.createdBy === actor.id
      )
      if (same) {
        return this.change(actor, same, audience)
      }
      const preview: StoredPreview = {
        id: createPreviewId(),
        projectId,
        port,
        audience,
        createdBy: actor.id,
        createdAt: Date.now()
      }
      await this.deps.store.savePreview(preview)
      this.previews.set(preview.id, preview)
      await this.audit(actor, 'preview.started', preview)
      return this.view(actor, preview)
    })
  }

  setAudience(
    actor: TeamUser,
    projectId: string,
    previewId: string,
    audience: TeamPreviewAudience
  ): Promise<TeamPreview> {
    return this.inTurn(async () =>
      this.change(actor, this.requireOwn(actor, projectId, previewId), audience)
    )
  }

  stop(actor: TeamUser, projectId: string, previewId: string): Promise<void> {
    return this.inTurn(async () => {
      const preview = this.requireOwn(actor, projectId, previewId)
      await this.deps.store.removePreview(previewId)
      this.previews.delete(previewId)
      this.recheck()
      await this.audit(actor, 'preview.stopped', preview)
    })
  }

  /** The address that shows a preview to this person, on whichever browser opens it first. */
  async open(viewer: PreviewViewer, previewId: string, path: string): Promise<string> {
    const { url } = this.requireAddress(previewId)
    await this.load()
    const preview = this.live(previewId)
    // The same words for a preview that is gone and for one of a project the person doesn't have.
    if (!preview || !this.maySee(preview, viewer)) {
      throw new TeamAdminError(
        'not_found',
        "This preview has ended, or it is in a project you don't have."
      )
    }
    return preview.audience === 'everyone'
      ? url + path
      : `${url}${PREVIEW_ENTER_PATH}?ticket=${this.deps.gate.ticket(previewId, viewer, path)}`
  }

  private async change(
    actor: TeamUser,
    preview: StoredPreview,
    audience: TeamPreviewAudience
  ): Promise<TeamPreview> {
    const changed = { ...preview, audience }
    if (preview.audience !== audience) {
      await this.deps.store.savePreview(changed)
      this.previews.set(preview.id, changed)
      this.recheck()
      await this.audit(actor, 'preview.audience', changed)
    }
    return this.view(actor, changed)
  }

  private view(actor: TeamUser, preview: StoredPreview): TeamPreview {
    const { id, port, audience, createdBy } = preview
    return {
      id,
      port,
      audience,
      url: this.requireAddress(id).url,
      startedBy:
        createdBy === actor.id ? null : (this.deps.directory.user(createdBy)?.displayName ?? ''),
      canChange: mayChange(actor, preview)
    }
  }

  private requireAddress(id = ''): { url: string } {
    const { address } = this.deps
    if (!address) {
      throw new TeamAdminError('forbidden', 'This server has no address for previews yet.')
    }
    return { url: address.urlOf(id) }
  }

  private requireOwn(actor: TeamUser, projectId: string, previewId: string): StoredPreview {
    this.requireProject(actor, projectId)
    const preview = this.live(previewId)
    if (preview?.projectId !== projectId) {
      throw new TeamAdminError('not_found', 'This preview has ended.')
    }
    if (!mayChange(actor, preview)) {
      throw new TeamAdminError(
        'forbidden',
        'Only whoever started this preview, the owner and admins can change it.'
      )
    }
    return preview
  }

  private requireProject(actor: TeamUser, projectId: string): void {
    if (!this.hasProject(actor.id, projectId)) {
      throw new TeamAdminError('forbidden', 'You do not have access to that project.')
    }
  }

  private hasProject(userId: string, projectId: string): boolean {
    return (
      this.deps.projectName(projectId) !== null &&
      this.deps.directory.activeUserIdsFor(projectId).includes(userId)
    )
  }

  /** Its person lost the project, so its link must not come back if they get the project again. Says no while
   *  the server is still starting and knows no people or projects. */
  private isOrphaned({ createdBy, projectId }: StoredPreview): boolean {
    return (
      !this.isStarting &&
      this.deps.directory.user(createdBy) !== undefined &&
      this.deps.projectName(projectId) !== null &&
      !this.hasProject(createdBy, projectId)
    )
  }

  private async inTurn<T>(change: () => Promise<T>): Promise<T> {
    const turn = this.lastChange.then(() => this.load()).then(change)
    this.lastChange = turn.catch(() => {})
    return turn
  }

  private async audit(
    actor: TeamUser,
    action: string,
    { projectId, port, audience }: StoredPreview
  ): Promise<void> {
    await this.deps.store.appendAudit({
      actorUserId: actor.id,
      action,
      targetType: 'user',
      targetId: actor.id,
      detail: { projectId, port, audience }
    })
  }
}

const mayChange = (actor: TeamUser, preview: StoredPreview): boolean =>
  actor.role !== 'member' || actor.id === preview.createdBy
