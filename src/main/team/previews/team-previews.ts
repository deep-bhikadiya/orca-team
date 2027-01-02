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
import { createPreviewCode, previewIdOf, type PreviewAddress } from './preview-address'
import { placeOf, type PreviewApps } from './preview-apps'
import type { PreviewGate, PreviewViewer } from './preview-gate'
import {
  appOnPort,
  auditOf,
  isPreviewOf,
  mayChange,
  ownerOf,
  type PreviewActor,
  type StartOptions
} from './preview-rules'

/** The path on a preview's own address that takes a ticket. */
export const PREVIEW_ENTER_PATH = '/.orca-preview/enter'

type Deps = {
  store: Pick<
    TeamStoreRemote,
    'listPreviews' | 'savePreview' | 'removePreview' | 'ensurePreviewCode' | 'appendAudit'
  >
  directory: Pick<
    TeamDirectory,
    'activeUserIdsFor' | 'principalForDevice' | 'user' | 'owner' | 'isLoaded'
  >
  /** Null for a project that is gone. */
  projectName: (projectId: string) => string | null
  isPaired: (deviceId: string) => boolean
  /** Null while the server has no address for previews. */
  address: PreviewAddress | null
  apps: Pick<PreviewApps, 'list' | 'isRunning' | 'forget'>
  gate: Pick<PreviewGate, 'ticket'>
}

export class TeamPreviews {
  private readonly previews = new Map<string, StoredPreview>()
  private readonly codes = new Map<string, string>()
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

  async list(actor: PreviewActor, projectId: string): Promise<TeamPreviewList> {
    this.requireProject(actor, projectId)
    const { address, apps } = this.deps
    if (!address) {
      return { address: 'missing', apps: [], previews: [] }
    }
    const [all] = await Promise.all([apps.list(projectId, ownerOf(actor)), this.load()])
    const running = [...new Map(all.map((app) => [app.port, app])).values()]
    const previews = [...this.previews.values()].filter(
      (preview) => preview.projectId === projectId && this.live(preview.id)
    )
    return {
      address: address.onlyHere ? 'this-computer' : 'web',
      apps: running.map((app) => ({
        port: app.port,
        startedBy: app.startedBy,
        hasPreview: previews.some(
          (preview) => preview.port === app.port && isPreviewOf(preview, app, actor)
        )
      })),
      previews: await Promise.all(previews.map((preview) => this.view(actor, preview)))
    }
  }

  /** Whether this one is still there, also while nobody may see it. Another app's at the same link is not, and
   *  neither is one of a chat without a project that was deleted. */
  has({ id, createdAt }: Pick<StoredPreview, 'id' | 'createdAt'>): boolean {
    const preview = this.previews.get(id)
    return preview?.createdAt === createdAt && this.deps.projectName(preview.projectId) !== null
  }

  /** Without an audience, a preview keeps its own and a new one is for people with the project. A port has one
   *  id for good, so a preview of another app that ran there gives way, and its audience goes with it. */
  async start(
    actor: PreviewActor,
    projectId: string,
    port: number,
    audience?: TeamPreviewAudience,
    { kept, gone, opensOnly = false }: StartOptions = {}
  ): Promise<TeamPreview> {
    this.requireProject(actor, projectId)
    this.requireAddress()
    const running = await this.deps.apps.list(projectId, ownerOf(actor))
    const app = appOnPort(running, port, actor, kept)
    return this.inTurn(async () => {
      const id = previewIdOf(await this.codeOf(projectId), port)
      gone?.throwIfAborted()
      const before = this.live(id)
      if (before && isPreviewOf(before, app, actor)) {
        const isTheirs = opensOnly && before.createdBy !== actor.id
        return this.change(actor, before, (isTheirs ? null : audience) ?? before.audience)
      }
      // Two apps can hold one port, on different addresses of this computer.
      const isSomeoneElses = before && !mayChange(actor, before)
      if (isSomeoneElses && (await this.deps.apps.isRunning(placeOf(before)))) {
        throw new TeamAdminError(
          'forbidden',
          `Port ${port} has a preview of someone else's app, which is still running. Use another port.`
        )
      }
      const preview: StoredPreview = {
        id,
        projectId,
        port,
        audience: audience ?? 'project',
        createdBy: actor.id,
        createdAt: Date.now(),
        app: {
          ofChats: app.startedBy === 'project',
          folder: app.folders[0],
          commandHash: app.commandHash
        }
      }
      await this.deps.store.savePreview(preview)
      this.previews.set(id, preview)
      if (before) {
        this.recheck()
      }
      await this.deps.store.appendAudit(auditOf(actor, 'preview.started', preview))
      return this.view(actor, preview)
    })
  }

  setAudience(
    actor: PreviewActor,
    projectId: string,
    previewId: string,
    audience: TeamPreviewAudience
  ): Promise<TeamPreview> {
    return this.inTurn(async () =>
      this.change(actor, this.requireOwn(actor, projectId, previewId), audience)
    )
  }

  stop(actor: PreviewActor, projectId: string, previewId: string): Promise<void> {
    return this.inTurn(async () => {
      const preview = this.requireOwn(actor, projectId, previewId)
      await this.deps.store.removePreview(previewId)
      this.previews.delete(previewId)
      this.recheck()
      await this.deps.store.appendAudit(auditOf(actor, 'preview.stopped', preview))
    })
  }

  /** The address that shows a preview to this person, on whichever browser opens it first. Without a sign-in only
   *  those for everyone have one. */
  async open(viewer: PreviewViewer | null, previewId: string, path: string): Promise<string> {
    this.requireAddress()
    await this.load()
    const preview = this.live(previewId)
    // The same words for a preview that is gone and for one of a project the person doesn't have.
    if (!preview || !this.maySee(preview, viewer)) {
      throw new TeamAdminError(
        'not_found',
        "This preview has ended, or it is in a project you don't have."
      )
    }
    const url = this.linkTo(preview)
    return preview.audience === 'everyone' || !viewer
      ? url + path
      : `${url}${PREVIEW_ENTER_PATH}?ticket=${this.deps.gate.ticket(previewId, viewer, path)}`
  }

  private async change(
    actor: PreviewActor,
    preview: StoredPreview,
    audience: TeamPreviewAudience
  ): Promise<TeamPreview> {
    const changed = { ...preview, audience }
    if (preview.audience !== audience) {
      await this.deps.store.savePreview(changed)
      this.previews.set(preview.id, changed)
      this.recheck()
      await this.deps.store.appendAudit(auditOf(actor, 'preview.audience', changed))
    }
    return this.view(actor, changed)
  }

  private async view(actor: PreviewActor, preview: StoredPreview): Promise<TeamPreview> {
    const { id, port, audience, createdBy } = preview
    return {
      id,
      port,
      audience,
      url: this.linkTo(preview),
      startedBy:
        createdBy === actor.id ? null : (this.deps.directory.user(createdBy)?.displayName ?? ''),
      startedById: createdBy,
      canChange: mayChange(actor, preview),
      isRunning: await this.deps.apps.isRunning(placeOf(preview))
    }
  }

  /** A link for everyone goes to people outside the team, so it doesn't say who started the preview. */
  linkTo({ id, projectId, audience, createdBy }: StoredPreview): string {
    const person = audience === 'project' ? this.deps.directory.user(createdBy) : undefined
    return this.requireAddress().urlOf(id, {
      project: this.deps.projectName(projectId) ?? '',
      person: person?.displayName ?? null
    })
  }

  private requireAddress(): PreviewAddress {
    const { address } = this.deps
    if (!address) {
      throw new TeamAdminError('forbidden', 'This server has no address for previews yet.')
    }
    return address
  }

  private requireOwn(actor: PreviewActor, projectId: string, previewId: string): StoredPreview {
    this.requireProject(actor, projectId)
    const preview = this.live(previewId)
    if (preview?.projectId !== projectId) {
      throw new TeamAdminError('not_found', 'This preview has ended.')
    }
    if (!mayChange(actor, preview)) {
      throw new TeamAdminError(
        'forbidden',
        'Only whoever started this app, the owner and admins can change its preview.'
      )
    }
    return preview
  }

  private async codeOf(projectId: string): Promise<string> {
    const code =
      this.codes.get(projectId) ??
      (await this.deps.store.ensurePreviewCode(projectId, createPreviewCode()))
    this.codes.set(projectId, code)
    return code
  }

  private requireProject(actor: PreviewActor, projectId: string): void {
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
}
