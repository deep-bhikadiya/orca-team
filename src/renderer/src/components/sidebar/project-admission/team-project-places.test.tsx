// @vitest-environment happy-dom
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { useState, type ComponentProps } from 'react'
import { afterEach, beforeEach, expect, it } from 'vitest'
import { SetProjectLocationDialog } from '@/components/new-workspace/project-location/SetProjectLocationDialog'
import {
  closeWindow,
  openWindowOnServer,
  TEAM_SERVER
} from '@/components/team-sessions/team-server-window.test-support'
import { Dialog, DialogContent } from '@/components/ui/dialog'
import { TooltipProvider } from '@/components/ui/tooltip'
import { noteTeamMemberHost } from '@/runtime/team/team-admins-only'
import { noteTeamProjectPlaces } from '@/runtime/team/team-project-places'
import { AddRepoDialogStepContent } from './dialog/AddRepoDialogStepContent'

type Step = 'clone' | 'create' | 'server-path' | 'remote'

const PLACE = '/srv/projects'
const INSIDE = '/srv/projects/new'
const OUTSIDE = '/home/team/shop'
const NOTE = /You can add a folder that is inside:|Your projects go in:/

beforeEach(() => {
  openWindowOnServer({
    'files.browseServerDir': ({ path }: { path: string }) => ({
      resolvedPath: path,
      entries: [{ name: `folder of ${path}`, isDirectory: true, isSymlink: false }],
      pathFlavor: 'posix'
    })
  })
})
afterEach(() => {
  cleanup()
  closeWindow()
})

const noop = (): void => {}
const unused = {
  isRuntimeEnvironmentActive: true,
  activeRuntimeEnvironmentId: 'team',
  repoCount: 0,
  isAdding: false,
  addProjectBusyLabel: null,
  nestedScanInProgress: false,
  nestedScanId: null,
  serverPathPrefilled: true,
  isAddingServerPath: false,
  cloneUrl: 'https://github.com/example/shop.git',
  cloneError: null,
  cloneFolder: null,
  cloneProgress: null,
  isCloning: false,
  sshTargets: [],
  selectedTargetId: null,
  selectedHostLabel: 'Team server',
  remotePath: '',
  remoteError: null,
  isAddingRemote: false,
  nestedScan: null,
  nestedSelectedPaths: new Set<string>(),
  nestedGroupName: '',
  createName: 'shop',
  createKind: 'git',
  createError: null,
  isCreating: false,
  createDefaultParent: '',
  createGitAvailability: 'available',
  createRuntimeParentStatus: 'idle',
  createParentDefaultPending: false,
  onBrowse: noop,
  onOpenCloneStep: noop,
  onOpenCreateStep: noop,
  onOpenRemoteStep: noop,
  onStopNestedScan: noop,
  onAddServerPath: noop,
  onSelectTarget: noop,
  onRemotePathChange: noop,
  onAddRemoteRepo: noop,
  onConnectTarget: async () => {},
  onCloneUrlChange: noop,
  onCloneFolderNameChange: noop,
  onPickCloneDestination: noop,
  onClone: noop,
  onNestedGroupNameChange: noop,
  onNestedSelectedPathsChange: noop,
  onImportNestedRepos: noop,
  onOpenNestedRootFolder: noop,
  onCreateNameChange: noop,
  onCreateKindChange: noop,
  onPickCreateParent: noop,
  onCreate: noop
} satisfies Partial<ComponentProps<typeof AddRepoDialogStepContent>>

/** A step of the Add project dialog for the team server, with this folder filled in. */
function AddProject({ step, folder }: { step: Step; folder: string }): React.JSX.Element {
  const [path, setPath] = useState(folder)
  return (
    <TooltipProvider>
      <Dialog open>
        <DialogContent>
          <AddRepoDialogStepContent
            {...unused}
            step={step}
            serverPath={path}
            cloneDestination={path}
            createParent={path}
            onServerPathChange={setPath}
            onCloneDestinationChange={setPath}
            onCreateParentChange={setPath}
          />
        </DialogContent>
      </Dialog>
    </TooltipProvider>
  )
}

const canPress = (name: string): boolean =>
  !screen.getByRole('button', { name }).hasAttribute('disabled')

// Adding a folder that exists needs one inside a place; a new project may go in the place itself.
it.each([
  ['clone', ['Clone'], true],
  ['create', ['Create project'], true],
  ['server-path', ['Add Git Project', 'Open as Folder'], false]
] as const)(
  'a member can only add a project in the places for members (%s)',
  (step, buttons, inPlaceItself) => {
    const can = (folder: string): boolean[] => {
      render(<AddProject step={step} folder={folder} />)
      const pressable = buttons.map(canPress)
      cleanup()
      return pressable
    }
    const all = (value: boolean): boolean[] => buttons.map(() => value)

    noteTeamProjectPlaces(TEAM_SERVER, [PLACE])
    expect(can(OUTSIDE)).toEqual(all(false))
    expect(can(PLACE)).toEqual(all(inPlaceItself))
    expect(can(INSIDE)).toEqual(all(true))
    render(<AddProject step={step} folder={OUTSIDE} />)
    const note = screen.getByRole('alert')
    expect(note.textContent).toMatch(NOTE)
    expect(within(note).getByText(PLACE)).toBeTruthy()
    cleanup()

    // An admin, or any other Orca server.
    noteTeamProjectPlaces(TEAM_SERVER, undefined)
    expect(can(OUTSIDE)).toEqual(all(true))
  }
)

/** Opens the folder browser, goes to the place for members, and says whether it can be selected. */
async function canSelectPlaceItself(): Promise<boolean> {
  fireEvent.click(screen.getByRole('button', { name: 'Browse host filesystem' }))
  // Nothing can be selected while a folder loads, so wait for what is in it.
  const shows = (folder: string) => screen.findByText(`folder of ${folder}`)
  await shows(OUTSIDE)
  expect(canPress('Select folder')).toBe(false)
  fireEvent.click(screen.getByRole('button', { name: PLACE }))
  await shows(PLACE)
  return canPress('Select folder')
}

it.each([
  ['clone', true],
  ['create', true],
  ['server-path', false]
] as const)(
  'the folder browser selects only what the server will take (%s)',
  async (step, inPlaceItself) => {
    noteTeamProjectPlaces(TEAM_SERVER, [PLACE])
    render(<AddProject step={step} folder={OUTSIDE} />)
    expect(await canSelectPlaceItself()).toBe(inPlaceItself)
  }
)

it.each([
  ['Clone from URL', '/destination/on/host', true],
  ['Browse folder', '/path/to/project/on/host', false]
])(
  'so does the folder browser that sets where a project is (%s)',
  async (choice, field, inPlaceItself) => {
    noteTeamProjectPlaces(TEAM_SERVER, [PLACE])
    render(
      <TooltipProvider>
        <SetProjectLocationDialog
          option={{
            id: 'setup',
            kind: 'needs-setup',
            projectId: 'shop',
            hostId: 'runtime:team',
            label: 'Team server',
            detail: '',
            isAvailable: true,
            attention: false,
            canSetLocation: true
          }}
          projectName="shop"
          projectKind="git"
          defaultCloneUrl="https://github.com/example/shop.git"
          onClose={noop}
          onReady={noop}
        />
      </TooltipProvider>
    )
    fireEvent.click(screen.getByRole('button', { name: new RegExp(`^${choice}`) }))
    fireEvent.change(screen.getByPlaceholderText(field), { target: { value: OUTSIDE } })
    expect(await canSelectPlaceItself()).toBe(inPlaceItself)
  }
)

it('only an admin can add an SSH host for the team server while adding a project', () => {
  noteTeamMemberHost(TEAM_SERVER, true)
  const { unmount } = render(<AddProject step="remote" folder="" />)
  expect(canPress('Add SSH host')).toBe(false)
  unmount()
  noteTeamMemberHost(TEAM_SERVER, false)
  render(<AddProject step="remote" folder="" />)
  expect(canPress('Add SSH host')).toBe(true)
})
