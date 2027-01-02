// People of the team, each with their own sign-in and their own connection, as an app has it.
import { randomBytes } from 'node:crypto'
import { expect } from '@stablyai/playwright-test'
import { THREAD_HOME_REQUEST } from '../../../src/shared/folder-workspaces/thread-home'
import { WEB_RUNTIME_CLIENT_CAPABILITIES } from '../../../src/shared/remote-runtime/protocol/web-runtime-client-capabilities'
import { parsePairingCode } from '../../../src/shared/remote-runtime/pairing/pairing'
import { pairedRuntimeConnectionFromOffer } from '../../../src/shared/remote-runtime/pairing/paired-runtime-connection'
import { RemoteRuntimeRequestConnection } from '../../../src/shared/remote-runtime/requests/remote-runtime-request-connection'
import { secretOf, setUpOwner, type TeamServer } from './team-server'

type SignedIn = { user: { id: string }; pairingUrl: string; webClientUrl: string }

export type Person = {
  id: string
  email: string
  password: string
  /** The result of a call, or an error with the server's words. */
  call: <T>(method: string, params?: unknown) => Promise<T>
  /** The server's words when it refuses; fails when it does not. */
  refusal: (method: string, params?: unknown) => Promise<string>
  close: () => void
}

export type Project = { id: string; name: string; worktree: string; folder: string }

async function post(server: TeamServer, route: string, body: unknown): Promise<SignedIn> {
  const response = await fetch(`${server.url}/team/api/${route}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body)
  })
  const answer = await response.json()
  if (!response.ok) {
    throw new Error(`${route} answered ${response.status}: ${answer.message}`)
  }
  return answer
}

function connected(signedIn: SignedIn, email: string, password: string): Person {
  const offer = parsePairingCode(signedIn.pairingUrl)
  if (!offer) {
    throw new Error('the sign-in gave no usable link')
  }
  const connection = new RemoteRuntimeRequestConnection(
    pairedRuntimeConnectionFromOffer(offer),
    WEB_RUNTIME_CLIENT_CAPABILITIES
  )
  const request = async (method: string, params: unknown): Promise<unknown> => {
    for (let attempt = 0; ; attempt++) {
      const answer = await connection.request<unknown>(method, params, 60_000)
      if (answer.ok) {
        return answer.result
      }
      // Only in the first seconds after a start.
      if (attempt > 40 || !answer.error.message.includes('still loading its members')) {
        throw new Error(answer.error.message)
      }
      await new Promise((resolve) => setTimeout(resolve, 500))
    }
  }
  return {
    id: signedIn.user.id,
    email,
    password,
    // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: a test names the shape it goes on to check.
    call: async <T>(method: string, params: unknown = null) => (await request(method, params)) as T,
    refusal: async (method, params = null) => {
      const answer = await request(method, params).then(
        (result) => `NOT REFUSED: ${JSON.stringify(result)}`,
        (error: Error) => error.message
      )
      expect(answer, `${method} must be refused`).not.toContain('NOT REFUSED')
      return answer
    },
    close: () => connection.close()
  }
}

export async function signIn(
  server: TeamServer,
  { email, password }: { email: string; password: string },
  clientKind: 'web' | 'mobile' = 'web'
): Promise<Person> {
  const body = { email, password, clientKind, deviceName: 'journey' }
  return connected(await post(server, 'sign-in', body), email, password)
}

/** A one-time address that opens the browser client as this person. */
export async function browserAddress(
  server: TeamServer,
  { email, password }: { email: string; password: string }
): Promise<string> {
  const body = { email, password, clientKind: 'web', deviceName: 'browser' }
  return (await post(server, 'sign-in', body)).webClientUrl
}

export async function signInOwner(server: TeamServer): Promise<Person> {
  await setUpOwner(server)
  return signIn(server, server.owner)
}

export async function inviteLink(
  owner: Person,
  email: string,
  role: 'admin' | 'member' = 'member'
): Promise<string> {
  const { url } = await owner.call<{ url: string }>('team.invites.create', { role, email })
  return url
}

/** Invites someone and lets them join. The email is new every time, so tests can share a server. */
export async function joinTeam(
  server: TeamServer,
  owner: Person,
  name: string,
  role: 'admin' | 'member' = 'member'
): Promise<Person> {
  const email = `${name.toLowerCase()}-${randomBytes(3).toString('hex')}@example.com`
  const password = randomBytes(12).toString('hex')
  const link = new URL(await inviteLink(owner, email, role))
  const token = new URLSearchParams(link.hash.slice(1)).get('invite')
  const body = { token, email, displayName: name, password, clientKind: 'web', deviceName: 'join' }
  return connected(await post(server, 'invites/redeem', body), email, password)
}

/** Makes a repository on the server, adds it as a project and gives it to these people. */
export async function addProject(
  server: TeamServer,
  owner: Person,
  name: string,
  people: Person[]
): Promise<Project> {
  const unique = `${name}-${randomBytes(3).toString('hex')}`
  const folder = await server.makeRepository(unique)
  const { repo } = await owner.call<{ repo: { id: string } }>('repo.add', { path: folder })
  for (const person of people) {
    await grantProject(owner, person, repo.id)
  }
  let worktrees: { id: string }[] = []
  // Git is refused in the folder until it opens.
  await expect
    .poll(async () => {
      const listed = { repo: `id:${repo.id}` }
      ;({ worktrees } = await owner.call<{ worktrees: { id: string }[] }>('worktree.list', listed))
      return worktrees.length
    })
    .toBe(1)
  const project = { id: repo.id, name: unique, worktree: `id:${worktrees[0].id}`, folder }
  for (const person of people) {
    await expectReadsNotes(person, project)
  }
  return project
}

/** What the apps ask for when somebody starts a chat without choosing a project. */
export async function withoutProject(person: Person): Promise<Project> {
  const { folderWorkspace } = await person.call<{
    folderWorkspace: { id: string; name: string; folderPath: string }
  }>('folderWorkspace.create', {
    projectGroupId: THREAD_HOME_REQUEST,
    agentLaunchMode: 'structured'
  })
  const { id, name, folderPath } = folderWorkspace
  return { id: `folder:${id}`, name, worktree: `id:folder:${id}`, folder: folderPath }
}

export const grantProject = (owner: Person, person: Person, projectId: string): Promise<unknown> =>
  owner.call('team.projects.grant', { userId: person.id, projectId, level: 'use' })

export const revokeProject = (owner: Person, person: Person, projectId: string): Promise<unknown> =>
  owner.call('team.projects.revoke', { userId: person.id, projectId })

export const readNotes = (person: Person, project: Project): Promise<unknown> =>
  person.call('files.read', { worktree: project.worktree, relativePath: 'notes.txt' })

export async function expectReadsNotes(person: Person, project: Project): Promise<void> {
  // A project stays closed to people for the moment its folders are being opened for them.
  await expect
    .poll(() => readNotes(person, project).then(JSON.stringify, String), { timeout: 60_000 })
    .toContain(secretOf(project.name))
}

/** Every list and overview a member's app asks for, as one text to look for names in. */
export async function everythingListed(person: Person): Promise<string> {
  const lists = [
    'repo.list',
    'project.list',
    'worktree.ps',
    'terminal.list',
    'session.tabs.listAll'
  ]
  const answers = await Promise.all(lists.map((method) => person.call(method, {})))
  return JSON.stringify(answers)
}
