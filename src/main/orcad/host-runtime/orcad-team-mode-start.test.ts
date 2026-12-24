// A sync can lose team mode without any error: the server then starts as stock Orca, nobody can sign in,
// and every device a member paired works with the owner's rights. So these tests start the server the way
// orcad does and use it only from outside.
import { describe, expect, it, vi } from 'vitest'
import { z } from 'zod'
import { teamAccessEndedIn } from '../../../shared/team/team-access'
import {
  enter,
  get,
  makeRepository,
  newProfile,
  orcaTeam,
  post,
  startServer,
  type Person,
  type RunningServer
} from './orcad-team-mode-start.test-support'

const TEAM_MODE = { ORCA_TEAM_MODE: '1', ORCA_TEAM_PUBLIC_ADDRESS: 'https://team.example.com' }
const OLIVIA = {
  email: 'olivia@example.com',
  displayName: 'Olivia',
  password: 'correct horse battery'
}
const MIA = { email: 'mia@example.com', displayName: 'Mia', password: 'another long password' }

const Invited = z.object({ url: z.string() })
const Added = z.object({ repo: z.object({ id: z.string() }) })
const Listed = z.object({ repos: z.array(z.object({ id: z.string(), displayName: z.string() })) })

const tokenIn = (joinLink: string): string | null =>
  new URLSearchParams(new URL(joinLink).hash.slice(1)).get('invite')

async function projectsOf(person: Person): Promise<string[]> {
  const { repos } = Listed.parse(await person.call('repo.list'))
  return repos.map((repo) => repo.displayName).toSorted()
}

/** Olivia owns the server and has two projects. Mia joined by invite and was given the garden. */
async function teamOfTwo(server: RunningServer) {
  expect((await post(server, 'setup-owner', OLIVIA)).status).toBe(201)
  const olivia = await enter(server, 'sign-in', OLIVIA)
  const { url } = Invited.parse(
    await olivia.call('team.invites.create', { role: 'member', expiresInHours: 1 })
  )
  const mia = await enter(server, 'invites/redeem', { ...MIA, token: tokenIn(url) })
  const add = async (name: string): Promise<string> =>
    Added.parse(await olivia.call('repo.add', { path: makeRepository(name) })).repo.id
  const garden = await add('garden')
  await add('cellar')
  await olivia.call('team.projects.grant', { userId: mia.user.id, projectId: garden, level: 'use' })
  // A new project ends Mia's open connections, so that her app comes back with it. That can cut off a call.
  await vi.waitFor(async () => expect(await projectsOf(mia)).toEqual(['garden']), 10_000)
  return { olivia, mia }
}

describe('a server that was started in team mode', () => {
  it('leads people to the setup page, then to the sign-in page, and still serves the web client', async () => {
    const server = await startServer(newProfile(), TEAM_MODE)
    const client = { status: 200, text: '<title>Orca Web</title>' }
    expect(await post(server, 'sign-in', OLIVIA)).toMatchObject({ status: 409 })
    expect(await get(server, '/')).toMatchObject({ status: 302, leadsTo: '/team/setup' })
    expect(await get(server, '/web-index.html')).toMatchObject(client)

    expect((await post(server, 'setup-owner', OLIVIA)).status).toBe(201)
    expect(await get(server, '/')).toMatchObject({ status: 302, leadsTo: '/team/sign-in' })
    for (const page of ['/team/sign-in', '/team/join', '/team/github']) {
      expect(await get(server, page), page).toMatchObject({
        status: 200,
        type: 'text/html; charset=utf-8'
      })
    }
    expect(await get(server, '/web-index.html')).toMatchObject(client)
  })

  it('gives each person the projects and rights of their role', async () => {
    const server = await startServer(newProfile(), TEAM_MODE)
    const { olivia, mia } = await teamOfTwo(server)
    expect([olivia.user.role, mia.user.role]).toEqual(['owner', 'member'])
    expect(await projectsOf(olivia)).toEqual(['cellar', 'garden'])
    expect(await projectsOf(mia)).toEqual(['garden'])
    const change = { branchPrefix: 'none' }
    expect(await olivia.refusal('settings.update', change)).toBeNull()
    expect(await mia.refusal('settings.update', change)).toBe(
      'Only team admins can do this (settings.update).'
    )
  })

  it('knows its people and their limits after a restart, and cuts a suspended person off with the reason', async () => {
    const before = await startServer(newProfile(), TEAM_MODE)
    const team = await teamOfTwo(before)
    await before.stop()
    const server = await startServer(before.profile, TEAM_MODE)
    const [olivia, mia] = [team.olivia.on(server), team.mia.on(server)]
    expect(await projectsOf(mia)).toEqual(['garden'])
    expect(await mia.refusal('settings.update', {})).toContain('Only team admins')

    await olivia.call('team.members.setStatus', { userId: mia.user.id, status: 'suspended' })
    // The page or notice that Mia sees is chosen by this whole text, so nothing may be added on the way.
    await vi.waitFor(async () => {
      expect(teamAccessEndedIn((await mia.refusal('repo.list')) ?? '')).toBe('suspended')
    }, 10_000)
    expect(await mia.refusal('repo.list')).toBe(
      'Your account on this team server is suspended. Ask a team admin.'
    )
    expect((await post(server, 'sign-in', MIA)).status).toBe(401)
  })

  // The command runs only in the Linux image and on a Mac; it talks to a unix socket.
  it.skipIf(process.platform === 'win32')(
    'obeys the orca-team command that the owner runs on the server',
    async () => {
      const server = await startServer(newProfile(), TEAM_MODE)
      const code = await orcaTeam(server, ['setup-code'])
      expect(code).toMatchObject({ code: 0, stdout: expect.stringMatching(/^(\w{5}-){3}\w{5}\n$/) })
      const setUp = ['setup-owner', '--email', OLIVIA.email, '--name', 'Olivia', '--password-stdin']
      expect(await orcaTeam(server, setUp, `${OLIVIA.password}\n`)).toEqual({
        code: 0,
        stdout: 'Owner created: olivia@example.com\n',
        stderr: ''
      })
      const invited = await orcaTeam(server, ['invite', '--hours', '1'])
      expect(invited.stdout).toMatch(/^https:\/\/team\.example\.com\/team\/join#invite=\S+\n$/)
      const token = tokenIn(invited.stdout.trim())
      expect((await enter(server, 'invites/redeem', { ...MIA, token })).user.role).toBe('member')
      const members = await orcaTeam(server, ['members'])
      expect(members.code).toBe(0)
      expect(members.stdout).toMatch(/Olivia.*olivia@example\.com.*owner.*active/)
      expect(members.stdout).toMatch(/Mia.*mia@example\.com.*member.*active/)

      const password = 'a different password'
      await orcaTeam(server, ['reset-owner-password', '--password-stdin'], password)
      expect((await post(server, 'sign-in', OLIVIA)).status).toBe(401)
      expect((await post(server, 'sign-in', { ...OLIVIA, password })).status).toBe(200)
    }
  )
})

it('starts as stock Orca, without any team page, when team mode is not asked for', async () => {
  const server = await startServer(newProfile(), {})
  expect(await get(server, '/')).toMatchObject({ status: 200, text: '<title>Orca Web</title>' })
  for (const page of ['/team/setup', '/team/sign-in', '/team/api/status']) {
    expect((await get(server, page)).status, page).toBe(404)
  }
})
