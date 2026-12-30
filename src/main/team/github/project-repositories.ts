// Orca Team: which GitHub repositories a project is linked to. In its chats, people's GitHub accounts are used
// for those only, so a person has to link each one, with an account of theirs that can open it.
import { parseGitHubOwnerRepo } from '../../github/repositories/github-remote-identity-parsing'
import type { TeamProjectGithub } from '../../../shared/team/team-records'
import { TeamAdminError } from '../admin/team-admin-service'
import type { TeamDirectory } from '../authz/team-directory'
import type { TeamStoreRemote } from '../store/team-store-ops'
import type { LinkedRepository } from '../store/team-store-project-github'
import type { TeamUser } from '../store/team-store-types'
import { isRepositoryName, type AskGithub, type GithubRepository } from './github-repository'
import { unusualStart } from './go-between-config'
import type { ProjectRemote } from './project-remotes'
import { RepositoryNumbers } from './repository-numbers'

type Deps = {
  store: Pick<
    TeamStoreRemote,
    | 'linkProjectRepository'
    | 'unlinkProjectRepository'
    | 'listProjectRepositories'
    | 'userHasPermission'
    | 'appendAudit'
  >
  directory: Pick<TeamDirectory, 'activeUserIdsFor' | 'user'>
  tokenOf: (userId: string) => Promise<string | undefined>
  foundRemotes: (project: string) => Promise<ProjectRemote[]>
  ask: AskGithub
  now?: () => number
}

const isSame = (a: string, b: string): boolean => a.toLowerCase() === b.toLowerCase()
const isNamed = ({ fullName, linkedAs }: LinkedRepository, name: string): boolean =>
  isSame(fullName, name) || isSame(linkedAs, name)

/** Git allows several addresses for `origin`; the first one counts. */
const originIn = (remotes: ProjectRemote[]): ProjectRemote | undefined =>
  remotes.find(({ remote }) => remote === 'origin')

const ASK_ADMIN =
  'Only people who manage projects can change the GitHub repositories of this one. Ask a team admin.'

type Linking = {
  /** As the project writes it. */
  name: string
  address: string | undefined
  found: GithubRepository
  /** The link it replaces. */
  before?: LinkedRepository
}

export class ProjectRepositories {
  private links: LinkedRepository[] = []
  private loading: Promise<void> | null = null
  /** The last change of each project's links. */
  private readonly changes = new Map<string, Promise<void>>()
  private readonly numbers: RepositoryNumbers
  private readonly now: () => number

  constructor(private readonly deps: Deps) {
    this.now = deps.now ?? Date.now
    this.numbers = new RepositoryNumbers(deps.ask, this.now)
  }

  /** Reads the links once; after a failure the next caller tries again. */
  load(): Promise<void> {
    this.loading ??= this.deps.store.listProjectRepositories().then(
      (links) => {
        this.links = links
      },
      (error: unknown) => {
        this.loading = null
        throw error
      }
    )
    return this.loading
  }

  async linkedTo(project: string): Promise<LinkedRepository[]> {
    await this.load()
    return this.links.filter(({ projectId }) => projectId === project)
  }

  /** For Git settings, which can't wait. */
  addressStarts(project: string): string[] {
    return this.links.flatMap(({ projectId, addressStart }) =>
      projectId === project && addressStart ? [addressStart] : []
    )
  }

  /** The link that a repository's name stands for now. GitHub's number decides: a repository keeps it under
   *  a new name, and another one can take its old name. */
  async linkFor(
    project: string,
    name: string,
    account: { userId: string; token: string } | undefined
  ): Promise<(LinkedRepository & { isUnsure?: boolean }) | undefined> {
    const links = await this.linkedTo(project)
    const named = links.find((link) => isNamed(link, name))
    if (links.length === 0 || !account) {
      return named
    }
    const number = await (named
      ? this.numbers.ofLinked(name, account)
      : this.numbers.ofOther(name, project, account))
    if (typeof number === 'number') {
      return links.find(({ repoId }) => repoId === number)
    }
    // Who can't open it is refused by GitHub itself.
    return number === undefined && named ? { ...named, isUnsure: true } : named
  }

  async view(actor: TeamUser, project: string): Promise<TeamProjectGithub> {
    this.requireProject(actor, project)
    const [links, remotes, manages] = await Promise.all([
      this.linkedTo(project),
      this.deps.foundRemotes(project),
      this.manages(actor)
    ])
    const open = remotes.filter(
      ({ fullName }, at) =>
        !links.some((link) => isNamed(link, fullName)) &&
        remotes.findIndex((other) => isSame(other.fullName, fullName)) === at
    )
    return {
      linked: links.map(({ repoId, fullName, canPush, addedBy }) => ({
        repoId,
        fullName,
        canPush,
        addedBy: this.deps.directory.user(addedBy)?.displayName ?? null,
        addedById: addedBy
      })),
      found: open.map((found) => ({
        remote: found.remote,
        fullName: found.fullName,
        canLink: manages || (links.length === 0 && found === originIn(remotes))
      })),
      canUnlink: manages
    }
  }

  /** Whoever has the project may link its `origin` while nothing is linked. After that it takes someone who
   *  manages projects, because an agent can change what `origin` is. Linking a linked one again takes no
   *  more than having the project: it only lets people push, once someone who can push did it. */
  async link(actor: TeamUser, project: string, fullName: string): Promise<void> {
    this.requireProject(actor, project)
    if (!isRepositoryName(fullName)) {
      throw new TeamAdminError('invalid_argument', 'Name the repository as owner/name.')
    }
    await this.inTurn(project, async () => {
      const [links, remotes, manages] = await Promise.all([
        this.linkedTo(project),
        this.deps.foundRemotes(project),
        this.manages(actor)
      ])
      const origin = originIn(remotes)
      const mayAdd =
        manages || (links.length === 0 && !!origin && isSame(origin.fullName, fullName))
      const isLinked = links.some((link) => isNamed(link, fullName))
      if (!mayAdd && !isLinked) {
        throw new TeamAdminError('forbidden', ASK_ADMIN)
      }
      const found = await this.askAs(actor, fullName)
      const link = links.find(({ repoId }) => repoId === found.id)
      if (!mayAdd && !link) {
        // Another repository took the name since.
        throw new TeamAdminError('forbidden', ASK_ADMIN)
      }
      if (isLinked && link?.canPush) {
        return
      }
      if (isLinked && link && !found.canPush) {
        throw new TeamAdminError(
          'forbidden',
          `Your GitHub account can't push to ${fullName}. Someone whose account can has to allow it.`
        )
      }
      const address = remotes.find((one) => isSame(one.fullName, fullName))?.address
      await this.save(actor, project, { name: fullName, address, found, before: link })
    })
  }

  /** The repository a person just cloned as a project: they named it themselves. */
  async linkClone(actor: TeamUser, project: string, address: string): Promise<void> {
    const cloned = parseGitHubOwnerRepo(address)
    if (!cloned) {
      return
    }
    await this.inTurn(project, async () => {
      if ((await this.linkedTo(project)).length === 0) {
        this.requireProject(actor, project)
        const name = `${cloned.owner}/${cloned.repo}`
        await this.save(actor, project, { name, address, found: await this.askAs(actor, name) })
      }
    })
  }

  async unlink(actor: TeamUser, project: string, repoId: number): Promise<void> {
    if (!(await this.manages(actor))) {
      throw new TeamAdminError('forbidden', 'You do not have permission to do that.')
    }
    await this.inTurn(project, async () => {
      const link = (await this.linkedTo(project)).find((one) => one.repoId === repoId)
      if (link) {
        await this.deps.store.unlinkProjectRepository(project, repoId)
        this.links = this.links.filter((one) => one.projectId !== project || one.repoId !== repoId)
        await this.audit(actor, 'project.github.unlinked', project, link.fullName)
      }
    })
  }

  /** One change after the other: what is linked decides who may link more. */
  private inTurn(project: string, change: () => Promise<void>): Promise<void> {
    const turn = (this.changes.get(project) ?? Promise.resolve()).then(change)
    this.changes.set(
      project,
      turn.catch(() => {})
    )
    return turn
  }

  private async askAs(actor: TeamUser, name: string): Promise<GithubRepository> {
    const token = await this.deps.tokenOf(actor.id)
    if (!token) {
      throw new TeamAdminError(
        'forbidden',
        'Connect your GitHub account first: in Settings, under Your account.'
      )
    }
    const found = await this.deps.ask(token, name)
    if (!found) {
      throw new TeamAdminError(
        'not_found',
        `Your GitHub account can't open ${name}. Someone whose account can has to link it.`
      )
    }
    return found
  }

  private async save(
    actor: TeamUser,
    project: string,
    { name, address, found, before }: Linking
  ): Promise<void> {
    const link: LinkedRepository = {
      projectId: project,
      repoId: found.id,
      fullName: found.fullName,
      linkedAs: before && isNamed(before, name) ? before.linkedAs : name,
      canPush: found.canPush || before?.canPush === true,
      addressStart: address === undefined ? (before?.addressStart ?? null) : unusualStart(address),
      addedBy: actor.id,
      addedAt: this.now()
    }
    await this.deps.store.linkProjectRepository(link)
    this.links = [
      ...this.links.filter((one) => one.projectId !== project || one.repoId !== found.id),
      link
    ]
    await this.audit(actor, 'project.github.linked', project, found.fullName)
  }

  private requireProject(actor: TeamUser, project: string): void {
    if (!this.deps.directory.activeUserIdsFor(project).includes(actor.id)) {
      throw new TeamAdminError('forbidden', 'You do not have access to that project.')
    }
  }

  private async manages(actor: TeamUser): Promise<boolean> {
    return (
      actor.status === 'active' &&
      (await this.deps.store.userHasPermission(actor.id, 'access.projects.manage'))
    )
  }

  private async audit(actor: TeamUser, action: string, projectId: string, repository: string) {
    await this.deps.store.appendAudit({
      actorUserId: actor.id,
      action,
      targetType: 'user',
      targetId: actor.id,
      detail: { projectId, repository }
    })
  }
}
