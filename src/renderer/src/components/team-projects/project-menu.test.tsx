// @vitest-environment happy-dom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { SectionHeaderRowContext } from '@/components/sidebar/worktree-list/rows/section-header-row-context'
import { renderWorktreeSectionHeaderRow } from '@/components/sidebar/worktree-list/rows/SectionHeader'
import { TooltipProvider } from '@/components/ui/tooltip'
import type { TeamMe } from '../settings/team/team-client'
import {
  closeWindow,
  mia,
  openWindowOnServer,
  SLOWLY,
  type ServerCall
} from '../team-sessions/team-server-window.test-support'
import { requestProjectPeople } from './project-people-request'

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

const WAYS = {
  'the … button': (header: Element) => {
    const button = header.querySelector('[data-repo-header-actions-menu-trigger]')
    fireEvent.keyDown(button ?? header, { key: 'Enter' })
  },
  'a right click': (header: Element) => {
    fireEvent.contextMenu(header, { clientX: 10, clientY: 10 })
  }
}

/** The sidebar's own row of the project "shop", which is on the server, with its menu open. */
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
  const { container } = render(
    <TooltipProvider>
      {renderWorktreeSectionHeaderRow({
        ctx: context,
        row: {
          type: 'header',
          key: 'repo:shop',
          label: 'shop',
          count: 1,
          icon: { kind: 'project' },
          repo: {
            id: 'shop',
            path: '/srv/projects/shop',
            displayName: 'shop',
            badgeColor: '#6366f1',
            addedAt: 0,
            executionHostId: 'runtime:team'
          }
        },
        vItem: { key: 0, index: 0, start: 0, end: 28, size: 28, lane: 0 },
        isActiveStickyHeader: false,
        hasStickyHost: false,
        stickyPush: null,
        hasHeaderTopSpacing: false,
        collapsibleHeaderKeys: new Set(['repo:shop']),
        measureVirtualRowElement: vi.fn()
      })}
    </TooltipProvider>
  )
  WAYS[way](container.querySelector('[data-repo-header-id]') ?? container)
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

describe.each(['the … button', 'a right click'] as const)('the menu of a project, by %s', (way) => {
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
      fireEvent.click(await screen.findByRole('menuitem', { name: item }))
      await screen.findByRole('dialog', { name: title }, SLOWLY)
      await waitFor(() => expect(calls).toContainEqual({ method, params }))
      requestProjectPeople('shop', null)
      cleanup()
      closeWindow()
    }
  })
})
