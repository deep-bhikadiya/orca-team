// @vitest-environment happy-dom
// Signing in to a team server and logging out of it, inside the desktop app.
import { Suspense } from 'react'
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import { ConfirmationDialogProvider } from '@/components/dismiss/confirmation/confirmation-dialog'
import { TooltipProvider } from '@/components/ui/tooltip'
import { setRuntimeEnvironmentCatalogSource } from '@/runtime/rpc/environment-revisions/runtime-environment-pairing-refresh'
import { useAppStore } from '@/store'
import {
  appendToNativeChatComposerDraft,
  readNativeChatComposerDraft
} from '@/store/native-chat/drafts/native-chat-composer-draft-store'
import { shownStartPage } from '@/store/slices/ui/start-page-state'
import type { ExecutionHostId } from '#shared/execution-host/execution-host'
import { getDefaultOnboardingState } from '#shared/onboarding/onboarding-defaults'
import type {
  TeamAppSignInRequest,
  TeamAppSignInResult
} from '#shared/team/app-sign-in/team-app-sign-in'
import type { PersistedOpenFile } from '#shared/workspace-session/workspace-session-state-types'
import { TeamLogOutMenuItem } from '../account/TeamLogOutMenuItem'
import { DropdownMenu, DropdownMenuContent } from '@/components/ui/dropdown-menu'
import { APP_SETTINGS } from '../team-server-answers.test-support'
import { SERVER, startServer } from '../team-server.test-support'
import { connectApp, quitApp, settlePage, SLOWLY } from '../team-settings.test-support'
import TeamFirstStart from './TeamFirstStart'
import { TeamSignInForm } from './TeamSignInForm'

vi.mock('@/components/onboarding/OnboardingFlow', () => ({
  default: () => <p>Orca&apos;s own guide</p>
}))

afterEach(() => {
  setRuntimeEnvironmentCatalogSource(null)
  quitApp()
})

const show = (page: React.ReactNode): void => {
  render(
    <ConfirmationDialogProvider>
      <TooltipProvider>{page}</TooltipProvider>
    </ConfirmationDialogProvider>
  )
}
const type = (label: string | RegExp, value: string): void => {
  fireEvent.change(screen.getByLabelText(label), { target: { value } })
}
const press = async (name: string): Promise<void> => {
  await act(async () => {
    fireEvent.click(await screen.findByRole('button', { name }))
  })
}

const SIGNED_IN: TeamAppSignInResult = {
  ok: true,
  environment: SERVER,
  origin: 'https://team.example.com',
  displayName: 'Mia',
  updatedExisting: false
}

/** The app's main process, which gives these answers one after the other. */
function mainProcess(...answers: TeamAppSignInResult[]): {
  asked: TeamAppSignInRequest[]
  removed: string[]
  defaults: (string | null)[]
} {
  const asked: TeamAppSignInRequest[] = []
  const removed: string[] = []
  const defaults: (string | null)[] = []
  let saved = answers.length > 0 ? [] : [SERVER]
  const own = {
    teamSignIn: async (request: TeamAppSignInRequest) => {
      asked.push(request)
      const answer = answers.shift()
      saved = answer?.ok ? [SERVER] : saved
      return answer
    },
    list: async () => saved,
    remove: async (server: { selector: string; evenIfDefault?: boolean }) => {
      const { selector, evenIfDefault } = server
      const isDefault = useAppStore.getState().settings?.activeRuntimeEnvironmentId === selector
      if (isDefault && !evenIfDefault) {
        throw new Error('This server is the default host for new projects.')
      }
      removed.push(selector)
      saved = []
    }
  }
  const { api } = window
  const runtimeEnvironments = new Proxy(api.runtimeEnvironments, {
    get: (real, name) => Reflect.get(name in own ? own : real, name)
  })
  vi.stubGlobal(
    'api',
    new Proxy(api, {
      get: (real, name) =>
        name === 'runtimeEnvironments' ? runtimeEnvironments : Reflect.get(real, name)
    })
  )
  setRuntimeEnvironmentCatalogSource({
    list: own.list,
    publish: (rows) => useAppStore.getState().setRuntimeEnvironments(rows)
  })
  useAppStore.setState({
    setActiveRuntimeEnvironmentPreference: async (id) => {
      defaults.push(id)
      return true
    }
  })
  return { asked, removed, defaults }
}

const form = (onSignedIn = (): void => {}): React.JSX.Element => (
  <TeamSignInForm onSignedIn={onSignedIn} actions={(submit) => submit} />
)

it('signs in with an address, email and password, and opens new projects there from then on', async () => {
  startServer('desktop', 'member')
  const main = mainProcess({ ok: false, problem: 'credentials' }, SIGNED_IN)
  const onSignedIn = vi.fn()
  show(form(onSignedIn))
  type('Server address or invite link', 'team.example.com')
  type('Email', 'mia@example.com')
  await press('Sign in')
  expect(main.asked).toEqual([])
  type('Password', 'wrong')
  await press('Sign in')
  await screen.findByText(/The email or password is wrong/)
  expect(main.defaults).toEqual([])

  type('Password', 'made-up-password')
  await press('Sign in')
  await waitFor(() => expect(onSignedIn).toHaveBeenCalledOnce())
  expect(main.asked.at(-1)).toMatchObject({
    address: 'team.example.com',
    email: 'mia@example.com',
    password: 'made-up-password'
  })
  expect(main.defaults).toEqual(['team'])
  expect(JSON.stringify(localStorage)).not.toMatch(/made-up-password|mia@example/)
})

it('makes an account from an invite link, and only signs in once that account exists', async () => {
  startServer('desktop', 'member')
  const main = mainProcess(
    {
      ok: false,
      problem: 'connection',
      failure: { ok: false, kind: 'host-unreachable', message: 'No answer' },
      accountCreated: true
    },
    SIGNED_IN
  )
  show(form())
  type('Server address or invite link', 'https://team.example.com/team/join#invite=made-up')
  type('Your name', 'Mia')
  type('Email', 'mia@example.com')
  type('Password', 'made-up-password')
  await press('Create account')
  expect(main.asked[0].displayName).toBe('Mia')
  await press('Sign in')
  expect(main.asked[1].displayName).toBeUndefined()
})

it('asks before it signs somebody in over what another person has open here', async () => {
  startServer('desktop', 'member')
  const main = mainProcess(
    {
      ok: false,
      problem: 'other-person',
      environmentId: 'team',
      name: 'Team server',
      accountCreated: false
    },
    SIGNED_IN
  )
  show(form())
  type('Server address or invite link', 'team.example.com')
  type('Email', 'sam@example.com')
  type('Password', 'made-up-password')
  await press('Sign in')
  await screen.findByText('Sign in as someone else?')
  expect(main.removed).toEqual([])
  await press('Remove and sign in')
  await waitFor(() => expect(main.asked).toHaveLength(2))
  expect(main.removed).toEqual(['team'])
})

it('starts the first task on the server, on the page that was open before the sign-in too', async () => {
  startServer('desktop', 'member')
  mainProcess(SIGNED_IN)
  const { settings, openModal } = useAppStore.getState()
  const saved: unknown[] = []
  useAppStore.setState({
    activeView: 'terminal',
    settings: { ...APP_SETTINGS, ...settings, experimentalUnifiedSidebar: true },
    updateSettings: async (updates) => {
      saved.push(updates)
    }
  })
  openModal('new-workspace-composer', { telemetrySource: 'unknown' })
  const [before] = useAppStore.getState().startPages
  show(form())
  type('Server address or invite link', 'team.example.com')
  type('Email', 'mia@example.com')
  type('Password', 'made-up-password')
  await press('Sign in')
  await waitFor(() => expect(saved).toEqual([{ defaultWorktreeHostId: 'runtime:team' }]))
  const pages = useAppStore.getState().startPages
  expect(pages).toHaveLength(1)
  expect(pages[0]).toMatchObject({ shown: true, data: before.data })
  expect(pages[0].id).not.toBe(before.id)
})

it('asks about text that only another window has, and leaves nothing of it or of unsent messages', async () => {
  startServer('desktop', 'member', { 'team.account.signOut': {} })
  const main = mainProcess()
  connectApp('desktop')
  const file = { relativePath: 'a.md', language: 'markdown', dirtyDraftContent: 'not saved' }
  const waiting = (id: string, runtimeEnvironmentId: string | null): PersistedOpenFile => ({
    ...file,
    filePath: `/srv/${id}/a.md`,
    worktreeId: id,
    runtimeEnvironmentId
  })
  const own = waiting('own', null)
  useAppStore.setState({ strandedEditorDrafts: { there: [waiting('there', 'team')], own: [own] } })
  const write = (scope: string, executionHostId: ExecutionHostId): boolean =>
    appendToNativeChatComposerDraft(
      scope,
      { text: 'not sent' },
      { workspaceId: scope, executionHostId }
    )
  write('chat there', 'runtime:team')
  write('chat here', 'local')
  const { openModal, reportStartPageDraft } = useAppStore.getState()
  const task = (projectlessHostId: ExecutionHostId): number => {
    openModal('new-workspace-composer', { prefilledName: projectlessHostId })
    const { id } = shownStartPage(useAppStore.getState().startPages)!
    const resume = { resumed: { projectlessHostId } }
    reportStartPageDraft(id, { text: 'not sent', repoId: null, projectGroupId: null, resume })
    return id
  }
  useAppStore.setState({ settings: { ...APP_SETTINGS, experimentalUnifiedSidebar: true } })
  const [taskHere, taskThere] = [task('local'), task('runtime:team')]
  show(
    <DropdownMenu open>
      <DropdownMenuContent>
        <TeamLogOutMenuItem />
      </DropdownMenuContent>
    </DropdownMenu>
  )
  await settlePage()
  fireEvent.click(await screen.findByRole('menuitem', { name: /^Log out/ }, SLOWLY))
  await screen.findByText('Log out without saving?', {}, SLOWLY)
  expect(main.removed).toEqual([])
  await press('Log out')
  await waitFor(() => expect(main.removed).toEqual(['team']))
  expect(useAppStore.getState().strandedEditorDrafts).toEqual({ own: [own] })
  await waitFor(() => expect(readNativeChatComposerDraft('chat there').text).toBe(''))
  expect(readNativeChatComposerDraft('chat here').text).toBe('not sent')
  const pages = useAppStore.getState().startPages.map(({ id }) => id)
  expect(pages).toContain(taskHere)
  expect(pages).not.toContain(taskThere)
})

it('logs out of the server and takes it off this computer', async () => {
  const calls = startServer('desktop', 'member', { 'team.account.signOut': {} })
  const main = mainProcess()
  connectApp('desktop')
  useAppStore.setState(({ settings }) => ({
    settings: settings && { ...settings, activeRuntimeEnvironmentId: 'team' }
  }))
  localStorage.setItem('orca.team.accessSeen.runtime:team.mia', '100')
  localStorage.setItem('draft', 'on this computer')
  show(
    <DropdownMenu open>
      <DropdownMenuContent>
        <TeamLogOutMenuItem />
      </DropdownMenuContent>
    </DropdownMenu>
  )
  await settlePage()
  fireEvent.click(await screen.findByRole('menuitem', { name: /^Log out/ }, SLOWLY))
  await waitFor(() => expect(useAppStore.getState().runtimeEnvironments).toEqual([]))
  expect(calls.filter(({ method }) => method === 'team.account.signOut')).toHaveLength(1)
  expect(main.removed).toEqual(['team'])
  expect(Object.keys(localStorage)).toEqual(['draft'])
})

it.each([
  { what: 'asks a fresh app for the team server first', saved: [], step: -1, asks: true },
  { what: 'does not ask where a server is saved already', saved: [SERVER], step: -1, asks: false },
  { what: "does not ask in the middle of Orca's guide", saved: [], step: 1, asks: false }
])('$what', async ({ saved, step, asks }) => {
  startServer('desktop', null)
  useAppStore.setState({ runtimeEnvironments: saved, runtimeEnvironmentCatalogSettled: true })
  const start = (): void =>
    show(
      <Suspense fallback={null}>
        <TeamFirstStart
          onboarding={{ ...getDefaultOnboardingState(), lastCompletedStep: step }}
          onOnboardingChange={() => {}}
        />
      </Suspense>
    )
  start()
  if (asks) {
    await press('Use Orca without a team server')
    // The guide starts over after an error in it, and must not ask again.
    start()
  }
  await waitFor(() => expect(screen.getAllByText("Orca's own guide")).toHaveLength(asks ? 2 : 1))
})
