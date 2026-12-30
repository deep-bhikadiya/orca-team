// @vitest-environment happy-dom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { SectionHeaderRowContext } from '@/components/sidebar/worktree-list/rows/section-header-row-context'
import { renderWorktreeSectionHeaderRow } from '@/components/sidebar/worktree-list/rows/SectionHeader'
import WorktreeContextMenu from '@/components/sidebar/workspace-actions/context-menu/WorktreeContextMenu'
import { ConfirmationDialogProvider } from '@/components/dismiss/confirmation/confirmation-dialog'
import { TooltipProvider } from '@/components/ui/tooltip'
import { useAppStore } from '@/store/index'
import type { Repo } from '../../../../shared/repository/repo-types'
import type { Worktree } from '../../../../shared/worktree/types'
import type { TeamMe } from '../settings/team/team-client'
import {
  closeWindow,
  mia,
  openWindowOnServer,
  SLOWLY,
  type ServerCall
} from '../team-sessions/team-server-window.test-support'
import { requestProjectPeople } from './project-people-request'
import { TeamProjectDialogHost } from './TeamProjectDialogHost'

afterEach(() => {
  cleanup()
  closeWindow()
})

const noDrag = {
  state: { draggingHostId: null, dropIndex: null, dropIndicatorY: null },
  onHandlePointerDown: vi.fn()
}
const context: SectionHeaderRowContext = {
  groupBy: 'repo',
  collapsedGroups: new Set(),
  workspaceStatuses: [],
  projectGroups: [],
  highlightedRevealRowKey: null,
  dragOverStatus: null,
  pinDragOver: false,
  headerDrag: {
    rootProjectHeaderCountByOccurrenceKey: new Map(),
    rootProjectHeaderSectionEndByKey: new Map(),
    canReorderRepoHeaders: false,
    canReorderProjectGroupHeaders: false,
    rootProjectHeaderKeys: undefined,
    orderedHostIds: [],
    hostDrag: noDrag,
    repoDrag: {
      state: { draggingRepoId: null, dropIndex: null, dropIndicatorY: null },
      onHandlePointerDown: vi.fn()
    },
    projectGroupDrag: {
      state: { draggingGroupId: null, dropIndex: null, dropIndicatorY: null },
      onHandlePointerDown: vi.fn()
    },
    sidebarRepoHeaderIdsByBucket: new Map(),
    sidebarProjectGroupHeaderIdsByBucket: new Map(),
    repoHeaderIndexByRepoId: new Map(),
    repoHeaderBucketByRepoId: new Map(),
    projectGroupHeaderIndexByGroupId: new Map(),
    projectGroupHeaderBucketByGroupId: new Map(),
    repoHeaderSectionEndByRepoId: new Map(),
    projectGroupHeaderSectionEndByGroupId: new Map()
  },
  getCachedFolderWorkspacePathStatus: () => null,
  toggleGroupWithScrollAnchor: vi.fn(),
  projectActions: {
    getWorktreeVisibilityDefaults: () => undefined,
    onOpenRepoSettings: vi.fn(),
    onOpenWorktreeVisibility: vi.fn(),
    onCreateGroupFromRepo: vi.fn(),
    onMoveProjectToGroup: vi.fn(),
    onRemoveProjectFromGroup: vi.fn(),
    onRemoveProject: vi.fn(),
    onCreateForRepo: vi.fn()
  },
  onRenameProjectGroup: vi.fn(),
  onDeleteProjectGroup: vi.fn(),
  onCreateFolderWorkspace: vi.fn(),
  onWorkspaceStatusDragOver: vi.fn(),
  onWorkspaceStatusDragLeave: vi.fn(),
  onWorkspacePinDragOver: vi.fn(),
  onWorkspacePinDragLeave: vi.fn(),
  onWorkspaceStatusDrop: vi.fn()
}

const shop: Repo = {
  id: 'shop',
  path: '/srv/projects/shop',
  displayName: 'shop',
  badgeColor: '#6366f1',
  addedAt: 0,
  executionHostId: 'runtime:team'
}
const workspace: Worktree = {
  id: 'shop::/srv/projects/shop',
  repoId: shop.id,
  hostId: 'runtime:team',
  instanceId: 'shop-main',
  path: shop.path,
  displayName: 'main',
  branch: 'main',
  head: 'abc123',
  isBare: false,
  isMainWorktree: true,
  comment: '',
  linkedIssue: null,
  linkedPR: null,
  linkedLinearIssue: null,
  isArchived: false,
  isUnread: false,
  isPinned: false,
  sortOrder: 0,
  lastActivityAt: 1
}

const projectHeader = (): React.ReactNode =>
  renderWorktreeSectionHeaderRow({
    ctx: context,
    row: {
      type: 'header',
      key: 'repo:shop',
      label: 'shop',
      count: 1,
      icon: { kind: 'project' },
      repo: shop
    },
    vItem: { key: 0, index: 0, start: 0, end: 28, size: 28, lane: 0 },
    isActiveStickyHeader: false,
    hasStickyHost: false,
    stickyPush: null,
    hasHeaderTopSpacing: false,
    collapsibleHeaderKeys: new Set(['repo:shop']),
    measureVirtualRowElement: vi.fn()
  })

const WAYS = {
  'the … button of a project': {
    row: projectHeader,
    open: (container: Element) =>
      fireEvent.keyDown(
        container.querySelector('[data-repo-header-actions-menu-trigger]') ?? container,
        { key: 'Enter' }
      )
  },
  'a right click on a project': {
    row: projectHeader,
    open: (container: Element) =>
      fireEvent.contextMenu(container.querySelector('[data-repo-header-id]') ?? container, {
        clientX: 10,
        clientY: 10
      })
  },
  // The only way in while the sidebar is not grouped by project, as on a new install.
  'a right click on a workspace': {
    row: () => (
      <WorktreeContextMenu worktree={workspace}>
        <div>main</div>
      </WorktreeContextMenu>
    ),
    open: () => fireEvent.contextMenu(screen.getByText('main'), { clientX: 10, clientY: 10 })
  }
}

/** The sidebar's own row of the project "shop" or its workspace, on the server, with its menu open. */
async function openProjectMenu(
  me: TeamMe | undefined,
  way: keyof typeof WAYS
): Promise<ServerCall[]> {
  const calls = openWindowOnServer({
    'team.me': me,
    'team.members.list': {
      members: [{ ...mia('member').user, id: 'user-sam', displayName: 'Sam' }]
    },
    'team.projects.list': { grants: [] },
    'team.projects.github.list': { linked: [], found: [], canUnlink: true }
  })
  useAppStore.setState({ repos: [shop], worktreesByRepo: { shop: [workspace] } })
  const { container } = render(
    <ConfirmationDialogProvider>
      <TooltipProvider>
        {WAYS[way].row()}
        <TeamProjectDialogHost />
      </TooltipProvider>
    </ConfirmationDialogProvider>
  )
  WAYS[way].open(container)
  await screen.findByRole('menu', {}, SLOWLY)
  await waitFor(() => expect(calls.map(({ method }) => method)).toContain('team.me'))
  return calls
}

const teamItems = (): string[] =>
  screen
    .getAllByRole('menuitem')
    .map((item) => item.textContent ?? '')
    .filter((name) => ['People', 'GitHub repositories', 'Preview App'].includes(name))

const linked = { linksRepositories: true }
const previews = { previewsApps: true }

describe.each([
  'the … button of a project',
  'a right click on a project',
  'a right click on a workspace'
] as const)('the menu that opens by %s', (way) => {
  it("offers what this person may do with the project's people and repositories", async () => {
    for (const [me, items] of [
      [mia('owner', linked), ['People', 'GitHub repositories']],
      [mia('member', linked), ['GitHub repositories']],
      [mia('member', previews), ['Preview App']],
      [mia('member'), []],
      // A server without a team.
      [undefined, []]
    ] as const) {
      await openProjectMenu(me, way)
      await waitFor(() => expect(teamItems()).toEqual(items))
      cleanup()
      closeWindow()
    }
  })

  it('opens the dialog behind each of them, for this project', async () => {
    for (const [item, title, method, params] of [
      ['People', 'People in shop', 'team.projects.list', {}],
      [
        'GitHub repositories',
        'GitHub repositories of shop',
        'team.projects.github.list',
        { projectId: 'shop' }
      ]
    ] as const) {
      const calls = await openProjectMenu(mia('owner', linked), way)
      const entry = await screen.findByRole('menuitem', { name: item })
      // A workspace's menu ignores the click that opened it, until the next press.
      fireEvent.pointerDown(entry, { button: 0 })
      fireEvent.click(entry)
      await screen.findByRole('dialog', { name: title }, SLOWLY)
      await waitFor(() => expect(calls).toContainEqual({ method, params }))
      requestProjectPeople(null)
      cleanup()
      closeWindow()
    }
  })
})
